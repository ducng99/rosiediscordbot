import type { ChatInputCommandInteraction, Client } from "discord.js";
import { config } from "../config";
import { log } from "../logger";
import { generateCommand, handleGenerateCommand } from "./generate";
import { playCommand, handlePlayCommand } from "./play";
import {
  handleLoopCommand,
  handlePauseCommand,
  handleQueueCommand,
  handleRemoveCommand,
  handleResumeCommand,
  handleSkipCommand,
  handleStopCommand,
  loopCommand,
  pauseCommand,
  queueCommand,
  removeCommand,
  resumeCommand,
  skipCommand,
  stopCommand,
} from "./playback";

/** Every command the bot exposes. */
export const commands = [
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

const commandNames = commands.map((command) => `/${command.name}`).join(", ");

export const commandHandlers: Record<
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

/** Register the commands on startup - per guild when DISCORD_GUILD_ID is set. */
export async function registerCommands(client: Client<true>): Promise<void> {
  const register = config.discordGuildId
    ? client.application.commands.set(commands, config.discordGuildId)
    : client.application.commands.set(commands);
  await register;
  log.info(
    config.discordGuildId
      ? `Registered ${commandNames} in guild ${config.discordGuildId}`
      : `Registered ${commandNames} globally`,
  );
}