const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits: P, MessageFlags, AttachmentBuilder,
} = require("discord.js");
const { db, save } = require("../utils/store");
const { embed, success, warning, failure, UserError, time, COLORS } = require("../utils/ui");
const { modlog } = require("../utils/modlog");

// Discord only offers these four button colors.
const STYLES = { Blue: ButtonStyle.Primary, Grey: ButtonStyle.Secondary, Green: ButtonStyle.Success, Red: ButtonStyle.Danger };
const drafts = new Map(); // setup panels in progress, by message id
const opening = new Set();

const button = (id, label, style, extra = {}) => {
  const b = new ButtonBuilder().setCustomId(`ticket:${id}`).setLabel(label).setStyle(style);
  if (extra.emoji) b.setEmoji(extra.emoji);
  if (extra.disabled) b.setDisabled(true);
  return b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);

function builder(d) {
  const e = embed("🎫 Ticket panel setup", "Pick the options below, then press **Create**.").addFields(
    { name: "Panel channel", value: d.channelId ? `<#${d.channelId}>` : "❗ Not selected", inline: true },
    { name: "Ticket category", value: d.categoryId ? `<#${d.categoryId}>` : "❗ Not selected", inline: true },
    { name: "Staff role", value: d.roleId ? `<@&${d.roleId}>` : "Manage Channels only", inline: true },
    { name: "Panel title", value: d.title },
    { name: "Description", value: d.description.slice(0, 1024) },
    { name: "Button", value: `${d.label} (${d.color})` },
  );
  const channelMenu = new ChannelSelectMenuBuilder().setCustomId("ticket:channel").setPlaceholder("Channel to post the panel in").setChannelTypes(ChannelType.GuildText);
  const categoryMenu = new ChannelSelectMenuBuilder().setCustomId("ticket:category").setPlaceholder("Category for new tickets").setChannelTypes(ChannelType.GuildCategory);
  const roleMenu = new RoleSelectMenuBuilder().setCustomId("ticket:role").setPlaceholder("Staff role (optional)").setMinValues(0);
  const colorMenu = new StringSelectMenuBuilder().setCustomId("ticket:color").setPlaceholder("Button color")
    .addOptions(Object.keys(STYLES).map((c) => ({ label: c, value: c, default: c === d.color })));
  return {
    embeds: [e],
    components: [
      row(channelMenu), row(categoryMenu), row(roleMenu), row(colorMenu),
      row(button("text", "Edit text", ButtonStyle.Primary, { emoji: "✏️" }), button("create", "Create", ButtonStyle.Success, { emoji: "✅" }), button("cancel", "Cancel", ButtonStyle.Danger)),
    ],
  };
}

function textModal(d) {
  const input = (id, label, value, max, style = TextInputStyle.Short) =>
    row(new TextInputBuilder().setCustomId(id).setLabel(label).setValue(value).setMaxLength(max).setStyle(style).setRequired(true));
  return new ModalBuilder().setCustomId("ticket:modal").setTitle("Panel text").addComponents(
    input("title", "Title", d.title, 200),
    input("description", "Description", d.description, 1000, TextInputStyle.Paragraph),
    input("label", "Button name", d.label, 80),
  );
}

function newCode(guildId) {
  if (Object.keys(db.ticketPanels).filter((k) => k.startsWith(`${guildId}:`)).length >= 500) throw new UserError("Too many panels. Delete some first.");
  let code;
  do code = String(1000 + Math.floor(Math.random() * 9000));
  while (db.ticketPanels[`${guildId}:${code}`]);
  return code;
}

async function sendPanel(guild, panel) {
  const channel = guild.channels.cache.get(panel.channelId);
  if (!channel) throw new UserError("The panel channel no longer exists. Run `tsetup` again.");
  await channel.send({
    embeds: [embed(panel.title, panel.description)],
    components: [row(button(`open:${panel.code}`, panel.label, STYLES[panel.color], { emoji: "🎫" }))],
  });
  return channel;
}

