# Artix

All-in-one Discord bot (Node.js, discord.js v14). Every command works as a prefix (`-`) and a slash command; `-help` lists them.

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill in the token, application ID and main owner ID.
3. Enable the Message Content and Server Members intents in the Developer Portal.
4. `npm start`

## Saved data
Everything is stored in `database.json`, in `data/` by default. On Railway, attach a volume to the service
(any mount path): the bot uses it automatically and data survives redeploys. Without one, each deploy starts empty.

## Good to know
- Each server has its own prefixes: `-prefix add !`, `-prefix remove -` (2 at most, Manage Server).
- The main owner and extra owners can type commands without a prefix.
- `-booster-add @role [#channel]` rewards server boosters; `-booster-remove` turns it off.
- `SUPPORT_URL`, `WEBSITE_URL` and `VOTE_URL` add links to the help menu.
- `-giveaway 1h Nitro` has one winner; `-giveaway 1h 3w Nitro` has three.
- `-tsetup` builds a ticket panel and returns a 4-digit code. A member with Manage Server types the code to post the panel.
- `-maintenance on|off` is for the main owner (`BOT_OWNER_ID`).
- `-economy on|off` needs Manage Server.
