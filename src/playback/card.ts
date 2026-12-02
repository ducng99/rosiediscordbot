import type { QueuedTrack } from "./queue";
import { container, heading, separator, text } from "../ui/components";
import { formatDuration } from "../youtube/extract";

/** Accent colour of the "added to queue" card. */
const ACCENT_COLOR = 0x57f287;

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