const isStaff = (member, ticket) =>
  member.permissions.has(P.ManageChannels) || (ticket.roleId && member.roles.cache.has(ticket.roleId));

function ticketButtons(ticket) {
  return row(
    ticket.claimedBy
      ? button("unclaim", "Unclaim", ButtonStyle.Secondary, { emoji: "↩️" })
      : button("claim", "Claim", ButtonStyle.Success, { emoji: "🙋" }),
    button("close", "Close", ButtonStyle.Danger, { emoji: "🔒" }),
  );
}

function ticketEmbed(t) {
  return embed(`🎫 Ticket #${t.number}`, "Describe your issue. A staff member will be with you shortly.").addFields(
    { name: "Opened by", value: `<@${t.userId}>`, inline: true },
    { name: "Claimed by", value: t.claimedBy ? `<@${t.claimedBy}>` : "Nobody yet", inline: true },
    { name: "Opened", value: time(t.createdAt), inline: true },
  );
}

async function openTicket(guild, user, panel) {
  const lock = `${guild.id}:${user.id}`;
  const existing = Object.entries(db.tickets).find(([id, t]) => t.open && t.guildId === guild.id && t.userId === user.id && guild.channels.cache.has(id));
  if (existing) throw new UserError(`You already have an open ticket: <#${existing[0]}>`, "Ticket already open");
  if (opening.has(lock)) throw new UserError("Your ticket is being created.");
  if (!guild.members.me.permissions.has([P.ManageChannels, P.ManageRoles])) {
    throw new UserError("I lack the **Manage Channels** and **Manage Roles** permissions.", "I am missing a permission");
  }
  opening.add(lock);
  try {
    const number = Object.values(db.tickets).filter((t) => t.guildId === guild.id).length + 1;
    const allow = ["ViewChannel", "SendMessages", "ReadMessageHistory", "AttachFiles"];
    const overwrites = [
      { id: guild.id, deny: ["ViewChannel"] },
      { id: user.id, allow },
      { id: guild.members.me.id, allow: [...allow, "ManageChannels"] },
    ];
    const roleId = panel?.roleId && guild.roles.cache.has(panel.roleId) ? panel.roleId : null;
    if (roleId) overwrites.push({ id: roleId, allow });
    const channel = await guild.channels.create({
      name: `ticket-${String(number).padStart(4, "0")}`, type: ChannelType.GuildText,
      parent: guild.channels.cache.get(panel?.categoryId)?.id, permissionOverwrites: overwrites,
    });
    const t = (db.tickets[channel.id] = { guildId: guild.id, userId: user.id, number, roleId, claimedBy: null, open: true, createdAt: Date.now() });
    save();
    await channel.send({ content: `${user}`, embeds: [ticketEmbed(t)], components: [ticketButtons(t)] });
    return channel;
  } finally {
    opening.delete(lock);
  }
}

function ticketOf(channel) {
  const t = db.tickets[channel.id];
  if (!t?.open) throw new UserError("Use this inside a ticket channel.");
  return t;
}

function claim(member, t, claiming) {
  if (!isStaff(member, t)) throw new UserError("You lack the **ticket staff** permission.", "Missing permission");
  if (claiming && member.id === t.userId) throw new UserError("You cannot claim your own ticket.");
  if (claiming && t.claimedBy) throw new UserError(`Already claimed by <@${t.claimedBy}>.`);
  if (!claiming && t.claimedBy !== member.id && !member.permissions.has(P.ManageChannels)) throw new UserError("Only the claimer can unclaim this ticket.");
  t.claimedBy = claiming ? member.id : null;
  save();
  return success(claiming ? "Ticket claimed" : "Ticket unclaimed", claiming ? `${member} will be helping you.` : `${member} released this ticket.`);
}

function canClose(member, t) {
  if (member.id !== t.userId && !isStaff(member, t)) throw new UserError("Only the ticket opener or staff can close this.", "Missing permission");
}

