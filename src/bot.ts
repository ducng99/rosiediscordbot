import fs from "node:fs";
import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
} from "discord.js";
import { config } from "./config";
import { buildControls, getGuildQueue, type LoopMode } from "./queue";
import { MAX_SONGS_PER_REQUEST, runSongRequest } from "./song-request";
import { runYoutubeRequest } from "./youtube-request";
import { log } from "./logger";

fs.mkdirSync(config.outputDir, { recursive: true });

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Channel],
});

const generateCommand = new SlashCommandBuilder()
  .setName("generate")
  .setDescription("Generate song(s) from a prompt and queue them in your voice channel")
  .addStringOption((option) =>
    option
      .setName("prompt")
      .setDescription("What should the song be about?")
      .setRequired(true),
  )
  .addIntegerOption((option) =>
    option
      .setName("count")
      .setDescription(
        `How many different songs to generate (1-${MAX_SONGS_PER_REQUEST}, default 1)`,
      )
      .setMinValue(1)
      .setMaxValue(MAX_SONGS_PER_REQUEST),
  )
  .toJSON();

const playCommand = new SlashCommandBuilder()
  .setName("play")
  .setDescription("Play a YouTube video or search result in your voice channel")
  .addStringOption((option) =>
    option
      .setName("query")
      .setDescription("YouTube URL or search terms")
      .setRequired(true),
  )
  .toJSON();

const pauseCommand = new SlashCommandBuilder()
  .setName("pause")
  .setDescription("Pause the current song")
  .toJSON();

const resumeCommand = new SlashCommandBuilder()
  .setName("resume")
  .setDescription("Resume the paused song")
  .toJSON();

const skipCommand = new SlashCommandBuilder()
  .setName("skip")
  .setDescription("Skip the current song")
  .toJSON();

const stopCommand = new SlashCommandBuilder()
  .setName("stop")
  .setDescription("Stop playback, clear the queue and leave the voice channel")
  .toJSON();

const loopCommand = new SlashCommandBuilder()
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

const queueCommand = new SlashCommandBuilder()
  .setName("queue")
  .setDescription("Show the current song and what is queued next")
  .toJSON();

const removeCommand = new SlashCommandBuilder()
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

const commands = [
  generateCommand,
  playCommand,
  pauseCommand,
  resumeCommand,
  skipCommand,
  stopCommand,
  loopCommand,
  queueCommand,
  removeCommand,
];

const commandNames = commands
  .map((command) => `/${command.name}`)
  .join(", ");

client.once(Events.ClientReady, (c) => {
  log.info(`Logged in as ${c.user.tag} (id: ${c.user.id})`);
  const register = config.discordGuildId
    ? c.application.commands.set(commands, config.discordGuildId)
    : c.application.commands.set(commands);
  register
    .then(() =>
      log.info(
        config.discordGuildId
          ? `Registered ${commandNames} in guild ${config.discordGuildId}`
          : `Registered ${commandNames} globally`,
      ),
    )
    .catch((e) => log.error("Slash command registration failed:", e));
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    const handler = commandHandlers[interaction.commandName];
    if (!handler) return;
    await handler(interaction).catch((e) =>
      log.error(`/${interaction.commandName} command failed:`, e),
    );
    return;
  }

  if (!interaction.isButton()) return;
  if (!interaction.customId.startsWith("rosie:")) return;

  log.info(
    `Button ${interaction.customId} pressed by ${interaction.user.tag} in guild ${interaction.guildId}`,
  );
  const queue = getGuildQueue(interaction.guildId!);
  let label: string;
  switch (interaction.customId) {
    case "rosie:toggle":
      if (queue.isPaused) {
        queue.resume();
        label = "▶ Resumed";
      } else if (queue.isPlaying) {
        queue.pause();
        label = "⏸ Paused";
      } else {
        label = "Nothing playing";
      }
      break;
    case "rosie:skip":
      queue.skip();
      label = "⏭ Skipped";
      break;
    case "rosie:stop":
      queue.stop();
      label = "⏹ Stopped";
      break;
    default:
      return;
  }

  await interaction.reply({ content: label, ephemeral: true });
  await refreshControls(interaction, queue);
});

