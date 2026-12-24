# Artix — Full Commands Starter
Node.js + Discord.js v14. Prefix `-`. Slash and prefix commands share module handlers where supported.
## Features
- 13 moderation commands: ban, kick, timeout, untimeout, warn, purge, slowmode, lock, unlock, nick, role-add, role-remove, unban
- 15 utility commands
- 5 fun commands
- 5 basic economy commands (JSON storage)
- Welcome, AutoMod, giveaway, tickets, extra owner add/remove/list
- 4 rotating DND statuses
## Setup
1. `npm install`
2. Copy `.env.example` to `.env`, fill token, application ID, and main owner ID.
3. Enable Message Content and Server Members intents in Developer Portal.
4. `npm start`
## Prefix examples
`-ban @user rule-breaking`, `-kick @user`, `-timeout @user 10 reason`, `-purge 20`, `-slowmode 5`, `-lock`, `-unlock`, `-welcome-set #welcome Welcome {user} to {server}`, `-automod on links spam`, `-giveaway 1h Nitro`, `-ticket`, `-extraowner-add @user`.
JSON storage only; no SQLite/database server. Railway file persistence may require a volume.
This is a starter implementation; test permission and role hierarchy behavior in a private test server before inviting it broadly.
