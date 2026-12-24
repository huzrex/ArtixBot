// Every command is defined once and works as both a prefix and a slash command.
const { SlashCommandBuilder, ChannelType, MessageFlags } = require("discord.js");
const { db, settings } = require("./store");
const { card, failure, UserError, permName } = require("./ui");

const DEFAULT_PREFIX = process.env.PREFIX || "-";
const MAX_PREFIXES = 2;
const isMainOwner = (id) => id === process.env.BOT_OWNER_ID;
// The main owner and extra owners can type commands without a prefix.
const isTrusted = (id) => isMainOwner(id) || db.extraOwners.includes(id);
const prefixes = (guildId) => db.settings[guildId]?.prefixes || [DEFAULT_PREFIX];

const commands = new Map();

function register(mod) {
  for (const c of mod.commands || []) {
    if (commands.has(c.name)) throw new Error(`Duplicate command ${c.name}`);
    commands.set(c.name, { options: [], category: mod.category, ...c });
  }
}

const ADDERS = {
  string: "addStringOption", integer: "addIntegerOption", member: "addUserOption", user: "addUserOption",
  role: "addRoleOption", channel: "addChannelOption",
};

function slashJSON() {
  return [...commands.values()].map((c) => {
    const b = new SlashCommandBuilder().setName(c.name).setDescription(c.description);
    // Discord wants required options first.
    for (const o of [...c.options].sort((a, z) => !!z.required - !!a.required)) {
      b[ADDERS[o.type]]((x) => {
        x.setName(o.name).setDescription(o.description || o.name).setRequired(!!o.required);
        if (o.choices) x.addChoices(...o.choices.map((v) => ({ name: v, value: v })));
        if (o.type === "channel") x.addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
        return x;
      });
    }
    return b.toJSON();
  });
}

const usage = (c, prefix = DEFAULT_PREFIX) =>
  `\`${prefix}${c.name}${c.options.map((o) => (o.required ? ` <${o.name}>` : ` [${o.name}]`)).join("")}\``;

