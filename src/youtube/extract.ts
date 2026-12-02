import { Readable } from "node:stream";
import { config } from "../config";
import { log } from "../logger";

export interface YoutubeTrack {
  videoId: string;
  title: string;
  webpageUrl: string;
  durationSec: number;
  uploader?: string;
}

export type YoutubeFailure =
  | "tool_missing"
  | "not_found"
  | "unavailable"
  | "live"
  | "too_long"
  | "timeout"
  | "extract_failed";

export class YoutubeError extends Error {
  constructor(
    message: string,
    readonly reason: YoutubeFailure,
  ) {
    super(message);
    this.name = "YoutubeError";
  }
}

const YOUTUBE_URL_RE =
  /(?<![\w.-])(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=[\w-]+|shorts\/[\w-]+|live\/[\w-]+)|youtu\.be\/[\w-]+)[^\s]*/i;

/** Returns the link found in `text`, normalized to an absolute URL. */
export function extractYoutubeUrl(text: string): string | undefined {
  const match = YOUTUBE_URL_RE.exec(text);
  if (!match) return undefined;
  const url = match[0];
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** `3m 39s` / `1h 02m 09s` style duration used in messages and cards. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(rest).padStart(2, "0")}s`;
  }
  return `${minutes}m ${String(rest).padStart(2, "0")}s`;
}

interface YtDlpEntry {
  id?: string;
  title?: string;
  webpage_url?: string;
  duration?: number | null;
  is_live?: boolean;
  live_status?: string;
  uploader?: string;
  _type?: string;
  entries?: YtDlpEntry[];
}

function spawnYtDlp(args: string[]) {
  try {
    return Bun.spawn([config.youtube.ytdlpPath, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch {
    throw new YoutubeError(
      `yt-dlp could not be started (${config.youtube.ytdlpPath}).`,
      "tool_missing",
    );
  }
}

function commonArgs(): string[] {
  const args = ["--no-playlist", "--no-warnings", "--no-progress"];
  if (config.youtube.jsRuntime) {
    args.push("--js-runtimes", config.youtube.jsRuntime);
  }
  if (config.youtube.cookiesFile) {
    args.push("--cookies", config.youtube.cookiesFile);
  }
  const extra = config.youtube.extraArgs.trim();
  if (extra) {
    args.push(...extra.split(/\s+/));
  }
  return args;
}

async function readStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<string> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(Buffer.from(value));
    total += value.byteLength;
    while (total > maxBytes && chunks.length > 1) {
      const removed = chunks.shift()!;
      total -= removed.byteLength;
    }
    if (chunks.length === 1 && chunks[0]!.byteLength > maxBytes) {
      chunks[0] = chunks[0]!.subarray(-maxBytes);
      total = chunks[0].byteLength;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runYtDlp(args: string[], timeoutMs: number): Promise<RunResult> {
  const proc = spawnYtDlp(args);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);

  const [stdout, stderr, code] = await Promise.all([
    readStream(proc.stdout),
    readStream(proc.stderr, 8192),
    proc.exited,
  ]);
  clearTimeout(timer);

  if (timedOut) {
    throw new YoutubeError("Timed out while talking to YouTube.", "timeout");
  }
  return { code, stdout, stderr };
}

function mapYtDlpError(stderr: string): YoutubeError {
  const text = stderr.toLowerCase();
  if (text.includes("no such file") || text.includes("enoent")) {
    return new YoutubeError(
      `yt-dlp could not be started (${config.youtube.ytdlpPath}).`,
      "tool_missing",
    );
  }
  if (text.includes("age") && text.includes("restrict")) {
    return new YoutubeError("That video is age-restricted.", "unavailable");
  }
  if (text.includes("sign in to confirm") || text.includes("not a bot")) {
    return new YoutubeError(
      "YouTube is asking for a sign-in check. Set YTDLP_COOKIES_FILE or try again later.",
      "extract_failed",
    );
  }
  if (
    text.includes("private video") ||
    text.includes("video unavailable") ||
    text.includes("this video is not available")
  ) {
    return new YoutubeError("That video is unavailable or private.", "unavailable");
  }
  if (text.includes("no video results") || text.includes("no results")) {
    return new YoutubeError("No YouTube result found for that search.", "not_found");
  }
  return new YoutubeError("Could not load that YouTube video.", "extract_failed");
}

export async function resolveYoutube(input: string): Promise<YoutubeTrack> {
  const query = input.trim();
  if (!query) {
    throw new YoutubeError("Give me a YouTube URL or search terms.", "not_found");
  }
  const youtubeUrl = extractYoutubeUrl(query);
  if (!youtubeUrl && /^https?:\/\//i.test(query)) {
    throw new YoutubeError("Only YouTube links are supported.", "not_found");
  }
  const target = youtubeUrl ?? `ytsearch1:${query}`;

  log.debug(`Resolving YouTube target: ${target}`);
  const { code, stdout, stderr } = await runYtDlp(
    ["-J", "--skip-download", ...commonArgs(), target],
    config.youtube.resolveTimeoutMs,
  );
  if (code !== 0) {
    throw mapYtDlpError(stderr);
  }

  let parsed: YtDlpEntry;
  try {
    parsed = JSON.parse(stdout) as YtDlpEntry;
  } catch {
    throw mapYtDlpError(stderr);
  }

  const entry = parsed.entries?.[0] ?? parsed;
  if (parsed._type === "playlist" && !parsed.entries?.length) {
    throw new YoutubeError("No YouTube result found for that search.", "not_found");
  }
  if (!entry.id || !entry.title) {
    throw new YoutubeError("No YouTube result found for that search.", "not_found");
  }
  if (entry.is_live || entry.live_status === "is_live" || entry.live_status === "is_upcoming") {
    throw new YoutubeError("Live streams are not supported.", "live");
  }

  const durationSec = typeof entry.duration === "number" ? entry.duration : 0;
  if (durationSec <= 0) {
    throw new YoutubeError("That video is unavailable or private.", "unavailable");
  }
  if (durationSec > config.youtube.maxDurationSec) {
    const minutes = Math.round(config.youtube.maxDurationSec / 60);
    throw new YoutubeError(
      `Video is longer than the ${minutes} minute limit.`,
      "too_long",
    );
  }

  return {
    videoId: entry.id,
    title: entry.title,
    webpageUrl:
      entry.webpage_url ?? `https://www.youtube.com/watch?v=${entry.id}`,
    durationSec,
    uploader: entry.uploader,
  };
}

export function openYoutubeStream(track: YoutubeTrack): {
  stream: Readable;
  kill(): void;
} {
  const proc = spawnYtDlp([
    "-f",
    "bestaudio",
    ...commonArgs(),
    "-o",
    "-",
    track.webpageUrl,
  ]);
  const stream = Readable.fromWeb(
    proc.stdout as unknown as import("node:stream/web").ReadableStream,
  );

  let killed = false;
  void readStream(proc.stderr, 8192)
    .then((stderr) => proc.exited.then((code) => ({ code, stderr })))
    .then(({ code, stderr }) => {
      if (killed) {
        log.debug(`yt-dlp stream stopped for ${track.webpageUrl}`);
        return;
      }
      if (code !== 0) {
        log.warn(
          `yt-dlp stream exited with code ${code} for ${track.webpageUrl}: ${stderr.trim()}`,
        );
      } else {
        log.debug(`yt-dlp stream finished for ${track.webpageUrl}`);
      }
    })
    .catch((error) => log.debug("Could not read yt-dlp stderr:", error));

  return {
    stream,
    kill() {
      if (killed) return;
      killed = true;
      try {
        proc.kill();
      } catch (error) {
        log.debug("Could not kill yt-dlp:", error);
      }
    },
  };
}
