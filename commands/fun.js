const { embed, UserError } = require("../utils/ui");

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const text = (name) => ({ name, type: "string", required: true });

const commands = [
  { name: "coinflip", description: "Flip a coin", run: (ctx) => ctx.reply(embed("🪙 Coin flip", `**${pick(["Heads", "Tails"])}**`)) },
  { name: "dice", description: "Roll a die", run: (ctx) => ctx.reply(embed("🎲 Dice roll", `You rolled **${pick([1, 2, 3, 4, 5, 6])}**`)) },
  {
    name: "8ball", description: "Ask the magic 8-ball", options: [text("question")],
    run: (ctx, a) => ctx.reply(embed("🎱 Magic 8-ball", `**Q:** ${a.question}\n**A:** ${pick(["Absolutely!", "Maybe.", "Ask again later.", "Not likely.", "Definitely not."])}`)),
  },
  {
    name: "choose", description: "Choose between options", options: [text("options")],
    run: (ctx, a) => {
      const list = a.options.split("|").map((x) => x.trim()).filter(Boolean);
      if (list.length < 2) throw new UserError("Give at least two options separated by `|`.");
      return ctx.reply(embed("🤔 I choose", `**${pick(list)}**`));
    },
  },
  { name: "rate", description: "Rate something", options: [text("thing")], run: (ctx, a) => ctx.reply(embed("⭐ Rating", `${a.thing} gets **${Math.floor(Math.random() * 101)}/100**`)) },
];

module.exports = { category: { key: "fun", label: "Fun", emoji: "🎮", blurb: "Games and random picks" }, commands };
