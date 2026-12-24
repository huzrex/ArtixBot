const { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require("discord.js");
const router = require("../utils/router");
const { embed, failure, UserError } = require("../utils/ui");

const ORDER = ["moderation", "automod", "tickets", "giveaways", "economy", "utility", "fun", "settings"];

function categories(client) {
  return ORDER.map((key) => ({
    ...client.modules.find((m) => m.category?.key === key).category,
    list: [...router.commands.values()].filter((c) => c.category?.key === key),
  }));
}

function view(client, userId, key = "home") {
  const all = categories(client);
  const current = all.find((c) => c.key === key);
  const e = current
    ? embed(`${current.emoji} ${current.label} commands`, current.list.map((c) => `**\`${router.PREFIX}${c.name}\`** — ${c.description}`).join("\n"))
    : embed("✨ Artix • Help Center", `Your all-in-one server assistant.\nPick a category from the menu below.\n\n**Prefix** \`${router.PREFIX}\`  •  **Slash** \`/\`  •  **${router.commands.size}** commands`)
        .addFields(all.map((c) => ({ name: `${c.emoji} ${c.label} · ${c.list.length}`, value: c.blurb, inline: true })));
  e.setThumbnail(client.user.displayAvatarURL()).setFooter({ text: `Artix • ${router.PREFIX}help <command> for details` });
  const menu = new StringSelectMenuBuilder().setCustomId(`help:pick:${userId}`).setPlaceholder("📚 Choose a category")
    .addOptions(all.map((c) => ({ label: c.label, value: c.key, description: c.blurb, emoji: c.emoji, default: c.key === key })));
  const home = new ButtonBuilder().setCustomId(`help:home:${userId}`).setLabel("Home").setEmoji("🏠").setStyle(ButtonStyle.Primary).setDisabled(!current);
  return { embeds: [e], components: [new ActionRowBuilder().addComponents(menu), new ActionRowBuilder().addComponents(home)] };
}

const commands = [{
  name: "help", description: "Open the help center", options: [{ name: "command", type: "string", description: "Command to explain" }],
  run: async (ctx, a) => {
    if (!a.command) return ctx.reply(view(ctx.client, ctx.user.id));
    const c = router.commands.get(a.command.toLowerCase().replace(/^[-/]/, ""));
    if (!c) throw new UserError("No command has that name.");
    const needs = c.mainOwner ? "Main bot owner" : [c.perm].flat().filter(Boolean).map(require("../utils/ui").permName).join(", ") || "Everyone";
    return ctx.reply(embed(`📖 ${c.name}`, c.description).addFields({ name: "Usage", value: router.usage(c) }, { name: "Required permission", value: needs }));
  },
}];

const components = {
  help: async (i, action, userId) => {
    if (i.user.id !== userId) {
      return i.reply({ embeds: [failure(`Run \`${router.PREFIX}help\` to open your own panel.`)], flags: MessageFlags.Ephemeral });
    }
    await i.update(view(i.client, userId, action === "pick" ? i.values[0] : "home"));
  },
};

module.exports = { category: { key: "utility", label: "Utility", emoji: "🧰", blurb: "Ping, uptime, info and polls" }, commands, components };
