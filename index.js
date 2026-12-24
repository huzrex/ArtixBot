require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Client, GatewayIntentBits, REST, Routes, ActivityType, MessageFlags } = require("discord.js");
const router = require("./utils/router");
const { db, save, file } = require("./utils/store");
const { card, failure, setBrand } = require("./utils/ui");

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error("DISCORD_TOKEN missing");
  process.exit(1);
}

const client = new Client({
  allowedMentions: { parse: ["users"], repliedUser: true },
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates,
  ],
});

const modules = fs.readdirSync(path.join(__dirname, "commands"))
  .filter((f) => f.endsWith(".js"))
  .map((f) => require(`./commands/${f}`));
modules.forEach(router.register);
client.modules = modules;

const each = async (hook, ...args) => {
  for (const mod of modules) {
    if (mod[hook] && (await mod[hook](...args).catch(console.error)) === true) return true;
  }
  return false;
};

client.on("messageCreate", async (message) => {
  if (!message.guild || message.author.bot || !message.member) return;
  // A module returning true (automod, ticket code) has consumed the message.
  if (await each("onMessage", message)) return;
  await router.runPrefix(message, client);
});

client.on("messageUpdate", async (_, message) => {
  if (!message.guild || message.partial || message.author.bot || !message.member) return;
  await each("onEdit", message);
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.inGuild()) return;
  if (interaction.isChatInputCommand()) return router.runSlash(interaction, client);
  // Buttons, menus and modals use customIds shaped "module:action:argument".
  const [key, action, arg] = interaction.customId.split(":");
  const handler = modules.find((m) => m.components?.[key])?.components[key];
  if (!handler) return;
  try {
    if (db.maintenance && !router.isMainOwner(interaction.user.id)) {
      return await interaction.reply(card({ embeds: [failure("Artix is under maintenance.", "Maintenance mode")], flags: MessageFlags.Ephemeral }));
    }
    await handler(interaction, action, arg);
  } catch (e) {
    const payload = card({ embeds: [router.errorEmbed(e)], flags: MessageFlags.Ephemeral });
    await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload)).catch(console.error);
  }
});

client.on("guildMemberAdd", (member) => each("onMemberAdd", member));
client.on("guildMemberUpdate", (before, after) => each("onMemberUpdate", before, after));

const statuses = [
  "Type /help for a wave of commands!", "Ensuring uptime stability ⚡",
  "Boosting performance to max levels 🚀", "Artix | Your ultimate Discord companion ✨",
];
let statusIndex = 0;
function rotateStatus() {
  const name = db.maintenance ? "🛠️ Under maintenance" : statuses[statusIndex++ % statuses.length];
  client.user.setPresence({ status: db.maintenance ? "idle" : "dnd", activities: [{ name, type: ActivityType.Playing }] });
}

client.once("clientReady", async () => {
  console.log(`Artix online: ${client.user.tag} (data: ${file})`);
  setBrand(client.user.displayAvatarURL({ extension: "png", size: 256 }));
  // Boost changes are only reported for members the bot has loaded.
  for (const guild of client.guilds.cache.values()) await guild.members.fetch().catch(console.error);
  db.stats.firstStart ??= Date.now();
  db.stats.restarts++;
  save();
  rotateStatus();
  setInterval(rotateStatus, 10_000);

  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    await each("onTick", client);
    busy = false;
  }, 5_000);

  if (!process.env.CLIENT_ID) return;
  const route = process.env.GUILD_ID
    ? Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID)
    : Routes.applicationCommands(process.env.CLIENT_ID);
  try {
    const body = router.slashJSON();
    await new REST().setToken(token).put(route, { body });
    console.log(`${body.length} slash commands registered.`);
  } catch (e) {
    console.error("Slash registration error", e);
  }
});

client.on("error", console.error);
process.on("unhandledRejection", console.error);
client.login(token).catch((e) => {
  console.error(e);
  process.exit(1);
});
