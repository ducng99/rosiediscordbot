import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ContainerBuilder,
} from "discord.js";
import type { LoopMode, QueuedTrack } from "./queue";
import { container, heading, separator, text } from "../ui/components";
import { formatDuration } from "../youtube/extract";
import { log } from "../logger";

/** Accent colour of the playback cards. */
const ACCENT_COLOR = 0x57f287;

const LOOP_ORDER: LoopMode[] = ["off", "track", "queue"];

/** The loop mode a press of the loop button switches to. */
export function nextLoopMode(mode: LoopMode): LoopMode {
  return LOOP_ORDER[(LOOP_ORDER.indexOf(mode) + 1) % LOOP_ORDER.length]!;
}

/** Human readable name of a loop mode. */
export function loopLabel(mode: LoopMode): string {
  if (mode === "track") return "current song";
  if (mode === "queue") return "whole queue";
  return "off";
}

function trackLine(track: QueuedTrack): string {
  if (track.kind === "youtube") {
    return `[${track.title}](${track.youtube.webpageUrl}) · ${formatDuration(track.youtube.durationSec)}`;
  }
  return `**${track.title}** · AI generated`;
}

/** The card posted when a track joins the queue. */
export function addedToQueueCard(track: QueuedTrack, position: number) {
  return container(
    heading(`Song Added to Queue #${position}`),
    separator(),
    text(trackLine(track)),
  ).setAccentColor(ACCENT_COLOR);
}

/** The control buttons attached to each "now playing" message. */
export function buildControls(
  isPaused: boolean,
  loop: LoopMode,
): ActionRowBuilder<ButtonBuilder> {
  const toggle = new ButtonBuilder()
    .setCustomId("rosie:toggle")
    .setLabel(isPaused ? "▶ Resume" : "⏸ Pause")
    .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary);
  const skip = new ButtonBuilder()
    .setCustomId("rosie:skip")
    .setLabel("⏭ Skip")
    .setStyle(ButtonStyle.Primary);
  const loopButton = new ButtonBuilder()
    .setCustomId("rosie:loop")
    .setLabel("🔁 Loop")
    .setStyle(loop === "off" ? ButtonStyle.Secondary : ButtonStyle.Success);
  const stop = new ButtonBuilder()
    .setCustomId("rosie:stop")
    .setLabel("⏹ Stop")
    .setStyle(ButtonStyle.Danger);
  const queue = new ButtonBuilder()
    .setCustomId("rosie:queue")
    .setLabel("📜 Queue")
    .setStyle(ButtonStyle.Secondary);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    toggle,
    skip,
    loopButton,
    stop,
    queue,
  );
}

const durationCache = new Map<string, number | undefined>();

/** Length of a local audio file in seconds, or undefined when ffprobe cannot read it. */
async function probeDurationSec(filePath: string): Promise<number | undefined> {
  if (durationCache.has(filePath)) return durationCache.get(filePath);
  let seconds: number | undefined;
  try {
    const proc = Bun.spawn(
      [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        filePath,
      ],
      { stdout: "pipe", stderr: "ignore" },
    );
    const [stdout, code] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ]);
    if (code === 0) {
      const parsed = Number.parseFloat(stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0) seconds = parsed;
    }
  } catch (e) {
    log.debug("ffprobe could not read the audio duration:", e);
  }
  durationCache.set(filePath, seconds);
  return seconds;
}

async function trackDurationSec(track: QueuedTrack): Promise<number | undefined> {
  if (track.kind === "youtube") return track.youtube.durationSec;
  return probeDurationSec(track.filePath);
}

export interface NowPlayingState {
  isPaused: boolean;
  loop: LoopMode;
}

/** The "now playing" card with playback controls. */
export async function nowPlayingCard(
  track: QueuedTrack,
  state: NowPlayingState,
): Promise<ContainerBuilder> {
  const duration = await trackDurationSec(track);
  const title =
    track.kind === "youtube"
      ? `[${track.title}](${track.youtube.webpageUrl})`
      : `**${track.title}**`;
  const author =
    track.kind === "youtube" ? (track.youtube.uploader ?? "YouTube") : track.style;
  return container(
    heading("🎵 Music Panel"),
    separator(),
    text(title),
    text(`🎤 **Requested By**\n<@${track.requesterId}>`),
    text(`⏱ **Music Duration**\n${duration ? formatDuration(duration) : "unknown"}`),
    text(`🎼 **Music Author**\n${author}`),
    buildControls(state.isPaused, state.loop),
  ).setAccentColor(ACCENT_COLOR);
}