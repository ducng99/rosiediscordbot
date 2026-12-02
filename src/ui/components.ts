import {
  ActionRowBuilder,
  ButtonBuilder,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";

/**
 * Reusable Components V2 builders. Cards are assembled from these so every V2
 * message in the bot looks alike; send them with the helpers in `./send`.
 */

/** Anything that can be dropped straight into a container. */
export type ContainerChild =
  | ActionRowBuilder<ButtonBuilder>
  | FileBuilder
  | MediaGalleryBuilder
  | SectionBuilder
  | SeparatorBuilder
  | TextDisplayBuilder;

/** A plain line of markdown text. */
export function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

/** A `##` heading line. */
export function heading(content: string): TextDisplayBuilder {
  return text(`## ${content}`);
}

/** A small grey `-#` subtext line. */
export function subtext(content: string): TextDisplayBuilder {
  return text(`-# ${content}`);
}

/** Spacer between blocks, with an optional divider line. */
export function separator(
  spacing: SeparatorSpacingSize = SeparatorSpacingSize.Small,
  divider = false,
): SeparatorBuilder {
  return new SeparatorBuilder().setSpacing(spacing).setDivider(divider);
}

/** Image shown on the right of a section. */
export function thumbnail(url: string, description?: string): ThumbnailBuilder {
  const builder = new ThumbnailBuilder().setURL(url);
  if (description) builder.setDescription(description);
  return builder;
}

/** Text with a button or thumbnail accessory on the right. */
export function section(
  content: string,
  accessory: ButtonBuilder | ThumbnailBuilder,
): SectionBuilder {
  const builder = new SectionBuilder().addTextDisplayComponents(text(content));
  return accessory instanceof ThumbnailBuilder
    ? builder.setThumbnailAccessory(accessory)
    : builder.setButtonAccessory(accessory);
}

/** Row of images. */
export function mediaGallery(...urls: string[]): MediaGalleryBuilder {
  const gallery = new MediaGalleryBuilder();
  for (const url of urls) {
    gallery.addItems(new MediaGalleryItemBuilder().setURL(url));
  }
  return gallery;
}

/** Group children into a bordered container, then set its accent colour. */
export function container(...children: ContainerChild[]): ContainerBuilder {
  const builder = new ContainerBuilder();
  for (const child of children) {
    if (child instanceof TextDisplayBuilder) {
      builder.addTextDisplayComponents(child);
    } else if (child instanceof SeparatorBuilder) {
      builder.addSeparatorComponents(child);
    } else if (child instanceof SectionBuilder) {
      builder.addSectionComponents(child);
    } else if (child instanceof MediaGalleryBuilder) {
      builder.addMediaGalleryComponents(child);
    } else if (child instanceof FileBuilder) {
      builder.addFileComponents(child);
    } else if (child instanceof ActionRowBuilder) {
      builder.addActionRowComponents(child);
    }
  }
  return builder;
}