const {
  EmbedBuilder, PermissionsBitField, ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder,
  SeparatorBuilder, MediaGalleryBuilder, FileBuilder, MessageFlags,
} = require("discord.js");

const COLORS = { brand: 0x8b5cf6, success: 0x22c55e, error: 0xef4444, warn: 0xf59e0b, info: 0x3b82f6 };

function embed(title, description, color = COLORS.brand) {
  const e = new EmbedBuilder().setColor(color).setTitle(title).setFooter({ text: "Thanks for choosing Artix" });
  if (description) e.setDescription(String(description).slice(0, 4096));
  return e;
}
const success = (title, text) => embed(`✅ ${title}`, text, COLORS.success);
const failure = (text, title = "Error") => embed(`❌ ${title}`, text, COLORS.error);
const warning = (title, text) => embed(`⚠️ ${title}`, text, COLORS.warn);

// An expected problem, shown to the user as an error embed.
class UserError extends Error {
  constructor(message, title) {
    super(message);
    this.title = title;
  }
}

function permName(flag) {
  if (flag === "ManageGuild") return "Manage Server";
  if (flag === "ModerateMembers") return "Timeout Members";
  const key = new PermissionsBitField(PermissionsBitField.Flags[flag]).toArray()[0] || flag;
  return key.replace(/([a-z])([A-Z])/g, "$1 $2");
}

const time = (ms, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;

function duration(msTotal) {
  const s = Math.floor(msTotal / 1000);
  const parts = [[Math.floor(s / 86400), "d"], [Math.floor(s / 3600) % 24, "h"], [Math.floor(s / 60) % 60, "m"], [s % 60, "s"]];
  return parts.filter(([n]) => n).map(([n, u]) => n + u).join(" ") || "0s";
}

// Replies are written as embeds and sent as cards (Discord "Components V2").
let brandIcon = null;
const setBrand = (url) => (brandIcon = url);

const text = (content) => new TextDisplayBuilder().setContent(content);
const quote = (value) => String(value).split("\n").map((line) => `> ${line}`).join("\n");

// A title block with a picture on the right, when there is one.
function header(container, content, icon = brandIcon) {
  if (!icon) return container.addTextDisplayComponents(text(content));
  return container.addSectionComponents(
    new SectionBuilder().addTextDisplayComponents(text(content)).setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)),
  );
}

const divider = (container) => container.addSeparatorComponents(new SeparatorBuilder());

function toContainer(data, budget) {
  const container = new ContainerBuilder();
  // Discord allows 4000 characters of text per message.
  const take = (s) => {
    const part = s.slice(0, Math.max(1, budget.left));
    budget.left -= part.length;
    return part;
  };
  const top = [data.title && `## ${data.title}`, data.description && quote(data.description)].filter(Boolean).join("\n");
  header(container, take(top || "\u200b"), data.thumbnail?.url);
  if (data.fields?.length) {
    divider(container);
    const lines = data.fields.map((f) => quote(f.inline ? `**${f.name}:** ${f.value}` : `**${f.name}**\n${f.value}`));
    container.addTextDisplayComponents(text(take(lines.join("\n"))));
  }
  if (data.image?.url) {
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({ media: { url: data.image.url } }));
  }
  return container;
}

// Turns an embed, or a message with embeds, into its card form.
function card(input) {
  const payload = input instanceof EmbedBuilder ? { embeds: [input] } : input;
  if (!payload.embeds?.length) return payload;
  const { embeds, components = [], content, files, flags = 0, ...rest } = payload;
  const budget = { left: 3800 - (content?.length || 0) };
  const data = embeds.map((e) => e.data ?? e);
  const containers = data.map((d) => toContainer(d, budget));
  const last = containers.at(-1);
  for (const file of files || []) last.addFileComponents(new FileBuilder().setURL(`attachment://${file.name}`));
  if (components.length) divider(last).addActionRowComponents(...components);
  const footer = data.at(-1).footer?.text;
  if (footer) divider(last).addTextDisplayComponents(text(`-# ${footer}`));
  return {
    ...rest,
    ...(files && { files }),
    components: [...(content ? [text(content)] : []), ...containers],
    flags: flags | MessageFlags.IsComponentsV2,
  };
}

module.exports = { card, header, divider, text, quote, setBrand, COLORS, embed, success, failure, warning, UserError, permName, time, duration };
