import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  type AudioPlayer,
  type AudioResource,
  type VoiceConnection,
} from "@discordjs/voice";
import type {
  ContainerBuilder,
  Message,
  TextChannel,
  VoiceBasedChannel,
} from "discord.js";
import type { Readable } from "node:stream";
import { config } from "../config";
import { log } from "../logger";
import { addedToQueueCard, nowPlayingCard } from "./card";
import { sendV2 } from "../ui/send";
import { openYoutubeStream, type YoutubeTrack } from "../youtube/extract";

export interface GeneratedTrack {
  kind: "generated";
  filePath: string;
  jobId: string;
  style: string;
  /** LLM-generated song title, shown in messages and attachment names. */
  title: string;
  idea: string;
  requesterId: string;
}

export interface YoutubeQueueTrack {
  kind: "youtube";
  youtube: YoutubeTrack;
  title: string;
  requesterId: string;
}

export type QueuedTrack = GeneratedTrack | YoutubeQueueTrack;

/** What `/loop` repeats once playback reaches the end of the queue. */
export type LoopMode = "off" | "track" | "queue";

interface StreamHandle {
  stream: Readable;
  kill(): void;
}

const MAX_CONSECUTIVE_FAILURES = 3;

/** Most queue entries listed by `/queue` before the list is truncated. */
const MAX_QUEUE_LISTED = 20;

function describeTrack(track: QueuedTrack): string {
  const source = track.kind === "youtube" ? "YouTube" : "generated";
  return `**${track.title}** (${source}, <@${track.requesterId}>)`;
}

/**
 * One queue per guild. Holds the voice connection + audio player, keeps the
 * track list, auto-advances when a track ends, and posts a "now playing"
 * message (with controls) each time a track starts.
 */
class GuildQueue {
  private songs: QueuedTrack[] = [];
  private connection?: VoiceConnection;
  private readonly player: AudioPlayer;
  private current?: QueuedTrack;
  private textChannel?: TextChannel;
  /** The "now playing" message for the current track, deleted when it ends. */
  private nowPlaying?: Message;
  /** Pending disconnect timer - fires when the queue has stayed empty for a while. */
  private disconnectTimer?: ReturnType<typeof setTimeout>;
  /** Set by stop() so the Idle handler doesn't immediately advance. */
  private stopped = false;
  /** The running yt-dlp stream, killed when the track ends, is skipped, or fails. */
  private currentStream?: StreamHandle;
  private consecutiveFailures = 0;
  private currentErrored = false;
  private loop: LoopMode = "off";
  /** Tracks already started, kept so `loop: "queue"` can requeue them. */
  private played: QueuedTrack[] = [];
  /** The advance the Idle handler is running right now, awaited by skip(). */
  private idleAdvance: Promise<void> = Promise.resolve();