async function closeTicket(channel, by, t) {
  t.open = false;
  t.closedAt = Date.now();
  save();
  const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const transcript = [...(messages?.values() || [])].reverse()
    .map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}`).join("\n");
  await modlog(channel.guild, {
    embeds: [embed(`🔒 Ticket #${t.number} closed`, `**Opened by:** <@${t.userId}>\n**Closed by:** ${by}\n**Claimed by:** ${t.claimedBy ? `<@${t.claimedBy}>` : "Nobody"}`)],
    files: [new AttachmentBuilder(Buffer.from(transcript || "No messages."), { name: `ticket-${t.number}.txt` })],
  });
  setTimeout(() => channel.delete().catch(console.error), 5000);
}

const panelFor = (guildId) => Object.values(db.ticketPanels).filter((p) => p.guildId === guildId).at(-1);

const commands = [
  {
    name: "tsetup", description: "Build a ticket panel", perm: "ManageGuild",
    run: async (ctx) => {
      const d = { userId: ctx.user.id, color: "Blue", title: "Support Tickets", label: "Open Ticket", description: "Need help? Press the button below to open a private ticket with our staff." };
      const message = await ctx.reply(builder(d));
      drafts.set(message.id, d);
      setTimeout(() => drafts.delete(message.id), 30 * 60_000).unref();
    },
  },
  {
    name: "tpanels", description: "List ticket panels and their codes", perm: "ManageGuild", private: true,
    run: async (ctx) => {
      const lines = Object.values(db.ticketPanels).filter((p) => p.guildId === ctx.guild.id).slice(-20)
        .map((p) => `**${p.code}** — ${p.title} in <#${p.channelId}>`);
      await ctx.reply(embed("🎫 Ticket panels", lines.join("\n") || "No panels yet. Run `tsetup`."));
    },
  },
  {
    name: "tdelete", description: "Delete a saved ticket panel", perm: "ManageGuild",
    options: [{ name: "code", type: "string", required: true, description: "4-digit panel code" }],
    run: async (ctx, a) => {
      if (!db.ticketPanels[`${ctx.guild.id}:${a.code}`]) throw new UserError("No panel has that code.");
      delete db.ticketPanels[`${ctx.guild.id}:${a.code}`];
      save();
      await ctx.reply(success("Panel deleted", `Code **${a.code}** no longer works.`));
    },
  },
  {
    name: "ticket", description: "Open a private support ticket", private: true,
    run: async (ctx) => {
      const channel = await openTicket(ctx.guild, ctx.user, panelFor(ctx.guild.id));
      await ctx.reply(success("Ticket opened", `Head to ${channel}`));
    },
  },
  {
    name: "claim", description: "Claim this ticket",
    run: async (ctx) => ctx.reply(claim(ctx.member, ticketOf(ctx.channel), true)),
  },
  {
    name: "ticket-close", description: "Close this ticket",
    run: async (ctx) => {
      const t = ticketOf(ctx.channel);
      canClose(ctx.member, t);
      await ctx.reply(warning("Closing ticket", "This channel will be deleted in 5 seconds."));
      await closeTicket(ctx.channel, ctx.user, t);
    },
  },
  ...["add", "remove"].map((mode) => ({
    name: `ticket-${mode}`, description: `${mode === "add" ? "Add a member to" : "Remove a member from"} this ticket`,
    options: [{ name: "member", type: "member", required: true }],
    run: async (ctx, a) => {
      const t = ticketOf(ctx.channel);
      if (!isStaff(ctx.member, t)) throw new UserError("You lack the **ticket staff** permission.", "Missing permission");
      if (mode === "add") await ctx.channel.permissionOverwrites.edit(a.member, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      else if (a.member.id === t.userId) throw new UserError("You cannot remove the ticket opener.");
      else await ctx.channel.permissionOverwrites.delete(a.member);
      await ctx.reply(success(mode === "add" ? "Member added" : "Member removed", `${a.member}`));
    },
  })),
];

const secret = (e) => ({ embeds: [e], flags: MessageFlags.Ephemeral });

const components = {
  ticket: async (i, action, arg) => {
    if (action === "open") {
      const panel = db.ticketPanels[`${i.guildId}:${arg}`];
      if (!panel) return i.reply(secret(failure("This panel was deleted.")));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const channel = await openTicket(i.guild, i.user, panel);
      return i.editReply({ embeds: [success("Ticket opened", `Head to ${channel}`)] });
    }
    if (["claim", "unclaim", "close", "confirm", "keep"].includes(action)) {
      if (action === "keep") return i.update({ embeds: [success("Cancelled", "The ticket stays open.")], components: [] });
      const t = ticketOf(i.channel);
      if (action === "claim" || action === "unclaim") {
        const note = claim(i.member, t, action === "claim");
        await i.update({ embeds: [ticketEmbed(t)], components: [ticketButtons(t)] });
        return i.followUp({ embeds: [note] });
      }
      canClose(i.member, t);
      if (action === "close") {
        return i.reply({
          embeds: [warning("Close this ticket?", "The channel is deleted after closing.")],
          components: [row(button("confirm", "Close ticket", ButtonStyle.Danger), button("keep", "Keep open", ButtonStyle.Secondary))],
          flags: MessageFlags.Ephemeral,
        });
      }
      await i.update({ embeds: [warning("Closing ticket", "This channel will be deleted in 5 seconds.")], components: [] });
      return closeTicket(i.channel, i.user, t);
    }

    // Everything else belongs to a tsetup builder.
    const d = drafts.get(i.message?.id);
    if (!d) return i.reply(secret(failure("This setup expired. Run `tsetup` again.")));
    if (d.userId !== i.user.id) return i.reply(secret(failure("Only the person who ran `tsetup` can use this.", "Missing permission")));
    if (!i.memberPermissions.has(P.ManageGuild)) return i.reply(secret(failure("You lack the **Manage Server** permission.", "Missing permission")));
    if (action === "text") return i.showModal(textModal(d));
    if (action === "modal") for (const k of ["title", "description", "label"]) d[k] = i.fields.getTextInputValue(k).trim() || d[k];
    if (action === "channel") d.channelId = i.values[0];
    if (action === "category") d.categoryId = i.values[0];
    if (action === "role") d.roleId = i.values[0];
    if (action === "color") d.color = i.values[0];
    if (action === "cancel") {
      drafts.delete(i.message.id);
      return i.update({ embeds: [failure("No panel was created.", "Setup cancelled")], components: [] });
    }
    if (action === "create") {
      if (!d.channelId || !d.categoryId) return i.reply(secret(failure("Select the panel channel and the ticket category first.")));
      const code = newCode(i.guildId);
      const { userId, ...options } = d;
      db.ticketPanels[`${i.guildId}:${code}`] = { ...options, code, guildId: i.guildId };
      save();
      drafts.delete(i.message.id);
      return i.update({
        embeds: [
          success("Panel created successfully", `**Channel:** <#${d.channelId}>\n**Category:** <#${d.categoryId}>\n**Button:** ${d.label} (${d.color})`),
          embed("🔑 Your panel code", `# ${code}\nType \`${code}\` in chat to send the panel.`, COLORS.info),
        ],
        components: [],
      });
    }
    return i.update(builder(d));
  },
};

// A staff member typing a panel's code posts that panel.
async function onMessage(message) {
  const code = message.content.trim();
  if (!/^\d{4}$/.test(code)) return false;
  const panel = db.ticketPanels[`${message.guild.id}:${code}`];
  if (!panel || !message.member.permissions.has(P.ManageGuild) || db.maintenance) return false;
  try {
    const channel = await sendPanel(message.guild, panel);
    await message.reply({ embeds: [success("Panel sent", `Posted in ${channel}`)] });
  } catch (e) {
    console.error(e);
    await message.reply({ embeds: [failure(e instanceof UserError ? e.message : "I could not post there. Check my channel permissions.")] });
  }
  return true;
}

module.exports = { category: { key: "tickets", label: "Tickets", emoji: "🎫", blurb: "Support panels, claiming and closing" }, commands, components, onMessage };
