import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { log } from "../logger";
import { MAX_SONGS_PER_REQUEST, runSongRequest } from "../songs/request";

export const generateCommand = new SlashCommandBuilder()
  .setName("generate")
  .setDescription("Generate song(s) from your prompt and queue them in your voice channel")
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

export async function handleGenerateCommand(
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

  // Generation takes minutes - defer so the request doesn't time out.
  await interaction.deferReply();

  // Then complete the deferred response with ONE webhook edit: only webhook
  // edits (editReply) clear the "is thinking..." loading state - raw message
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
    // Discord replaces the attachment list on edit - pass the existing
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
        ? `🎉 Finished - ${generated}/${count} songs queued for **${idea}** (${failed} failed).`
        : `🎉 All done - ${generated} songs queued for **${idea}**!`,
    });
  }
}