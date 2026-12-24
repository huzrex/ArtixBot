const { db, save } = require("../utils/store");
const { embed, success, failure, UserError, time, duration, COLORS } = require("../utils/ui");

const PING_LOADING_SECONDS = 5;
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const started = () => Date.now() - process.uptime() * 1000;

const loading = (step) =>
  embed("📡 Measuring ping", `\`${"█".repeat(step * 2)}${"░".repeat(10 - step * 2)}\` ${step * 20}%\nPlease wait…`, COLORS.warn);

function statusEmbed(client) {
  return embed("📈 Artix uptime", db.maintenance ? "🛠️ **Under maintenance**" : "🟢 **All systems operational**", db.maintenance ? COLORS.warn : COLORS.success)
    .addFields(
      { name: "Uptime", value: duration(process.uptime() * 1000), inline: true },
      { name: "Online since", value: time(started(), "f"), inline: true },
      { name: "Latency", value: `${Math.max(0, Math.round(client.ws.ping))}ms`, inline: true },
      { name: "Memory", value: `${Math.round(process.memoryUsage().rss / 1048576)} MB`, inline: true },
      { name: "Servers", value: `${client.guilds.cache.size}`, inline: true },
      { name: "Starts recorded", value: `${db.stats.restarts}`, inline: true },
      { name: "Updated", value: time(Date.now()) },
    );
}

const image = (title, url) => (url ? embed(title).setImage(url) : failure("There is no image to show."));
const text = { name: "text", type: "string", required: true };
const userOption = { name: "user", type: "user" };

