const ms = require("ms");
const { PermissionFlagsBits: P } = require("discord.js");
const { db, save, settings } = require("../utils/store");
const { card, embed, success, warning, UserError, permName, time, duration } = require("../utils/ui");
const { modlog } = require("../utils/modlog");

const member = { name: "member", type: "member", required: true, description: "Target member" };
const reason = { name: "reason", type: "string", description: "Reason" };
const span = { name: "duration", type: "string", required: true, description: "For example 10m, 2h, 7d" };

// Nobody acts on themselves, the owner, or an equal or higher role; neither does the bot.
function guard(ctx, target) {
  if (target.id === ctx.user.id) throw new UserError("You cannot use this on yourself.");
  if (target.id === ctx.client.user.id) throw new UserError("You cannot use this on me.");
  if (target.id === ctx.guild.ownerId) throw new UserError("You cannot moderate the server owner.");
  if (ctx.user.id !== ctx.guild.ownerId && ctx.member.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    throw new UserError("That member's role is equal to or above yours.", "Role hierarchy");
  }
  if (ctx.guild.members.me.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    throw new UserError("My role must be above that member's highest role.", "Role hierarchy");
  }
}

function guardRole(ctx, role) {
  if (role.managed || role.id === ctx.guild.id) throw new UserError("That role cannot be assigned by hand.");
  if (ctx.user.id !== ctx.guild.ownerId && ctx.member.roles.highest.comparePositionTo(role) <= 0) {
    throw new UserError("That role is equal to or above yours.", "Role hierarchy");
  }
  if (ctx.guild.members.me.roles.highest.comparePositionTo(role) <= 0) {
    throw new UserError("My role must be above that role.", "Role hierarchy");
  }
}

function parseSpan(text, max) {
  const value = /^\d+$/.test(text) ? Number(text) * 60_000 : ms(text);
  if (!value || value < 5_000 || value > max) throw new UserError(`Use a duration from 5s to ${duration(max)}, such as \`10m\` or \`2h\`.`);
  return value;
}

// One embed for the channel and the same one for the mod log.
async function done(ctx, title, target, why, extra = []) {
  const e = success(title).addFields(
    { name: "Target", value: `${target}`, inline: true },
    { name: "Moderator", value: `${ctx.user}`, inline: true },
    ...extra,
    { name: "Reason", value: (why || "No reason given").slice(0, 1024) },
  );
  await ctx.reply(e);
  await modlog(ctx.guild, e);
}

const audit = (ctx, why) => `${ctx.user.tag}: ${why || "No reason given"}`.slice(0, 512);

async function notify(ctx, target, action, why) {
  await target.send(card(warning(`You were ${action} in ${ctx.guild.name}`, why || "No reason given"))).catch(() => {});
}

async function ban(ctx, user, why, deleteSeconds = 0) {
  const target = await ctx.guild.members.fetch(user.id).catch(() => null);
  if (target) {
    guard(ctx, target);
    await notify(ctx, target, "banned", why);
  }
  await ctx.guild.members.ban(user.id, { reason: audit(ctx, why), deleteMessageSeconds: deleteSeconds });
}

const userOption = { name: "user", type: "user", required: true, description: "User or user ID" };

async function setChannel(ctx, overwrite, title, text) {
  await ctx.channel.permissionOverwrites.edit(ctx.guild.roles.everyone, overwrite);
  await ctx.reply(success(title, text));
  await modlog(ctx.guild, success(title, `${ctx.channel} by ${ctx.user}`));
}

function voiceTarget(ctx, target) {
  guard(ctx, target);
  if (!target.voice.channel) throw new UserError("That member is not in a voice channel.");
}

