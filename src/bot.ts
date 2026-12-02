import fs from "node:fs";
import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import { commandHandlers, registerCommands } from "./commands";
import { config } from "./config";
import { log } from "./logger";
import { buildControls, getGuildQueue } from "./playback/queue";

fs.mkdirSync(config.outputDir, { recursive: true });

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, (c) => {
  log.info(`Logged in as ${c.user.tag} (id: ${c.user.id})`);
  void registerCommands(c).catch((e) =>
    log.error("Slash command registration failed:", e),
  );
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