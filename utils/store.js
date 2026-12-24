// One JSON file holds everything the bot saves. With a Railway volume attached,
// RAILWAY_VOLUME_MOUNT_PATH is set automatically and data survives redeploys.
const fs = require("fs");
const path = require("path");

const dir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, "..", "data");
const file = path.join(dir, "database.json");
fs.mkdirSync(dir, { recursive: true });

const defaults = {
  economy: {}, giveaways: {}, tickets: {}, ticketPanels: {}, warnings: {}, tempbans: [],
  automod: {}, welcome: {}, settings: {}, extraOwners: [], uptimePanels: {},
  stats: { restarts: 0, firstStart: null }, maintenance: false,
};

let db = structuredClone(defaults);
if (fs.existsSync(file)) {
  try {
    Object.assign(db, JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (e) {
    const backup = `${file}.broken-${Date.now()}`;
    fs.copyFileSync(file, backup);
    console.error(`database.json is unreadable; kept a copy at ${backup}`, e);
  }
}

function save() {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(db, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

// Per-server settings (modlog channel, economy switch).
function settings(guildId) {
  return (db.settings[guildId] ??= { economy: true, modlog: null });
}

module.exports = { db, save, settings, file };