const commands = [
  {
    name: "ping", description: "Check latency",
    run: async (ctx) => {
      const sent = await ctx.reply(loading(0));
      const before = Date.now();
      await sent.edit({ embeds: [loading(0)] });
      const api = Date.now() - before;
      for (let step = 1; step <= 5; step++) {
        await sleep((PING_LOADING_SECONDS * 1000) / 5);
        if (step < 5) await sent.edit({ embeds: [loading(step)] });
      }
      await sent.edit({
        embeds: [embed("🏓 Pong", null, COLORS.success).addFields(
          { name: "Gateway", value: `${Math.max(0, Math.round(ctx.client.ws.ping))}ms`, inline: true },
          { name: "API", value: `${api}ms`, inline: true },
          { name: "Uptime", value: duration(process.uptime() * 1000), inline: true },
        )],
      });
    },
  },
  { name: "uptime", description: "Uptime and system status", run: (ctx) => ctx.reply(statusEmbed(ctx.client)) },
  {
    name: "uptime-panel", description: "Post a live status panel that updates every minute", perm: "ManageGuild",
    options: [{ name: "channel", type: "channel", description: "Leave empty to turn off" }],
    run: async (ctx, a) => {
      if (!a.channel) {
        delete db.uptimePanels[ctx.guild.id];
        save();
        return ctx.reply(success("Status panel turned off"));
      }
      const message = await a.channel.send({ embeds: [statusEmbed(ctx.client)] }).catch(() => {
        throw new UserError("I cannot send messages in that channel.");
      });
      db.uptimePanels[ctx.guild.id] = { channelId: a.channel.id, messageId: message.id };
      save();
      return ctx.reply(success("Status panel posted", `Live in ${a.channel}`));
    },
  },
  {
    name: "serverinfo", description: "Server details",
    run: (ctx) => {
      const g = ctx.guild;
      const e = embed(g.name).addFields(
        { name: "Owner", value: `<@${g.ownerId}>`, inline: true },
        { name: "Members", value: `${g.memberCount}`, inline: true },
        { name: "Channels", value: `${g.channels.cache.size}`, inline: true },
        { name: "Roles", value: `${g.roles.cache.size}`, inline: true },
        { name: "Created", value: time(g.createdTimestamp, "D"), inline: true },
      );
      if (g.iconURL()) e.setThumbnail(g.iconURL());
      return ctx.reply(e);
    },
  },
  {
    name: "botinfo", description: "About Artix",
    run: (ctx) => ctx.reply(embed("🤖 About Artix", "A professional all-in-one Discord bot.").setThumbnail(ctx.client.user.displayAvatarURL()).addFields(
      { name: "Servers", value: `${ctx.client.guilds.cache.size}`, inline: true },
      { name: "Members", value: `${ctx.client.guilds.cache.reduce((n, g) => n + g.memberCount, 0)}`, inline: true },
      { name: "Library", value: "discord.js v14", inline: true },
    )),
  },
  {
    name: "userinfo", description: "User details", options: [userOption],
    run: async (ctx, a) => {
      const user = a.user || ctx.user;
      const member = await ctx.guild.members.fetch(user.id).catch(() => null);
      await ctx.reply(embed(`👤 ${user.tag}`).setThumbnail(user.displayAvatarURL()).addFields(
        { name: "ID", value: user.id },
        { name: "Account created", value: time(user.createdTimestamp), inline: true },
        { name: "Joined server", value: member?.joinedTimestamp ? time(member.joinedTimestamp) : "Not a member", inline: true },
        { name: "Top role", value: member ? `${member.roles.highest}` : "None", inline: true },
      ));
    },
  },
  {
    name: "avatar", description: "Show an avatar", options: [userOption],
    run: (ctx, a) => ctx.reply(image(`🖼️ ${(a.user || ctx.user).username}'s avatar`, (a.user || ctx.user).displayAvatarURL({ size: 1024 }))),
  },
  { name: "servericon", description: "Show the server icon", run: (ctx) => ctx.reply(image("🖼️ Server icon", ctx.guild.iconURL({ size: 1024 }))) },
  {
    name: "roleinfo", description: "Role details", options: [{ name: "role", type: "role", required: true }],
    run: (ctx, { role }) => ctx.reply(embed(`🏷️ ${role.name}`).addFields(
      { name: "ID", value: role.id }, { name: "Members", value: `${role.members.size}`, inline: true },
      { name: "Color", value: role.hexColor, inline: true }, { name: "Created", value: time(role.createdTimestamp), inline: true },
    )),
  },
  {
    name: "channelinfo", description: "Channel details",
    run: (ctx) => ctx.reply(embed(`#️⃣ ${ctx.channel.name}`).addFields(
      { name: "ID", value: ctx.channel.id }, { name: "Created", value: time(ctx.channel.createdTimestamp), inline: true },
    )),
  },
  { name: "membercount", description: "Member count", run: (ctx) => ctx.reply(embed("👥 Members", `**${ctx.guild.memberCount}** members`)) },
  {
    name: "poll", description: "Create a yes/no poll", options: [{ ...text, name: "question" }],
    run: async (ctx, a) => {
      const message = await ctx.reply(embed("📊 Poll", a.question).addFields({ name: "Asked by", value: `${ctx.user}` }));
      await message.react("👍");
      await message.react("👎");
    },
  },
  { name: "say", description: "Make Artix say something", perm: "ManageMessages", options: [text], run: (ctx, a) => ctx.reply(embed("💬 Message", a.text)) },
  { name: "announce", description: "Send an announcement", perm: "ManageMessages", options: [text], run: (ctx, a) => ctx.reply(embed("📢 Announcement", a.text, COLORS.info)) },
  {
    name: "invite", description: "Invite Artix",
    run: (ctx) => ctx.reply(embed("🔗 Invite Artix", `[Add Artix to your server](https://discord.com/oauth2/authorize?client_id=${ctx.client.user.id}&scope=bot+applications.commands&permissions=8)`)),
  },
];

let lastUpdate = 0;
async function onTick(client) {
  if (Date.now() - lastUpdate < 60_000) return;
  lastUpdate = Date.now();
  for (const panel of Object.values(db.uptimePanels)) {
    const channel = client.channels.cache.get(panel.channelId);
    await channel?.messages.edit(panel.messageId, { embeds: [statusEmbed(client)] }).catch(() => {});
  }
}

module.exports = { category: { key: "utility", label: "Utility", emoji: "🧰", blurb: "Ping, uptime, info and polls" }, commands, onTick };
