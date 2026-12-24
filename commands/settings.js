const { db, save } = require("../utils/store");
const { embed, success, warning, UserError } = require("../utils/ui");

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
  await channel.send({ content: `${member}`, embeds: [embed("👋 Welcome!", message).setThumbnail(member.user.displayAvatarURL())] });
}

module.exports = { category: { key: "settings", label: "Settings", emoji: "⚙️", blurb: "Welcome, economy switch and owners" }, commands, onMemberAdd };
