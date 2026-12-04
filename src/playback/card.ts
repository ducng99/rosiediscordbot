import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ContainerBuilder,
} from "discord.js";
import type { LoopMode, QueuedTrack } from "./queue";
import { container, heading, separator, text } from "../ui/components";
import { formatDuration } from "../youtube/extract";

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
  return `[${track.title}](${track.youtube.webpageUrl}) · ${formatDuration(track.youtube.durationSec)}`;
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

export interface NowPlayingState {
  isPaused: boolean;
  loop: LoopMode;
}

/** The "now playing" card with playback controls. */
export async function nowPlayingCard(
  track: QueuedTrack,
  state: NowPlayingState,
): Promise<ContainerBuilder> {
  const duration = track.youtube.durationSec;
  const title = `[${track.title}](${track.youtube.webpageUrl})`;
  const author = track.youtube.uploader ?? "YouTube";
  return container(
    heading(":cd: Music Panel"),
    separator(),
    text(title),
    text(`${duration ? formatDuration(duration) : "unknown"} • ${author}`),
    text(`-# :microphone: Requested by: <@${track.requesterId}>`),
    buildControls(state.isPaused, state.loop),
  ).setAccentColor(ACCENT_COLOR);
}