  constructor() {
    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Play },
    });
    this.player.on("error", (error) => {
      log.error(
        `Audio player error: ${error instanceof Error ? error.message : String(error)}`,
      );
      this.currentErrored = true;
      this.endCurrentStream();
    });
    this.player.on(AudioPlayerStatus.Idle, () => {
      this.endCurrentStream();
      this.idleAdvance = this.advanceAfterTrackEnds();
      this.idleAdvance.catch((e) => log.error("Advance after track failed:", e));
    });
  }

  /** Runs on every Idle event: move to the next track, loop it, or stop. */
  private async advanceAfterTrackEnds(): Promise<void> {
    if (this.stopped) return;
    this.consecutiveFailures = this.currentErrored
      ? this.consecutiveFailures + 1
      : 0;
    this.currentErrored = false;
    const finished = this.current;
    this.current = undefined;
    await this.deleteNowPlayingMessage();

    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      log.error(`${this.consecutiveFailures} tracks failed in a row - stopping`);
      await this.stop();
      return;
    }
    if (finished && this.loop === "track") {
      log.debug(`Looping current track "${finished.title}"`);
      await this.startTrack(finished);
      return;
    }
    log.debug(`Player idle - auto-advancing`);
    await this.playNext();
  }

  get size(): number {
    return this.songs.length;
  }
  get isPlaying(): boolean {
    return this.player.state.status === AudioPlayerStatus.Playing;
  }
  get isPaused(): boolean {
    return this.player.state.status === AudioPlayerStatus.Paused;
  }
  /** The track playing right now, if any. */
  get currentTrack(): QueuedTrack | undefined {
    return this.current;
  }
  /** What `/loop` currently repeats. */
  get loopMode(): LoopMode {
    return this.loop;
  }
  get isConnected(): boolean {
    return (
      !!this.connection &&
      this.connection.state.status !== VoiceConnectionStatus.Destroyed
    );
  }

  /** Add a track. Connects if needed and starts playback if idle. */
  async enqueue(
    track: QueuedTrack,
    voiceChannel: VoiceBasedChannel | undefined,
    textChannel: TextChannel,
  ): Promise<void> {
    this.textChannel = textChannel;
    this.stopped = false;
    this.clearDisconnectTimer();
    this.songs.push(track);
    log.info(
      `Enqueued ${track.kind} track - title: "${track.title}", queue size: ${this.songs.length}, requester: ${track.requesterId}`,
    );

    if (!this.isConnected && voiceChannel) {
      await this.connect(voiceChannel);
    }
    if (this.player.state.status === AudioPlayerStatus.Idle) {
      log.debug(`Player idle - starting playback immediately`);
      this.playNext().catch((e) => log.error("playNext failed:", e));
    }
  }

  /**
   * Post the "added to queue" card for a track at 1-based `position`.
   * `post` overrides the send - used to turn an interaction reply into the card.
   */
  async announceAdded(
    track: QueuedTrack,
    position: number,
    post?: (card: ContainerBuilder) => Promise<unknown>,
  ): Promise<void> {
    const channel = this.textChannel;
    if (!post && !channel) return;
    try {
      const card = addedToQueueCard(track, position);
      if (post) await post(card);
      else await sendV2(channel!, card);
    } catch (e) {
      log.error("announceAdded failed:", e);
    }
  }

  private async connect(voiceChannel: VoiceBasedChannel): Promise<void> {
    log.info(
      `Connecting to voice channel ${voiceChannel.name} (${voiceChannel.id}) in guild ${voiceChannel.guild.id}`,
    );
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    });
    this.connection = connection;
    await entersState(connection, VoiceConnectionStatus.Ready, 30_000);
    connection.subscribe(this.player);
    log.info(`Voice connection ready`);
  }

  private async playNext(): Promise<void> {
    if (this.songs.length === 0 && this.loop === "queue" && this.played.length > 0) {
      this.songs.push(...this.played);
      this.played = [];
      log.info(`Loop queue - requeued ${this.songs.length} track(s)`);
    }
    const track = this.songs.shift();
    if (!track) {
      this.played = [];
      log.info(
        `Queue empty - leaving voice channel in ${config.voiceIdleMinutes} minute(s) unless a new track arrives`,
      );
      this.scheduleDisconnect();
      return;
    }
    this.played.push(track);
    await this.startTrack(track);
  }

  private async startTrack(track: QueuedTrack): Promise<void> {
    this.current = track;
    if (track.kind === "generated") {
      log.info(
        `Now playing generated song - title: "${track.title}", idea: "${track.idea}", style: "${track.style}", job: ${track.jobId}, remaining: ${this.songs.length}`,
      );
    } else {
      log.info(
        `Now playing YouTube track - title: "${track.title}", video: ${track.youtube.videoId}, remaining: ${this.songs.length}`,
      );
    }

    try {
      const resource = this.createResource(track);
      this.player.play(resource);
    } catch (error) {
      log.error(`Failed to start track "${track.title}":`, error);
      this.forgetPlayed(track);
      this.endCurrentStream();
      this.currentErrored = false;
      this.current = undefined;
      this.consecutiveFailures++;
      if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        log.error(`${this.consecutiveFailures} tracks failed in a row - stopping`);
        await this.stop();
        return;
      }
      await this.playNext();
      return;
    }

    await this.announce(track);
  }

  /** Drop a track from the played history (used when it failed to start). */
  private forgetPlayed(track: QueuedTrack): void {
    const index = this.played.indexOf(track);
    if (index >= 0) this.played.splice(index, 1);
  }

  private createResource(track: QueuedTrack): AudioResource {
    if (track.kind === "generated") {
      return createAudioResource(track.filePath);
    }
    const handle = openYoutubeStream(track.youtube);
    this.currentStream = handle;
    return createAudioResource(handle.stream, { inputType: StreamType.Arbitrary });
  }

  private async announce(track: QueuedTrack): Promise<void> {
    const channel = this.textChannel;
    if (!channel) return;
    try {
      this.nowPlaying = await sendV2(channel, await this.buildNowPlayingCard());
    } catch (e) {
      log.error("announce failed:", e);
    }
  }

  /** Rebuild the "now playing" card from the current queue state. */
  private async buildNowPlayingCard(): Promise<ContainerBuilder> {
    const track = this.current!;
    return nowPlayingCard(track, {
      isPaused: this.isPaused,
      loop: this.loop,
    });
  }

  /** The current "now playing" card, or undefined when nothing is playing. */
  async currentCard(): Promise<ContainerBuilder | undefined> {
    if (!this.current) return undefined;
    return this.buildNowPlayingCard();
  }

  /** Remove the current track's "now playing" message (ignore if already gone). */
  private async deleteNowPlayingMessage(): Promise<void> {
    const message = this.nowPlaying;
    this.nowPlaying = undefined;
    if (!message) return;
    try {
      await message.delete();
    } catch (e) {
      log.debug("Could not delete now-playing message:", e);
    }
  }

  /** Leave the voice channel after the idle delay unless a new track arrives first. */
  private scheduleDisconnect(): void {
    this.clearDisconnectTimer();
    const ms = config.voiceIdleMinutes * 60_000;
    this.disconnectTimer = setTimeout(() => {
      this.disconnectTimer = undefined;
      log.info(`Queue still empty - leaving voice channel`);
      this.disconnect();
    }, ms);
    // Never keep the process alive just to disconnect.
    this.disconnectTimer.unref?.();
  }

  private clearDisconnectTimer(): void {
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = undefined;
    }
  }

  /** Kill the current yt-dlp process, if any. Safe when nothing is streaming. */
  private endCurrentStream(): void {
    const handle = this.currentStream;
    this.currentStream = undefined;
    if (!handle) return;
    try {
      handle.kill();
    } catch (e) {
      log.debug("Could not stop yt-dlp:", e);
    }
  }

  /** Halt the current track and move to the next (if any). */
  async skip(): Promise<void> {
    if (this.player.state.status === AudioPlayerStatus.Idle) return;
    log.info(`Skipping current track`);
    this.currentErrored = false;
    this.endCurrentStream();
    this.player.stop(true); // triggers Idle -> advanceAfterTrackEnds
    await this.idleAdvance;
  }

  pause(): void {
    if (this.isPlaying) {
      log.info(`Pausing playback`);
      this.player.pause();
    }
  }

  resume(): void {
    if (this.isPaused) {
      log.info(`Resuming playback`);
      this.player.unpause();
    }
  }

  /** Change what happens when playback reaches the end of the queue. */
  setLoop(mode: LoopMode): void {
    this.loop = mode;
    log.info(`Loop mode set to ${mode}`);
  }

  /** Remove the queued track at 1-based `position`, or undefined if out of range. */
  removeAt(position: number): QueuedTrack | undefined {
    const index = position - 1;
    if (index < 0 || index >= this.songs.length) return undefined;
    const [removed] = this.songs.splice(index, 1);
    log.info(`Removed queued track at position ${position}: "${removed?.title}"`);
    return removed;
  }

  /** Drop every queued track and report how many were removed. */
  clearQueued(): number {
    const removed = this.songs.length;
    this.songs = [];
    this.played = [];
    log.info(`Cleared ${removed} queued track(s)`);
    return removed;
  }

  /** Multi-line summary of the current track, the queue and the loop mode. */
  formatQueue(): string {
    const lines: string[] = [];

    if (this.songs.length === 0) {
      lines.push("📜 Queue is empty.");
    } else {
      lines.push(`📜 **Queue (${this.songs.length}):**`);
      this.songs.slice(0, MAX_QUEUE_LISTED).forEach((track, i) => {
        lines.push(`${i + 1}. ${describeTrack(track)}`);
      });
      const hidden = this.songs.length - MAX_QUEUE_LISTED;
      if (hidden > 0) lines.push(`…and ${hidden} more.`);
    }
    const loopLabel =
      this.loop === "track"
        ? "current song"
        : this.loop === "queue"
          ? "whole queue"
          : "off";
    lines.push(`🔁 Loop: **${loopLabel}**`);
    return lines.join("\n");
  }

  /** Clear the queue, stop playback, and leave the voice channel. */
  async stop(): Promise<void> {
    log.info(`Stopping - clearing ${this.songs.length} queued track(s)`);
    this.stopped = true;
    this.songs = [];
    this.played = [];
    this.loop = "off";
    this.current = undefined;
    this.currentErrored = false;
    this.consecutiveFailures = 0;
    this.endCurrentStream();
    if (this.player.state.status !== AudioPlayerStatus.Idle) {
      this.player.stop(true);
    }
    await this.deleteNowPlayingMessage();
    this.disconnect();
  }

  private disconnect(): void {
    this.clearDisconnectTimer();
    if (this.connection) {
      log.info(`Disconnecting from voice channel`);
    }
    this.connection?.destroy();
    this.connection = undefined;
  }
}

const guilds = new Map<string, GuildQueue>();

export function getGuildQueue(guildId: string): GuildQueue {
  let q = guilds.get(guildId);
  if (!q) {
    q = new GuildQueue();
    guilds.set(guildId, q);
  }
  return q;
}
