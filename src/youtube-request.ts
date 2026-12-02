import type { TextChannel, VoiceBasedChannel } from "discord.js";
import { config } from "./config";
import { getGuildQueue } from "./queue";
import { resolveYoutube, YoutubeError } from "./youtube";
import { log } from "./logger";

export interface YoutubeRequestOptions {
  input: string;
  requesterId: string;
  voiceChannel: VoiceBasedChannel;
  textChannel: TextChannel;
  /** Publish a progress update to the user. */
  onStatus(content: string): Promise<unknown>;
}

function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/**
 * Resolve a YouTube URL or search query and add it to the guild queue.
 * Playback starts as soon as the stream is ready.
 */
export async function runYoutubeRequest(
  opts: YoutubeRequestOptions,
): Promise<void> {
  const { input, requesterId, voiceChannel, textChannel, onStatus } = opts;
  const queue = getGuildQueue(textChannel.guild.id);

  try {
    await onStatus(`🔎 Searching YouTube for **${input}**...`);
    const track = await resolveYoutube(input);

    if (queue.size >= config.youtube.maxQueueSize) {
      await onStatus(
        `❌ The queue is full (${config.youtube.maxQueueSize} tracks). Skip or stop something first.`,
      );
      return;
    }

    const position = queue.size + 1;
    await queue.enqueue(
      {
        kind: "youtube",
        youtube: track,
        title: track.title,
        requesterId,
      },
      voiceChannel,
      textChannel,
    );

    log.info(
      `YouTube track queued - title: "${track.title}", video: ${track.videoId}, duration: ${track.durationSec}s, position: ${position}`,
    );
    await onStatus(
      `🎶 Queued **${track.title}** (${formatDuration(track.durationSec)}) - position #${position}.`,
    );
  } catch (error) {
    const message =
      error instanceof YoutubeError
        ? error.message
        : "Something went wrong while loading that YouTube video.";
    log.error(`YouTube request failed for "${input}":`, error);
    await onStatus(`❌ ${message}`);
  }
}
