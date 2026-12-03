import type { ContainerBuilder, TextChannel, VoiceBasedChannel } from "discord.js";
import { config } from "../config";
import { getGuildQueue, type QueuedTrack } from "../playback/queue";
import { resolveYoutube, YoutubeError } from "./extract";
import { log } from "../logger";

export interface YoutubeRequestOptions {
  input: string;
  requesterId: string;
  voiceChannel: VoiceBasedChannel;
  textChannel: TextChannel;
  /** Publish a progress update to the user. */
  onStatus(content: string): Promise<unknown>;
  /** Deliver the "added to queue" card - replaces the channel message. */
  onCard(card: ContainerBuilder): Promise<unknown>;
}

/**
 * Resolve a YouTube URL or search query and add it to the guild queue.
 * Playback starts as soon as the stream is ready.
 */
export async function runYoutubeRequest(
  opts: YoutubeRequestOptions,
): Promise<void> {
  const { input, requesterId, voiceChannel, textChannel, onStatus, onCard } = opts;
  const queue = getGuildQueue(textChannel.guild.id);

  try {
    const track = await resolveYoutube(input);

    if (queue.size >= config.youtube.maxQueueSize) {
      await onStatus(
        `❌ The queue is full (${config.youtube.maxQueueSize} tracks). Skip or stop something first.`,
      );
      return;
    }

    const position = queue.size + 1;
    const queued: QueuedTrack = {
      kind: "youtube",
      youtube: track,
      title: track.title,
      requesterId,
    };
    await queue.announceAdded(queued, position, onCard);
    await queue.enqueue(queued, voiceChannel, textChannel);

    log.info(
      `YouTube track queued - title: "${track.title}", video: ${track.videoId}, duration: ${track.durationSec}s, position: ${position}`,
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
