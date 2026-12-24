const { EmbedBuilder, PermissionsBitField } = require("discord.js");

const COLORS = { brand: 0x8b5cf6, success: 0x22c55e, error: 0xef4444, warn: 0xf59e0b, info: 0x3b82f6 };

function embed(title, description, color = COLORS.brand) {
  const e = new EmbedBuilder().setColor(color).setTitle(title).setFooter({ text: "Artix" }).setTimestamp();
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

module.exports = { COLORS, embed, success, failure, warning, UserError, permName, time, duration };
