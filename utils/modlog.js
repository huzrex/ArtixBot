const { settings } = require("./store");
const { card } = require("./ui");

// Sends to the server's mod-log channel, if one is set.
async function modlog(guild, payload) {
  const id = settings(guild.id).modlog;
  const channel = id && guild.channels.cache.get(id);
  if (channel) await channel.send(card(payload)).catch(console.error);
}

module.exports = { modlog };
