import {
  MessageFlags,
  type ContainerBuilder,
  type Message,
  type RepliableInteraction,
  type SendableChannels,
} from "discord.js";

/**
 * Sending helpers for Components V2 messages. Always go through these so the
 * `IsComponentsV2` flag is set - a V2 message may only carry components, no
 * `content` and no `embeds`.
 */

/** Payload for a component-only V2 message. */
export interface V2Options {
  flags: MessageFlags.IsComponentsV2;
  components: ContainerBuilder[];
}

export function v2Options(...containers: ContainerBuilder[]): V2Options {
  return { flags: MessageFlags.IsComponentsV2, components: containers };
}

/** Send a V2 message to a text channel. */
export async function sendV2(
  channel: SendableChannels,
  ...containers: ContainerBuilder[]
): Promise<Message> {
  return channel.send(v2Options(...containers));
}

/** Replace the components of an existing V2 message. */
export async function editV2(
  message: Message,
  ...containers: ContainerBuilder[]
): Promise<Message> {
  return message.edit({ components: containers });
}

/** Reply to an interaction with a V2 message. */
export function replyV2(
  interaction: RepliableInteraction,
  ...containers: ContainerBuilder[]
): Promise<Message> {
  return interaction.reply({
    flags: MessageFlags.IsComponentsV2,
    components: containers,
    fetchReply: true,
  });
}

/** Replace a deferred interaction reply with a V2 message. */
export function editReplyV2(
  interaction: RepliableInteraction,
  ...containers: ContainerBuilder[]
): Promise<Message> {
  return interaction.editReply(v2Options(...containers));
}

/** Reply to an interaction with a V2 message only the caller can see. */
export function replyEphemeralV2(
  interaction: RepliableInteraction,
  ...containers: ContainerBuilder[]
): Promise<Message> {
  return interaction.reply({
    flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral],
    components: containers,
    fetchReply: true,
  });
}