const idFrom = (token) => token?.match(/^(?:<(?:@!?|@&|#))?(\d{15,21})>?$/)?.[1];

async function resolveToken(type, token, guild, client) {
  const id = idFrom(token);
  if (type === "integer") return /^-?\d+$/.test(token) ? Number(token) : null;
  if (type === "string") return token;
  if (!id) return null;
  if (type === "member") return guild.members.fetch(id).catch(() => null);
  if (type === "user") return client.users.fetch(id).catch(() => null);
  if (type === "role") return guild.roles.cache.get(id) || null;
  if (type === "channel") return guild.channels.cache.get(id) || null;
  return null;
}

async function parsePrefix(command, tokens, message, prefix) {
  const args = {};
  let i = 0;
  for (let n = 0; n < command.options.length; n++) {
    const o = command.options[n];
    const last = n === command.options.length - 1;
    const token = tokens[i];
    if (token === undefined) {
      if (o.required) throw new UserError(`Missing **${o.name}**.\nUsage: ${usage(command, prefix)}`, "Wrong usage");
      continue;
    }
    if (o.type === "string" && last) {
      args[o.name] = tokens.slice(i).join(" ");
      i = tokens.length;
      break;
    }
    // A suffix (like "2w" for winners) keeps numbers in free text from being read as this option.
    const raw = o.suffix ? (token.endsWith(o.suffix) ? token.slice(0, -o.suffix.length) : "") : token;
    let value = await resolveToken(o.type, raw, message.guild, message.client);
    if (value !== null && o.choices && !o.choices.includes(String(value).toLowerCase())) value = null;
    if (value === null) {
      if (o.required) throw new UserError(`Invalid **${o.name}**: \`${token.slice(0, 50)}\`\nUsage: ${usage(command, prefix)}`, "Wrong usage");
      continue;
    }
    args[o.name] = o.choices ? value.toLowerCase() : value;
    i++;
  }
  return { args, leftover: tokens.length - i };
}

function parseSlash(command, interaction) {
  const args = {};
  for (const o of command.options) {
    const read = {
      string: "getString", integer: "getInteger", member: "getMember", user: "getUser",
      role: "getRole", channel: "getChannel",
    }[o.type];
    const value = interaction.options[read](o.name);
    if (o.type === "member" && !value && interaction.options.getUser(o.name)) {
      throw new UserError("That user is not a member of this server.");
    }
    if (value !== null && value !== undefined) args[o.name] = value;
  }
  return args;
}

// Throws the reason this person cannot run this command.
function check(command, { member, channel, user, guild }) {
  if (db.maintenance && !isMainOwner(user.id)) {
    throw new UserError("Artix is under maintenance. Please try again later.", "Maintenance mode");
  }
  if (command.mainOwner && !isMainOwner(user.id)) {
    throw new UserError("Only the main bot owner can use this command.", "Missing permission");
  }
  if (command.category?.key === "economy" && !settings(guild.id).economy) {
    throw new UserError("The economy is turned off in this server.", "Economy disabled");
  }
  for (const flag of [command.perm].flat().filter(Boolean)) {
    if (!channel.permissionsFor(member)?.has(flag)) {
      throw new UserError(`You lack the **${permName(flag)}** permission.`, "Missing permission");
    }
  }
  for (const flag of [command.botPerm].flat().filter(Boolean)) {
    if (!channel.permissionsFor(guild.members.me)?.has(flag)) {
      throw new UserError(`I lack the **${permName(flag)}** permission.`, "I am missing a permission");
    }
  }
}

function errorEmbed(e) {
  if (e instanceof UserError) return failure(e.message, e.title);
  console.error(e);
  if (e?.code === 50013) return failure("I lack the permission for that, or my role is too low.", "I am missing a permission");
  return failure("Something went wrong while running that command.");
}

async function runPrefix(message, client) {
  const content = message.content.trim();
  const used = [...prefixes(message.guild.id)].sort((a, z) => z.length - a.length).find((p) => content.startsWith(p));
  if (!used && !isTrusted(message.author.id)) return;
  const tokens = content.slice(used?.length || 0).trim().split(/\s+/);
  const command = commands.get(tokens.shift()?.toLowerCase());
  if (!command) return;
  const send = (p) => message.reply({ ...card(p), failIfNotExists: false });
  const prefix = used ?? "";
  try {
    const ctx = {
      client, message, guild: message.guild, channel: message.channel, member: message.member,
      user: message.author, reply: send, prefix: used || prefixes(message.guild.id)[0],
    };
    // Without a prefix, stay quiet unless the message really reads as a command.
    let parsed;
    try {
      parsed = await parsePrefix(command, tokens, message, prefix);
    } catch (e) {
      if (!used && tokens.length) return;
      check(command, ctx);
      throw e;
    }
    if (!used && parsed.leftover) return;
    check(command, ctx);
    await command.run(ctx, parsed.args);
  } catch (e) {
    await send(errorEmbed(e)).catch(console.error);
  }
}

async function runSlash(interaction, client) {
  const command = commands.get(interaction.commandName);
  if (!command) return;
  let replied = false;
  try {
    const ctx = {
      client, interaction, guild: interaction.guild, channel: interaction.channel, member: interaction.member,
      user: interaction.user, prefix: prefixes(interaction.guildId)[0],
      reply: async (p) => {
        if (replied) return interaction.followUp(card(p));
        replied = true;
        return interaction.editReply(card(p));
      },
    };
    check(command, ctx);
    const args = parseSlash(command, interaction);
    await interaction.deferReply(command.private ? { flags: MessageFlags.Ephemeral } : {});
    await command.run(ctx, args);
  } catch (e) {
    const error = errorEmbed(e);
    const payload = card(error);
    const sent = interaction.deferred || interaction.replied
      ? (replied ? interaction.followUp(payload) : interaction.editReply(payload))
      : interaction.reply(card({ embeds: [error], flags: MessageFlags.Ephemeral }));
    await sent.catch(console.error);
  }
}

module.exports = { DEFAULT_PREFIX, MAX_PREFIXES, prefixes, isTrusted, commands, register, slashJSON, usage, runPrefix, runSlash, check, errorEmbed, isMainOwner };