async function handleGenerateCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const idea = interaction.options.getString("prompt", true).trim();
  const count = interaction.options.getInteger("count") ?? 1;

  log.info(
    `/generate from ${interaction.user.tag} (${interaction.user.id}) in guild ${interaction.guildId}: "${idea}" x${count}`,
  );

  if (!idea) {
    await interaction.reply({
      content: "Tell me what the song should be about! 🎶",
      ephemeral: true,
    });
    return;
  }

  if (!interaction.inCachedGuild()) {
    await interaction.reply({
      content: "This only works inside a server.",
      ephemeral: true,
    });
    return;
  }

  const voiceChannel = interaction.member.voice?.channel;
  if (!voiceChannel) {
    log.warn(`User ${interaction.user.tag} is not in a voice channel`);
    await interaction.reply({
      content: "Join a voice channel first, then run `/generate`! 🎧",
      ephemeral: true,
    });
    return;
  }

  // Generation takes minutes — defer so the request doesn't time out.
  await interaction.deferReply();

  // Then complete the deferred response with ONE webhook edit: only webhook
  // edits (editReply) clear the "is thinking..." loading state — raw message
  // edits don't. The token is fresh here, so this single call is safely
  // inside the 15-minute window. All later edits go through the Message
  // object: interaction tokens (editReply/followUp) expire and long
  // multi-song requests would otherwise die with 401 50027.
  const statusMessage = await interaction.editReply({
    content: `🎶 Working on **${idea}**...`,
  });

  const { generated, failed } = await runSongRequest({
    idea,
    count,
    requesterId: interaction.user.id,
    voiceChannel,
    textChannel: interaction.channel as never,
    onStatus: (content) => statusMessage.edit({ content }),
    // Discord replaces the attachment list on edit — pass the existing
    // attachments as the keep-list or they're dropped.
    onFile: (file) =>
      statusMessage.edit({
        files: [file],
        attachments: [...statusMessage.attachments.values()],
      }),
  });

  if (count > 1) {
    await statusMessage.edit({
      content: failed
        ? `🎉 Finished — ${generated}/${count} songs queued for **${idea}** (${failed} failed).`
        : `🎉 All done — ${generated} songs queued for **${idea}**!`,
    });
  }
}

async function handlePlayCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const query = interaction.options.getString("query", true).trim();

  log.info(
    `/play from ${interaction.user.tag} (${interaction.user.id}) in guild ${interaction.guildId}: "${query}"`,
  );

  if (!query) {
    await interaction.reply({
      content: "Give me a YouTube URL or some search terms! 🎶",
      ephemeral: true,
    });
    return;
  }

  if (!interaction.inCachedGuild()) {
    await interaction.reply({
      content: "This only works inside a server.",
      ephemeral: true,
    });
    return;
  }

  const voiceChannel = interaction.member.voice?.channel;
  if (!voiceChannel) {
    log.warn(`User ${interaction.user.tag} is not in a voice channel`);
    await interaction.reply({
      content: "Join a voice channel first, then run `/play`! 🎧",
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply();
  const statusMessage = await interaction.editReply({
    content: `🔎 Searching YouTube for **${query}**...`,
  });

  await runYoutubeRequest({
    input: query,
    requesterId: interaction.user.id,
    voiceChannel,
    textChannel: interaction.channel as never,
    onStatus: (content) => statusMessage.edit({ content }),
  });
}

const commandHandlers: Record<
  string,
  (interaction: ChatInputCommandInteraction) => Promise<void>
> = {
  generate: handleGenerateCommand,
  play: handlePlayCommand,
  pause: handlePauseCommand,
  resume: handleResumeCommand,
  skip: handleSkipCommand,
  stop: handleStopCommand,
  loop: handleLoopCommand,
  queue: handleQueueCommand,
  remove: handleRemoveCommand,
};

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

async function handlePauseCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (queue.isPaused) {
    await replyControl(interaction, "⏸ Already paused.");
    return;
  }
  if (!queue.isPlaying) {
    await replyControl(interaction, "⏹ Nothing is playing.");
    return;
  }
  queue.pause();
  await replyControl(interaction, "⏸ Paused.");
}

async function handleResumeCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (queue.isPlaying) {
    await replyControl(interaction, "▶ Already playing.");
    return;
  }
  if (!queue.isPaused) {
    await replyControl(interaction, "⏹ Nothing is paused.");
    return;
  }
  queue.resume();
  await replyControl(interaction, "▶ Resumed.");
}

async function handleSkipCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  if (!queue.isPlaying && !queue.isPaused) {
    await replyControl(interaction, "⏹ Nothing is playing.");
    return;
  }
  queue.skip();
  await interaction.reply({ content: "⏭ Skipped." });
}

async function handleStopCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  queue.stop();
  await replyControl(interaction, "⏹ Stopped and left the voice channel.");
}

async function handleLoopCommand(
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

async function handleQueueCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const queue = await requireQueue(interaction);
  if (!queue) return;
  const content = queue.formatQueue();
  await interaction.reply({ content: content.slice(0, 2000) });
}

async function handleRemoveCommand(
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
      `❌ No song at position ${position} — the queue holds ${queue.size} song(s).`,
    );
    return;
  }
  await interaction.reply({ content: `🗑 Removed **${removed.title}**.` });
}

async function refreshControls(
  interaction: ButtonInteraction,
  queue: ReturnType<typeof getGuildQueue>,
): Promise<void> {
  const message = interaction.message as Message;
  if (!message) return;
  try {
    await message.edit({ components: [buildControls(queue.isPaused)] });
  } catch (e) {
    log.debug("refreshControls: could not edit message:", e);
  }
}

client.login(config.discordToken);
