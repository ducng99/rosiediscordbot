import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { log } from "../logger";
import { runYoutubeRequest } from "../youtube/request";

export const playCommand = new SlashCommandBuilder()
  .setName("play")
  .setDescription("Play a YouTube video or search result in your voice channel")
  .addStringOption((option) =>
    option
      .setName("query")
      .setDescription("YouTube URL or search terms")
      .setRequired(true),
  )
  .toJSON();

export async function handlePlayCommand(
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