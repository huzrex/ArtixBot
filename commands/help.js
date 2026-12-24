const { ActionRowBuilder, ContainerBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require("discord.js");
const router = require("../utils/router");
const { card, header, divider, text, quote, embed, failure, permName, UserError } = require("../utils/ui");

// Two menus, as two lists of categories.
const MENUS = [["moderation", "automod", "tickets", "giveaways"], ["economy", "utility", "fun", "settings"]];
const PLACEHOLDERS = ["Choose a category... (server tools)", "Choose a category... (community)"];

const category = (client, key) => ({
  ...client.modules.find((m) => m.category?.key === key).category,
  list: [...router.commands.values()].filter((c) => c.category?.key === key),
});

// Invite always shows; the others appear once their URL variables are set.
function links(client) {
  const invite = `https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot+applications.commands&permissions=8`;
  const rows = [
    [["Website", process.env.WEBSITE_URL], ["Vote", process.env.VOTE_URL]],
    [["Support", process.env.SUPPORT_URL], ["Invite", invite]],
  ];
  return rows.map((row) => row.filter(([, url]) => url).map(([label, url]) => `[${label}](${url})`).join(" • ")).filter(Boolean).join("\n");
}

function view(client, guildId, userId, key) {
  const prefix = router.prefixes(guildId)[0];
  const icon = client.user.displayAvatarURL({ extension: "png", size: 256 });
  const current = key && category(client, key);
  const box = new ContainerBuilder();
  if (current) {
    const list = current.list.map((c) => `\`${prefix}${c.name}\` — ${c.description}`).join("\n");
    header(box, `## ${current.label} Commands\n${quote(list)}`, icon);
  } else {
    header(box, `## Artix Help Menu\n${quote(`Click to drop down and easily discover the commands <3\nType \`${prefix}help [command name]\` for more help.`)}`, icon);
    box.addSeparatorComponents((s) => s.setDivider(false));
    box.addTextDisplayComponents(text(quote(links(client))));
  }
  divider(box);
  box.addTextDisplayComponents(text(`Thanks for choosing Artix\n-# ${router.commands.size} commands • Prefix ${router.prefixes(guildId).map((p) => `\`${p}\``).join(" ")} • Slash \`/\``));
  MENUS.forEach((keys, n) => {
    divider(box);
    const menu = new StringSelectMenuBuilder().setCustomId(`help:pick${n}:${userId}`).setPlaceholder(PLACEHOLDERS[n])
      .addOptions(keys.map((k) => category(client, k)).map((c) => ({ label: c.label, value: c.key, description: c.blurb, emoji: c.emoji, default: c.key === key })));
    box.addActionRowComponents(new ActionRowBuilder().addComponents(menu));
  });
  if (current) {
    const home = new ButtonBuilder().setCustomId(`help:home:${userId}`).setLabel("Home").setStyle(ButtonStyle.Secondary);
    box.addActionRowComponents(new ActionRowBuilder().addComponents(home));
  }
  return { components: [box], flags: MessageFlags.IsComponentsV2 };
}

const commands = [{
  name: "help", description: "Open the help center", options: [{ name: "command", type: "string", description: "Command to explain" }],
  run: async (ctx, a) => {
    if (!a.command) return ctx.reply(view(ctx.client, ctx.guild.id, ctx.user.id));
    const c = router.commands.get(a.command.toLowerCase().replace(/^\//, "").replace(ctx.prefix, ""));
    if (!c) throw new UserError("No command has that name.");
    const needs = c.mainOwner ? "Main bot owner" : [c.perm].flat().filter(Boolean).map(permName).join(", ") || "Everyone";
    return ctx.reply(embed(`📖 ${c.name}`, c.description).addFields({ name: "Usage", value: router.usage(c, ctx.prefix) }, { name: "Required permission", value: needs }));
  },
}];

const components = {
  help: async (i, action, userId) => {
    if (i.user.id !== userId) {
      return i.reply(card({ embeds: [failure(`Run \`${router.prefixes(i.guildId)[0]}help\` to open your own panel.`)], flags: MessageFlags.Ephemeral }));
    }
    await i.update(view(i.client, i.guildId, userId, action.startsWith("pick") ? i.values[0] : null));
  },
};

module.exports = { category: { key: "utility", label: "Utility", emoji: "🧰", blurb: "Ping, uptime, info and polls" }, commands, components };
