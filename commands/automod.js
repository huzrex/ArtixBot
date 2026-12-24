const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P, MessageFlags } = require("discord.js");
const { db, save } = require("../utils/store");
const { embed, success, warning, UserError } = require("../utils/ui");
const { modlog } = require("../utils/modlog");

const RULES = {
  invites: "Invite links", links: "All links", spam: "Fast spam", duplicates: "Repeated messages",
  mentions: "Mass mentions", caps: "Excessive caps", words: "Blocked words",
};

function config(guildId) {
  return (db.automod[guildId] ??= {
    enabled: false,
    rules: { invites: true, links: false, spam: true, duplicates: true, mentions: true, caps: false, words: true },
    words: [], exemptRoles: [], exemptChannels: [], timeoutAfter: 3, timeoutMinutes: 10,
  });
}

function panel(guildId) {
  const c = config(guildId);
  const state = (on) => (on ? "🟢 On" : "🔴 Off");
  const e = embed("🤖 AutoMod control panel", `Protection is **${c.enabled ? "active" : "disabled"}**. Members with Manage Messages are exempt.`)
    .addFields(
      ...Object.entries(RULES).map(([k, label]) => ({ name: label, value: state(c.rules[k]), inline: true })),
      { name: "Punishment", value: c.timeoutAfter ? `${c.timeoutMinutes} min timeout after ${c.timeoutAfter} strikes in 10 min` : "Delete only" },
      { name: "Exempt", value: [...c.exemptRoles.map((r) => `<@&${r}>`), ...c.exemptChannels.map((x) => `<#${x}>`)].join(" ") || "None" },
    );
  const button = (id, label, on) => new ButtonBuilder().setCustomId(`automod:${id}`).setLabel(label).setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary);
  const buttons = [
    button("master", c.enabled ? "AutoMod: On" : "AutoMod: Off", c.enabled),
    ...Object.entries(RULES).map(([k, label]) => button(`rule:${k}`, label, c.rules[k])),
  ];
  return { embeds: [e], components: [0, 4].map((i) => new ActionRowBuilder().addComponents(buttons.slice(i, i + 4))) };
}

const history = new Map(); // recent messages per member
const strikes = new Map();

function violation(c, message, isEdit) {
  const text = message.content;
  const r = c.rules;
  if (r.invites && /(discord\.gg|discord(app)?\.com\/invite)\/\S+/i.test(text)) return "Invite links are not allowed";
  if (r.links && /https?:\/\/\S+/i.test(text)) return "Links are not allowed";
  if (r.words && c.words.length) {
    const padded = ` ${text.toLowerCase().split(/[^\p{L}\p{N}]+/u).join(" ")} `;
    if (c.words.some((w) => padded.includes(` ${w} `))) return "That word is not allowed";
  }
  if (r.mentions && message.mentions.users.size + message.mentions.roles.size + (/@(everyone|here)/.test(text) ? 5 : 0) >= 5) return "Too many mentions";
  const letters = text.match(/\p{L}/gu) || [];
  if (r.caps && letters.length >= 12 && letters.filter((l) => l !== l.toLowerCase()).length / letters.length > 0.7) return "Too many capital letters";
  if (isEdit) return null;

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const recent = (history.get(key) || []).filter((m) => now - m.at < 15_000);
  recent.push({ at: now, text: text.toLowerCase() });
  history.set(key, recent);
  if (r.spam && recent.filter((m) => now - m.at < 6000).length >= 5) return "Slow down, you are spamming";
  if (r.duplicates && text && recent.filter((m) => m.text === text.toLowerCase()).length >= 3) return "Stop repeating the same message";
  return null;
}