const commands = [
  {
    name: "ban", description: "Ban a user", perm: "BanMembers", botPerm: "BanMembers", options: [userOption, reason],
    run: async (ctx, a) => { await ban(ctx, a.user, a.reason); await done(ctx, "Member banned", a.user.tag, a.reason); },
  },
  {
    name: "softban", description: "Ban and unban to delete recent messages", perm: "BanMembers", botPerm: "BanMembers", options: [member, reason],
    run: async (ctx, a) => {
      await ban(ctx, a.member.user, a.reason, 86400);
      await ctx.guild.members.unban(a.member.id, "Softban");
      await done(ctx, "Member softbanned", a.member.user.tag, a.reason);
    },
  },
  {
    name: "tempban", description: "Ban a user for a limited time", perm: "BanMembers", botPerm: "BanMembers", options: [userOption, span, reason],
    run: async (ctx, a) => {
      const length = parseSpan(a.duration, ms("365d"));
      await ban(ctx, a.user, a.reason);
      db.tempbans = db.tempbans.filter((t) => !(t.guildId === ctx.guild.id && t.userId === a.user.id));
      db.tempbans.push({ guildId: ctx.guild.id, userId: a.user.id, until: Date.now() + length });
      save();
      await done(ctx, "Member temporarily banned", a.user.tag, a.reason, [{ name: "Unban", value: time(Date.now() + length), inline: true }]);
    },
  },
  {
    name: "unban", description: "Unban a user by ID", perm: "BanMembers", botPerm: "BanMembers", options: [userOption, reason],
    run: async (ctx, a) => {
      await ctx.guild.members.unban(a.user.id, audit(ctx, a.reason)).catch((e) => {
        throw e.code === 10026 ? new UserError("That user is not banned.") : e;
      });
      db.tempbans = db.tempbans.filter((t) => !(t.guildId === ctx.guild.id && t.userId === a.user.id));
      save();
      await done(ctx, "User unbanned", a.user.tag, a.reason);
    },
  },
  {
    name: "banlist", description: "Show banned users", perm: "BanMembers", botPerm: "BanMembers",
    run: async (ctx) => {
      const bans = await ctx.guild.bans.fetch({ limit: 25 });
      await ctx.reply(embed("🔨 Ban list", bans.map((b) => `**${b.user.tag}** \`${b.user.id}\``).join("\n") || "No one is banned."));
    },
  },
  {
    name: "kick", description: "Kick a member", perm: "KickMembers", botPerm: "KickMembers", options: [member, reason],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      await notify(ctx, a.member, "kicked", a.reason);
      await a.member.kick(audit(ctx, a.reason));
      await done(ctx, "Member kicked", a.member.user.tag, a.reason);
    },
  },
  {
    name: "timeout", description: "Timeout a member", perm: "ModerateMembers", botPerm: "ModerateMembers", options: [member, span, reason],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      const length = parseSpan(a.duration, ms("28d"));
      await a.member.timeout(length, audit(ctx, a.reason));
      await done(ctx, "Member timed out", a.member, a.reason, [{ name: "Ends", value: time(Date.now() + length), inline: true }]);
    },
  },
  {
    name: "untimeout", description: "Remove a timeout", perm: "ModerateMembers", botPerm: "ModerateMembers", options: [member, reason],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      await a.member.timeout(null, audit(ctx, a.reason));
      await done(ctx, "Timeout removed", a.member, a.reason);
    },
  },
  {
    name: "warn", description: "Warn a member", perm: "ModerateMembers", options: [member, reason],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      const list = (db.warnings[`${ctx.guild.id}:${a.member.id}`] ??= []);
      list.push({ reason: a.reason || "No reason given", by: ctx.user.id, at: Date.now() });
      save();
      await notify(ctx, a.member, "warned", a.reason);
      await done(ctx, "Warning issued", a.member, a.reason, [{ name: "Total warnings", value: `${list.length}`, inline: true }]);
    },
  },
  {
    name: "warnings", description: "Show a member's warnings", perm: "ModerateMembers", options: [member],
    run: async (ctx, a) => {
      const list = db.warnings[`${ctx.guild.id}:${a.member.id}`] || [];
      const lines = list.map((w, i) => `**${i + 1}.** ${w.reason.slice(0, 100)} — <@${w.by}> ${time(w.at)}`).slice(-20);
      await ctx.reply(embed(`📋 Warnings for ${a.member.user.tag}`, lines.join("\n") || "No warnings."));
    },
  },
  {
    name: "unwarn", description: "Remove one warning", perm: "ModerateMembers",
    options: [member, { name: "number", type: "integer", required: true, description: "Warning number" }],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      const list = db.warnings[`${ctx.guild.id}:${a.member.id}`] || [];
      if (!list[a.number - 1]) throw new UserError("No warning has that number.");
      list.splice(a.number - 1, 1);
      save();
      await done(ctx, "Warning removed", a.member, `Warning #${a.number}`);
    },
  },
  {
    name: "clearwarns", description: "Remove all warnings", perm: "ModerateMembers", options: [member],
    run: async (ctx, a) => {
      guard(ctx, a.member);
      delete db.warnings[`${ctx.guild.id}:${a.member.id}`];
      save();
      await done(ctx, "Warnings cleared", a.member);
    },
  },
  {
    name: "purge", description: "Bulk delete messages", perm: "ManageMessages", botPerm: "ManageMessages", private: true,
    options: [{ name: "amount", type: "integer", required: true, description: "1 to 100" }, { name: "member", type: "user", description: "Only this user's messages" }],
    run: async (ctx, a) => {
      if (a.amount < 1 || a.amount > 100) throw new UserError("Choose an amount from 1 to 100.");
      await ctx.message?.delete().catch(() => {});
      let messages = a.amount;
      if (a.member) {
        const recent = await ctx.channel.messages.fetch({ limit: 100 });
        messages = [...recent.filter((m) => m.author.id === a.member.id).values()].slice(0, a.amount);
      }
      const deleted = await ctx.channel.bulkDelete(messages, true);
      const e = success("Messages cleared", `Deleted **${deleted.size}** message(s).`);
      if (ctx.interaction) await ctx.reply(e);
      else {
        const note = await ctx.channel.send(card(e));
        setTimeout(() => note.delete().catch(() => {}), 5000);
      }
      await modlog(ctx.guild, success("Purge", `**${deleted.size}** message(s) in ${ctx.channel} by ${ctx.user}`));
    },
  },
  {
    name: "slowmode", description: "Set channel slowmode", perm: "ManageChannels", botPerm: "ManageChannels",
    options: [{ name: "seconds", type: "integer", required: true, description: "0 to 21600" }],
    run: async (ctx, a) => {
      if (a.seconds < 0 || a.seconds > 21600) throw new UserError("Choose 0 to 21600 seconds.");
      await ctx.channel.setRateLimitPerUser(a.seconds);
      await ctx.reply(success("Slowmode updated", a.seconds ? `${a.seconds} seconds` : "Slowmode is off."));
    },
  },
  {
    name: "lock", description: "Lock this channel", perm: "ManageChannels", botPerm: ["ManageChannels", "ManageRoles"],
    run: (ctx) => setChannel(ctx, { SendMessages: false }, "Channel locked", "Members can no longer send messages here."),
  },
  {
    name: "unlock", description: "Unlock this channel", perm: "ManageChannels", botPerm: ["ManageChannels", "ManageRoles"],
    run: (ctx) => setChannel(ctx, { SendMessages: null }, "Channel unlocked", "Members can talk here again."),
  },
  {
    name: "hide", description: "Hide this channel", perm: "ManageChannels", botPerm: ["ManageChannels", "ManageRoles"],
    run: (ctx) => setChannel(ctx, { ViewChannel: false }, "Channel hidden", "Members can no longer see this channel."),
  },
  {
    name: "unhide", description: "Unhide this channel", perm: "ManageChannels", botPerm: ["ManageChannels", "ManageRoles"],
    run: (ctx) => setChannel(ctx, { ViewChannel: null }, "Channel visible", "Channel visibility restored."),
  },
  {
    name: "nick", description: "Change or reset a nickname", perm: "ManageNicknames", botPerm: "ManageNicknames",
    options: [member, { name: "nickname", type: "string", description: "Leave empty to reset" }],
    run: async (ctx, a) => {
      if (a.member.id !== ctx.user.id) guard(ctx, a.member);
      if (a.nickname?.length > 32) throw new UserError("Nicknames are limited to 32 characters.");
      await a.member.setNickname(a.nickname || null, audit(ctx));
      await done(ctx, "Nickname updated", a.member, a.nickname ? `New nickname: ${a.nickname}` : "Nickname reset");
    },
  },
  {
    name: "role-add", description: "Give a member a role", perm: "ManageRoles", botPerm: "ManageRoles",
    options: [member, { name: "role", type: "role", required: true }],
    run: async (ctx, a) => {
      guardRole(ctx, a.role);
      await a.member.roles.add(a.role, audit(ctx));
      await done(ctx, "Role added", a.member, `Added ${a.role}`);
    },
  },
  {
    name: "role-remove", description: "Remove a role from a member", perm: "ManageRoles", botPerm: "ManageRoles",
    options: [member, { name: "role", type: "role", required: true }],
    run: async (ctx, a) => {
      guardRole(ctx, a.role);
      await a.member.roles.remove(a.role, audit(ctx));
      await done(ctx, "Role removed", a.member, `Removed ${a.role}`);
    },
  },
  {
    name: "voicekick", description: "Disconnect a member from voice", perm: "MoveMembers", botPerm: "MoveMembers", options: [member, reason],
    run: async (ctx, a) => {
      voiceTarget(ctx, a.member);
      await a.member.voice.disconnect(audit(ctx, a.reason));
      await done(ctx, "Disconnected from voice", a.member, a.reason);
    },
  },
  {
    name: "vmute", description: "Server mute in voice", perm: "MuteMembers", botPerm: "MuteMembers", options: [member, reason],
    run: async (ctx, a) => {
      voiceTarget(ctx, a.member);
      await a.member.voice.setMute(true, audit(ctx, a.reason));
      await done(ctx, "Voice muted", a.member, a.reason);
    },
  },
  {
    name: "vunmute", description: "Remove a voice mute", perm: "MuteMembers", botPerm: "MuteMembers", options: [member, reason],
    run: async (ctx, a) => {
      voiceTarget(ctx, a.member);
      await a.member.voice.setMute(false, audit(ctx, a.reason));
      await done(ctx, "Voice unmuted", a.member, a.reason);
    },
  },
  {
    name: "modlog", description: "Set the moderation log channel", perm: "ManageGuild",
    options: [{ name: "channel", type: "channel", description: "Leave empty to turn off" }],
    run: async (ctx, a) => {
      settings(ctx.guild.id).modlog = a.channel?.id || null;
      save();
      await ctx.reply(success("Mod log updated", a.channel ? `Logging to ${a.channel}` : "Mod log turned off."));
    },
  },
];

async function onTick(client) {
  const due = db.tempbans.filter((t) => t.until <= Date.now());
  if (!due.length) return;
  db.tempbans = db.tempbans.filter((t) => !due.includes(t));
  save();
  for (const t of due) await client.guilds.cache.get(t.guildId)?.members.unban(t.userId, "Tempban expired").catch(console.error);
}

module.exports = { category: { key: "moderation", label: "Moderation", emoji: "🛡️", blurb: "Bans, warnings, channels and voice" }, commands, onTick, guardRole };
