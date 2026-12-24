const ms = require("ms");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require("discord.js");
const { db, save } = require("../utils/store");
const { embed, success, warning, failure, UserError, time, COLORS } = require("../utils/ui");

const id = { name: "id", type: "string", required: true, description: "Giveaway message ID" };

function view(g) {
  const ended = g.status !== "running";
  const winners = g.winnerIds?.map((w) => `<@${w}>`).join(", ") || "No valid entries";
  const state = g.status === "cancelled" ? "Cancelled" : ended ? `Winner(s): ${winners}` : `Ends ${time(g.endsAt)} (${time(g.endsAt, "f")})`;
  const e = embed(ended ? "🎉 Giveaway ended" : "🎉 Giveaway", `## ${g.prize}\n${state}`, ended ? COLORS.warn : COLORS.brand).addFields(
    { name: "Host", value: `<@${g.hostId}>`, inline: true },
    { name: "Winners", value: `${g.winners}`, inline: true },
    { name: "Entries", value: `${g.entries.length}`, inline: true },
  );
  const join = new ButtonBuilder().setCustomId("giveaway:join").setLabel(ended ? "Closed" : "Enter / Leave").setEmoji("🎉")
    .setStyle(ButtonStyle.Primary).setDisabled(ended);
  return { embeds: [e], components: [new ActionRowBuilder().addComponents(join)] };
}

function draw(entries, count) {
  const pool = [...entries];
  return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
}

function find(guildId, messageId, status) {
  const g = db.giveaways[messageId];
  if (!g || g.guildId !== guildId) throw new UserError("No giveaway with that message ID. See `glist`.");
  if (status && g.status !== status) throw new UserError(status === "running" ? "That giveaway is not running." : "That giveaway has not ended yet.");
  return g;
}

async function fetchMessage(client, g, messageId) {
  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  return { channel, message: await channel?.messages.fetch(messageId).catch(() => null) };
}

async function finish(client, messageId) {
  const g = db.giveaways[messageId];
  if (g.status !== "running") return;
  g.status = "ended";
  g.winnerIds = draw(g.entries, g.winners);
  save();
  const { channel, message } = await fetchMessage(client, g, messageId);
  await message?.edit(view(g)).catch(console.error);
  const mentions = g.winnerIds.map((w) => `<@${w}>`).join(" ");
  await channel?.send({
    content: mentions || undefined,
    embeds: [mentions ? success("Giveaway winner", `Congratulations ${mentions}, you won **${g.prize}**!`) : warning("Giveaway ended", `Nobody entered for **${g.prize}**.`)],
  }).catch(console.error);
}

const manage = { perm: "ManageGuild", private: true };

const commands = [
  {
    ...manage, name: "giveaway", description: "Start a giveaway",
    options: [
      { name: "duration", type: "string", required: true, description: "10m, 2h, 1d" },
      { name: "winners", type: "integer", suffix: "w", description: "Number of winners (default 1)" },
      { name: "prize", type: "string", required: true, description: "Prize" },
    ],
    run: async (ctx, a) => {
      const length = ms(a.duration);
      const winners = a.winners ?? 1;
      if (!length || length < 10_000 || length > ms("30d")) throw new UserError("Duration must be 10s to 30d, such as `1h`.");
      if (winners < 1 || winners > 20) throw new UserError("Choose 1 to 20 winners.");
      if (a.prize.length > 200) throw new UserError("Keep the prize under 200 characters.");
      const g = { guildId: ctx.guild.id, channelId: ctx.channel.id, hostId: ctx.user.id, prize: a.prize, winners, endsAt: Date.now() + length, entries: [], status: "running" };
      const message = await ctx.channel.send(view(g));
      db.giveaways[message.id] = g;
      save();
      await ctx.reply(success("Giveaway started", `ID: \`${message.id}\``));
    },
  },
  {
    ...manage, name: "gend", description: "End a giveaway now", options: [id],
    run: async (ctx, a) => {
      find(ctx.guild.id, a.id, "running");
      await finish(ctx.client, a.id);
      await ctx.reply(success("Giveaway ended"));
    },
  },
  {
    ...manage, private: false, name: "greroll", description: "Pick new winners", options: [id, { name: "count", type: "integer", description: "How many" }],
    run: async (ctx, a) => {
      const g = find(ctx.guild.id, a.id, "ended");
      const pool = g.entries.filter((e) => !g.winnerIds.includes(e));
      if (!pool.length) throw new UserError("There are no other entries to choose from.");
      const winners = draw(pool, Math.max(1, Math.min(a.count ?? 1, 20)));
      g.winnerIds.push(...winners);
      save();
      await ctx.reply(success("Giveaway rerolled", `New winner(s): ${winners.map((w) => `<@${w}>`).join(" ")}\nPrize: **${g.prize}**`));
    },
  },
  {
    ...manage, name: "gcancel", description: "Cancel a giveaway", options: [id],
    run: async (ctx, a) => {
      const g = find(ctx.guild.id, a.id, "running");
      g.status = "cancelled";
      save();
      const { message } = await fetchMessage(ctx.client, g, a.id);
      await message?.edit(view(g));
      await ctx.reply(success("Giveaway cancelled", `**${g.prize}**`));
    },
  },
  {
    name: "glist", description: "List running and recent giveaways",
    run: async (ctx) => {
      const lines = Object.entries(db.giveaways).filter(([, g]) => g.guildId === ctx.guild.id).slice(-10)
        .map(([key, g]) => `**${g.prize.slice(0, 60)}** — ${g.status === "running" ? `ends ${time(g.endsAt)}` : g.status}\n\`${key}\` • ${g.entries.length} entries`);
      await ctx.reply(embed("🎉 Giveaways", lines.join("\n\n") || "No giveaways yet."));
    },
  },
];

const components = {
  giveaway: async (i) => {
    const g = db.giveaways[i.message.id];
    if (!g || g.status !== "running" || g.endsAt <= Date.now()) {
      return i.reply({ embeds: [failure("This giveaway is closed.")], flags: MessageFlags.Ephemeral });
    }
    const joined = g.entries.includes(i.user.id);
    g.entries = joined ? g.entries.filter((e) => e !== i.user.id) : [...g.entries, i.user.id];
    save();
    await i.update(view(g));
    await i.followUp({ embeds: [success(joined ? "You left the giveaway" : "You are entered", g.prize)], flags: MessageFlags.Ephemeral });
  },
};

async function onTick(client) {
  for (const [key, g] of Object.entries(db.giveaways)) {
    if (g.status === "running" && g.endsAt <= Date.now()) await finish(client, key);
  }
}

module.exports = { category: { key: "giveaways", label: "Giveaways", emoji: "🎉", blurb: "Start, end, reroll and cancel" }, commands, components, onTick };