async function moderate(message, isEdit = false) {
  const c = db.automod[message.guild.id];
  if (!c?.enabled || c.exemptChannels.includes(message.channel.id)) return false;
  if (message.channel.permissionsFor(message.member)?.has(P.ManageMessages)) return false;
  if (message.member.roles.cache.some((r) => c.exemptRoles.includes(r.id))) return false;
  const why = violation(c, message, isEdit);
  if (!why) return false;

  await message.delete().catch(() => {});
  const key = `${message.guild.id}:${message.author.id}`;
  const list = (strikes.get(key) || []).filter((t) => Date.now() - t < 600_000);
  list.push(Date.now());
  strikes.set(key, list);

  let action = `Strike ${list.length}`;
  if (c.timeoutAfter && list.length >= c.timeoutAfter && message.member.moderatable) {
    await message.member.timeout(c.timeoutMinutes * 60_000, `AutoMod: ${why}`).catch(console.error);
    action = `Timed out for ${c.timeoutMinutes} minutes`;
    strikes.delete(key);
  }
  const note = await message.channel.send({ embeds: [warning("AutoMod", `${message.author}, ${why.toLowerCase()}.\n**${action}**`)] }).catch(() => null);
  if (note) setTimeout(() => note.delete().catch(() => {}), 6000);
  await modlog(message.guild, warning("AutoMod action", `**Member:** ${message.author}\n**Channel:** ${message.channel}\n**Rule:** ${why}\n**Action:** ${action}`));
  return true;
}

const manage = { perm: "ManageGuild" };
const action = { name: "action", type: "string", required: true, choices: ["add", "remove", "list"], description: "add, remove or list" };

function toggle(list, value, add) {
  const i = list.indexOf(value);
  if (add && i < 0) list.push(value);
  if (!add && i >= 0) list.splice(i, 1);
}

const commands = [
  { ...manage, name: "automod", description: "Open the AutoMod control panel", run: (ctx) => ctx.reply(panel(ctx.guild.id)) },
  {
    ...manage, name: "badword", description: "Manage blocked words", private: true,
    options: [action, { name: "word", type: "string", description: "Word or phrase" }],
    run: async (ctx, a) => {
      const c = config(ctx.guild.id);
      await ctx.message?.delete().catch(() => {});
      const send = (p) => (ctx.interaction ? ctx.reply(p) : ctx.channel.send({ embeds: [p] }));
      if (a.action === "list") return send(embed("🚫 Blocked words", c.words.map((w) => `||${w}||`).join(", ") || "None."));
      if (!a.word) throw new UserError("Give a word to add or remove.");
      toggle(c.words, a.word.toLowerCase().trim(), a.action === "add");
      save();
      return send(success("Blocked words updated", `${c.words.length} word(s) blocked.`));
    },
  },
  {
    ...manage, name: "automod-exempt", description: "Exempt a role or channel from AutoMod",
    options: [{ ...action, choices: ["add", "remove"] }, { name: "role", type: "role" }, { name: "channel", type: "channel" }],
    run: async (ctx, a) => {
      if (!a.role && !a.channel) throw new UserError("Mention a role or a channel.");
      const c = config(ctx.guild.id);
      if (a.role) toggle(c.exemptRoles, a.role.id, a.action === "add");
      if (a.channel) toggle(c.exemptChannels, a.channel.id, a.action === "add");
      save();
      await ctx.reply(success("Exemptions updated", `${a.role || a.channel} ${a.action === "add" ? "is now exempt" : "is no longer exempt"}.`));
    },
  },
  {
    ...manage, name: "automod-punish", description: "Set when AutoMod times people out",
    options: [
      { name: "strikes", type: "integer", required: true, description: "Strikes before timeout, 0 to disable" },
      { name: "minutes", type: "integer", description: "Timeout length" },
    ],
    run: async (ctx, a) => {
      const minutes = a.minutes ?? 10;
      if (a.strikes < 0 || a.strikes > 20 || minutes < 1 || minutes > 40320) throw new UserError("Use 0–20 strikes and 1–40320 minutes.");
      Object.assign(config(ctx.guild.id), { timeoutAfter: a.strikes, timeoutMinutes: minutes });
      save();
      await ctx.reply(success("Punishment updated", a.strikes ? `${minutes} minute timeout after ${a.strikes} strikes.` : "Messages are deleted only."));
    },
  },
];

const components = {
  automod: async (i, act, rule) => {
    if (!i.memberPermissions.has(P.ManageGuild)) throw new UserError("You lack the **Manage Server** permission.", "Missing permission");
    const c = config(i.guildId);
    if (act === "master") c.enabled = !c.enabled;
    if (act === "rule" && rule in RULES) c.rules[rule] = !c.rules[rule];
    save();
    await i.update(panel(i.guildId));
  },
};

module.exports = {
  category: { key: "automod", label: "AutoMod", emoji: "🤖", blurb: "Automatic protection" },
  commands, components, onMessage: (m) => moderate(m), onEdit: (m) => moderate(m, true),
};
