const { db, save, settings } = require("../utils/store");
const { embed, success, UserError, time } = require("../utils/ui");

function account(guildId, userId) {
  return ((db.economy[guildId] ??= {})[userId] ??= { cash: 100, bank: 0, daily: 0, work: 0 });
}

const coins = (n) => `**${n.toLocaleString("en-US")}** coins`;
const amount = { name: "amount", type: "integer", required: true, description: "Coins" };

function positive(n, available) {
  if (n < 1) throw new UserError("Enter a positive amount.");
  if (n > available) throw new UserError("Insufficient funds.");
}

function cooldown(last, length) {
  if (Date.now() - last < length) throw new UserError(`Try again ${time(last + length)}.`, "On cooldown");
}

async function move(ctx, n, from, to, verb) {
  const p = account(ctx.guild.id, ctx.user.id);
  positive(n, p[from]);
  p[from] -= n;
  p[to] += n;
  save();
  await ctx.reply(success(`${verb} complete`, `${verb === "Deposit" ? "Deposited" : "Withdrew"} ${coins(n)}.`));
}

const commands = [
  {
    name: "balance", description: "View a wallet", options: [{ name: "user", type: "user" }],
    run: async (ctx, a) => {
      const user = a.user || ctx.user;
      const p = account(ctx.guild.id, user.id);
      await ctx.reply(embed(`💰 ${user.username}'s wallet`).addFields(
        { name: "Cash", value: coins(p.cash), inline: true },
        { name: "Bank", value: coins(p.bank), inline: true },
        { name: "Net worth", value: coins(p.cash + p.bank), inline: true },
      ));
    },
  },
  {
    name: "daily", description: "Claim your daily coins",
    run: async (ctx) => {
      const p = account(ctx.guild.id, ctx.user.id);
      cooldown(p.daily, 86_400_000);
      p.daily = Date.now();
      p.cash += 250;
      save();
      await ctx.reply(success("Daily reward", `You received ${coins(250)}.`));
    },
  },
  {
    name: "work", description: "Work for coins",
    run: async (ctx) => {
      const p = account(ctx.guild.id, ctx.user.id);
      cooldown(p.work, 60_000);
      const earned = 50 + Math.floor(Math.random() * 151);
      p.work = Date.now();
      p.cash += earned;
      save();
      await ctx.reply(success("Shift complete", `You earned ${coins(earned)}.`));
    },
  },
  { name: "deposit", description: "Deposit coins", options: [amount], run: (ctx, a) => move(ctx, a.amount, "cash", "bank", "Deposit") },
  { name: "withdraw", description: "Withdraw coins", options: [amount], run: (ctx, a) => move(ctx, a.amount, "bank", "cash", "Withdrawal") },
  {
    name: "pay", description: "Send coins to someone", options: [{ name: "member", type: "member", required: true }, amount],
    run: async (ctx, a) => {
      if (a.member.id === ctx.user.id || a.member.user.bot) throw new UserError("Choose another person.");
      const from = account(ctx.guild.id, ctx.user.id);
      positive(a.amount, from.cash);
      from.cash -= a.amount;
      account(ctx.guild.id, a.member.id).cash += a.amount;
      save();
      await ctx.reply(success("Payment sent", `${a.member} received ${coins(a.amount)}.`));
    },
  },
  {
    name: "leaderboard", description: "Richest members",
    run: async (ctx) => {
      const top = Object.entries(db.economy[ctx.guild.id] || {}).sort(([, a], [, b]) => b.cash + b.bank - (a.cash + a.bank)).slice(0, 10);
      await ctx.reply(embed("🏆 Leaderboard", top.map(([id, p], i) => `**${i + 1}.** <@${id}> — ${coins(p.cash + p.bank)}`).join("\n") || "Nobody has coins yet."));
    },
  },
];

// Lives in the settings category so it still works while the economy is off.
const toggle = {
  name: "economy", description: "Turn the economy on or off", perm: "ManageGuild",
  category: { key: "settings" },
  options: [{ name: "state", type: "string", required: true, choices: ["on", "off"], description: "on or off" }],
  run: async (ctx, a) => {
    settings(ctx.guild.id).economy = a.state === "on";
    save();
    await ctx.reply(success(`Economy turned ${a.state}`, a.state === "on" ? "Economy commands work again." : "Economy commands are disabled. Balances are kept."));
  },
};

module.exports = { category: { key: "economy", label: "Economy", emoji: "💰", blurb: "Coins, wallet and leaderboard" }, commands: [...commands, toggle] };
