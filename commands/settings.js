const { db, save } = require("../utils/store");
const { card, embed, success, warning, UserError, permName } = require("../utils/ui");
const router = require("../utils/router");
const { settings } = require("../utils/store");
const { guardRole } = require("./moderation");

const DEFAULT_WELCOME = "Welcome {user} to {server}! 🎉";
const owner = { mainOwner: true };
const userOption = { name: "user", type: "user", required: true };

const commands = [
  {
    ...owner, name: "maintenance", description: "Block all commands for everyone but the main owner",
    options: [{ name: "state", type: "string", required: true, choices: ["on", "off"], description: "on or off" }],
    run: async (ctx, a) => {
      db.maintenance = a.state === "on";
      save();
      await ctx.reply(db.maintenance
        ? warning("Maintenance mode on", "Only you can use commands until you turn it off.")
        : success("Maintenance mode off", "Everyone can use commands again."));
    },
  },
  {
    name: "welcome-set", description: "Set the welcome channel and message", perm: "ManageGuild",
    options: [{ name: "channel", type: "channel", required: true }, { name: "message", type: "string", description: "Use {user} and {server}" }],
    run: async (ctx, a) => {
      const w = (db.welcome[ctx.guild.id] = { channel: a.channel.id, message: (a.message || DEFAULT_WELCOME).slice(0, 1000) });
      save();
      await ctx.reply(success("Welcome configured", `**Channel:** ${a.channel}\n**Message:** ${w.message}`));
    },
  },
  {
    name: "welcome-off", description: "Turn welcome messages off", perm: "ManageGuild",
    run: async (ctx) => {
      delete db.welcome[ctx.guild.id];
      save();
      await ctx.reply(success("Welcome disabled"));
    },
  },
  {
    name: "prefix", description: "Add, remove or list this server's prefixes",
    options: [
      { name: "action", type: "string", choices: ["add", "remove", "list"], description: "add, remove or list" },
      { name: "prefix", type: "string", description: "The prefix" },
    ],
    run: async (ctx, a) => {
      const current = router.prefixes(ctx.guild.id);
      const list = current.map((p) => `\`${p}\``).join("  ");
      if (!a.action || a.action === "list") return ctx.reply(embed("🔤 Server prefixes", `${list}\nUp to ${router.MAX_PREFIXES} per server.`));
      if (!router.isTrusted(ctx.user.id) && !ctx.member.permissions.has("ManageGuild")) {
        throw new UserError(`You lack the **${permName("ManageGuild")}** permission.`, "Missing permission");
      }
      const value = a.prefix?.trim();
      if (!value) throw new UserError(`Give the prefix, for example \`${ctx.prefix}prefix ${a.action} !\``, "Wrong usage");
      if (a.action === "add") {
        if (value.length > 5 || /[\s`/<@#]/.test(value) || /^\d+$/.test(value)) {
          throw new UserError("A prefix is 1 to 5 characters, without spaces, `/`, `@`, `#` or backticks, and not only numbers.");
        }
        if (current.includes(value)) throw new UserError("That prefix is already added.");
        if (current.length >= router.MAX_PREFIXES) {
          throw new UserError(`You can only have **${router.MAX_PREFIXES}** prefixes (${list}). Remove one first.`, "Prefix limit reached");
        }
        settings(ctx.guild.id).prefixes = [...current, value];
      } else {
        if (!current.includes(value)) throw new UserError("That prefix is not in use.");
        if (current.length === 1) throw new UserError("Add another prefix before removing the last one.");
        settings(ctx.guild.id).prefixes = current.filter((p) => p !== value);
      }
      save();
      const now = router.prefixes(ctx.guild.id).map((p) => `\`${p}\``).join("  ");
      return ctx.reply(success(a.action === "add" ? "Prefix added" : "Prefix removed", `Prefixes for this server: ${now}`));
    },
  },
  {
    name: "booster-add", description: "Give boosters a reward role and thank them", perm: "ManageGuild", botPerm: "ManageRoles",
    options: [
      { name: "role", type: "role", required: true, description: "Role boosters receive" },
      { name: "channel", type: "channel", description: "Where to post the thank-you" },
    ],
    run: async (ctx, a) => {
      guardRole(ctx, a.role);
      settings(ctx.guild.id).booster = { role: a.role.id, channel: (a.channel || ctx.channel).id };
      save();
      const members = await ctx.guild.members.fetch();
      const boosters = [...members.filter((m) => m.premiumSince).values()];
      for (const m of boosters) await m.roles.add(a.role, "Booster reward").catch(console.error);
      await ctx.reply(success("Booster reward added", `**Role:** ${a.role}\n**Thank-you channel:** ${a.channel || ctx.channel}\n**Current boosters:** ${boosters.length}`));
    },
  },
  {
    name: "booster-remove", description: "Turn the booster reward off", perm: "ManageGuild",
    run: async (ctx) => {
      if (!settings(ctx.guild.id).booster) throw new UserError("No booster reward is set up.");
      delete settings(ctx.guild.id).booster;
      save();
      await ctx.reply(success("Booster reward removed", "New boosts no longer give a role. Roles already given stay."));
    },
  },
  {
    ...owner, name: "extraowner-add", description: "Add an extra owner", options: [userOption],
    run: async (ctx, a) => {
      if (!db.extraOwners.includes(a.user.id)) db.extraOwners.push(a.user.id);
      save();
      await ctx.reply(success("Extra owner added", `${a.user}`));
    },
  },
  {
    ...owner, name: "extraowner-remove", description: "Remove an extra owner", options: [userOption],
    run: async (ctx, a) => {
      if (!db.extraOwners.includes(a.user.id)) throw new UserError("That user is not an extra owner.");
      db.extraOwners = db.extraOwners.filter((x) => x !== a.user.id);
      save();
      await ctx.reply(success("Extra owner removed", `${a.user}`));
    },
  },
  {
    name: "extraowner-list", description: "List extra owners",
    run: (ctx) => ctx.reply(embed("👑 Extra owners", db.extraOwners.map((x) => `<@${x}> • \`${x}\``).join("\n") || "No extra owners set.")),
  },
];

async function onMemberAdd(member) {
  const w = db.welcome[member.guild.id];
  const channel = w && member.guild.channels.cache.get(w.channel);
  if (!channel) return;
  const message = w.message.replaceAll("{user}", `${member}`).replaceAll("{server}", member.guild.name);
  await channel.send(card({ content: `${member}`, embeds: [embed("👋 Welcome!", message).setThumbnail(member.user.displayAvatarURL())] }));
}

async function onMemberUpdate(before, after) {
  const config = db.settings[after.guild.id]?.booster;
  if (!config || before.partial || !!before.premiumSince === !!after.premiumSince) return;
  if (!after.premiumSince) return void (await after.roles.remove(config.role, "Stopped boosting").catch(console.error));
  await after.roles.add(config.role, "Booster reward").catch(console.error);
  const channel = after.guild.channels.cache.get(config.channel);
  const thanks = embed("💎 New server boost", `Thank you ${after} for boosting **${after.guild.name}**!`).setThumbnail(after.user.displayAvatarURL());
  await channel?.send(card(thanks));
}

module.exports = { category: { key: "settings", label: "Settings", emoji: "⚙️", blurb: "Prefix, welcome, boosters and owners" }, commands, onMemberAdd, onMemberUpdate };
