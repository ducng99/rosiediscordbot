import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { getGuildQueue, type LoopMode } from "../playback/queue";

export const pauseCommand = new SlashCommandBuilder()
  .setName("pause")
  .setDescription("Pause the current song")
  .toJSON();

export const resumeCommand = new SlashCommandBuilder()
  .setName("resume")
  .setDescription("Resume the paused song")
  .toJSON();

export const skipCommand = new SlashCommandBuilder()
  .setName("skip")
  .setDescription("Skip the current song")
  .toJSON();

export const stopCommand = new SlashCommandBuilder()
  .setName("stop")
  .setDescription("Stop playback, clear the queue and leave the voice channel")
  .toJSON();

export const loopCommand = new SlashCommandBuilder()
  .setName("loop")
  .setDescription("Set the loop mode for this server's queue")
  .addStringOption((option) =>
    option
      .setName("mode")
      .setDescription("What to repeat when the queue runs out")
      .setRequired(true)
      .addChoices(
        { name: "Off", value: "off" },
        { name: "Current song", value: "track" },
        { name: "Whole queue", value: "queue" },
      ),
  )
  .toJSON();

export const queueCommand = new SlashCommandBuilder()
  .setName("queue")
  .setDescription("Show the current song and what is queued next")
  .toJSON();

export const removeCommand = new SlashCommandBuilder()
  .setName("remove")
  .setDescription("Remove a queued song by position, or clear the whole queue")
  .addIntegerOption((option) =>
    option
      .setName("position")
      .setDescription("Position in the queue, as shown by /queue")
      .setMinValue(1),
  )
  .addBooleanOption((option) =>
    option
      .setName("all")
      .setDescription("Remove every queued song instead of a single one"),
  )
  .toJSON();

/** Playback confirmations are only interesting to whoever ran the command. */
async function replyControl(
  interaction: ChatInputCommandInteraction,
  content: string,
): Promise<void> {
  await interaction.reply({ content, ephemeral: true });
}

/** The guild's queue, or undefined after telling the user this is guild-only. */
async function requireQueue(
  interaction: ChatInputCommandInteraction,
): Promise<ReturnType<typeof getGuildQueue> | undefined> {
  if (!interaction.inCachedGuild()) {
    await replyControl(interaction, "This only works inside a server.");
    return undefined;
  }
  return getGuildQueue(interaction.guildId);
}

export async function handlePauseCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (queue.isPaused) {
    await replyControl(interaction, ":pause_button: Already paused.");
    return;
  }
  if (!queue.isPlaying) {
    await replyControl(interaction, ":stop_button: Nothing is playing.");
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  queue.pause();
  await interaction.deleteReply();
}

export async function handleResumeCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (queue.isPlaying) {
    await replyControl(interaction, ":arrow_forward: Already playing.");
    return;
  }
  if (!queue.isPaused) {
    await replyControl(interaction, ":stop_button: Nothing is paused.");
    return;
  }
  queue.resume();
  await replyControl(interaction, ":arrow_forward: Resumed.");
}

export async function handleSkipCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (!queue.isPlaying && !queue.isPaused) {
    await replyControl(interaction, ":stop_button: Nothing is playing.");
    return;
  }
  await queue.skip();
  await interaction.reply({ content: ":track_next: Skipped." });
}

export async function handleStopCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  await interaction.deferReply({ ephemeral: true });
  await queue.stop();
  await interaction.deleteReply();
}

export async function handleLoopCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  const mode = interaction.options.getString("mode", true) as LoopMode;
  queue.setLoop(mode);
  const label =
    mode === "track" ? "current song" : mode === "queue" ? "whole queue" : "off";
  await interaction.reply({ content: `🔁 Loop set to **${label}**.` });
}

export async function handleQueueCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  const content = queue.formatQueue();
  await interaction.reply({ content: content.slice(0, 2000) });
}

export async function handleRemoveCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;

  if (interaction.options.getBoolean("all") ?? false) {
    const removed = queue.clearQueued();
    if (removed === 0) {
      await replyControl(interaction, "📜 The queue is already empty.");
      return;
    }
    await interaction.reply({ content: `🗑 Removed ${removed} queued song(s).` });
    return;
  }

  const position = interaction.options.getInteger("position");
  if (!position) {
    await replyControl(
      interaction,
      "Give me a `position` (see `/queue`) or set `all` to true.",
    );
    return;
  }

  const removed = queue.removeAt(position);
  if (!removed) {
    await replyControl(
      interaction,
      `❌ No song at position ${position} - the queue holds ${queue.size} song(s).`,
    );
    return;
  }
  const title =
    removed.kind === "youtube"
      ? `[${removed.title}](${removed.youtube.webpageUrl})`
      : removed.title;
  await interaction.reply({ content: `🗑 Removed ${title}.` });
}
