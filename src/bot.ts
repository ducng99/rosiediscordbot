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
import { loopLabel, nextLoopMode } from "./playback/card";
import { getGuildQueue } from "./playback/queue";
import { editV2 } from "./ui/send";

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
      await queue.skip();
      label = "⏭ Skipped";
      break;
    case "rosie:stop":
      await queue.stop();
      label = "⏹ Stopped";
      break;
    case "rosie:loop": {
      const next = nextLoopMode(queue.loopMode);
      queue.setLoop(next);
      label = `🔁 Loop set to **${loopLabel(next)}**.`;
      break;
    }
    case "rosie:queue":
      await interaction.reply({
        content: queue.formatQueue().slice(0, 2000),
        ephemeral: true,
      });
      return;
    default:
      return;
  }

  await interaction.reply({ content: label, ephemeral: true });
  await refreshNowPlaying(interaction, queue);
});

async function refreshNowPlaying(
  interaction: ButtonInteraction,
  queue: ReturnType<typeof getGuildQueue>,
): Promise<void> {
  const message = interaction.message as Message | undefined;
  if (!message) return;
  const card = await queue.currentCard();
  if (!card) return;
  try {
    await editV2(message, card);
  } catch (e) {
    log.debug("refreshNowPlaying: could not edit message:", e);
  }
}

client.login(config.discordToken);