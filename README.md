# TempVoice Bot

TempVoice Bot is a Discord bot for temporary voice channels. Users join one
"Join to Create" voice channel, the bot creates a private temporary room for
them, and the owner can manage that room with slash commands or a Discord
button panel.

The project is a CommonJS Node.js application built with `discord.js`, Prisma
with MongoDB, optional BullMQ/Redis jobs, and a small modular handler system.

## Who This Is For

- Discord server owners who want managed temporary voice rooms.
- Developers maintaining the bot or adding commands.
- AI agents that need clear entrypoints, command order, and safe validation
  steps.

## What The Bot Does

- Creates temporary voice rooms from a Join-to-Create channel.
- Deletes empty rooms and linked text channels.
- Enforces an open camera in a designated voice room, warning the member right away and removing them after one minute with the camera still off.
- Recovers active rooms after restart.
- Moves users who were left in Join-to-Create during downtime into a room when
  the bot starts again.
- Provides room controls: rename, limit, lock, unlock, hide, show, permit,
  reject, ban, unban, invite, kick, claim, transfer, bitrate, and clear chat.
- Sends a fixed Canva-style panel image from `src/assets/mainpanal.png`.
- Sends developer alerts for startup, shutdown, fatal errors, startup failures,
  and unexpected handler errors.
- Provides community utilities for language, image URL extraction, server stats,
  system info, trusted-room checks, and optional tag reward role sync.

## High-Level Architecture

```text
src/index.js
  -> src/app/bootstrap/start.js
    -> validate .env
    -> create logger, Prisma, Discord client, registry, services
    -> discover modules from src/modules
    -> register Discord events and interaction handlers
    -> start modules
    -> login to Discord

Discord gateway events
  -> src/client/register-events.js
  -> src/interactions/dispatcher.js
  -> src/interactions/executor.js
  -> module command/component/event handlers
  -> services and repositories
  -> Prisma MongoDB models
```

Main modules:

- `tempvc`: temporary voice rooms, panels, room permissions, recovery, cleanup.
- `community`: public utility commands, stats card, optional tag reward roles.
- `core`: startup hook and shared handler folders.

## Quick Start

Requirements:

- Node.js `22.12.0` or newer.
- MongoDB database URL with a database name.
- Discord bot token and Discord application/client ID.
- Discord Developer Portal intents:
  - Server Members Intent
  - Voice States
  - Message Content only if prefix commands are enabled.

Copy-paste setup:

```powershell
npm install
Copy-Item .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run commands:register
npm start
```

Then in Discord:

```text
/setup category:Temp Voice channel_name:Join to Create
/sendsettings channel:#settings
```

For local development, set `DISCORD_TEST_GUILD_ID` in `.env` before running
`npm run commands:register`. Guild command updates appear much faster than
global command updates.

## Installation

1. Create a Discord application and bot.
2. Invite the bot with these permissions:
   - Manage Channels
   - Move Members
   - Manage Messages
   - View Channels
   - Send Messages
   - Embed Links
   - Manage Roles only if using tag reward roles.
3. Create `.env` from `.env.example`.
4. Fill at least:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID`
   - `DATABASE_URL`
   - `OWNER_ID` or `OWNER_IDS`
5. Run Prisma generation and database push:

```powershell
npm run prisma:generate
npm run prisma:migrate
```

6. Register Discord commands:

```powershell
npm run commands:register
```

7. Start the bot:

```powershell
npm start
```

## Minimal Working Example

Use a MongoDB URL with a database name:

```env
NODE_ENV=development
DISCORD_TOKEN=replace-with-a-bot-token
DISCORD_CLIENT_ID=123456789012345678
DISCORD_TEST_GUILD_ID=123456789012345678
DATABASE_URL=mongodb://127.0.0.1:27017/tempvoice
OWNER_IDS=123456789012345678
OWNER_ID=123456789012345678
ENABLE_JOBS=false
DEV_ALERT_ENABLED=false
DEV_ALERT_OFFLINE_AFTER_SECONDS=180
RUNTIME_HEARTBEAT_INTERVAL_SECONDS=60
```

Run:

```powershell
npm run start:check
npm run commands:register
npm start
```

In Discord:

```text
/setup category:Temp Voice
```

Join the created Join-to-Create voice channel. The bot should create a new
temporary voice room and move you into it.

## Common Commands

| Command                     | What it does                                                                  |
| --------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`               | Start the bot with Node watch mode.                                           |
| `npm start`                 | Start the bot normally.                                                       |
| `npm run start:check`       | Validate module discovery and command contracts without logging into Discord. |
| `npm run commands:register` | Register slash commands with Discord.                                         |
| `npm run prisma:generate`   | Generate Prisma Client.                                                       |
| `npm run prisma:migrate`    | Push Prisma schema to MongoDB.                                                |
| `npm run lint`              | Run ESLint.                                                                   |
| `npm run format`            | Format source, tests, docs, and root config files.                            |
| `npm run format:check`      | Check formatting without writing files.                                       |
| `npm test`                  | Run the Vitest test suite.                                                    |
| `npm run locales:check`     | Ensure English and Arabic locale files have matching keys.                    |

See [docs/scripts.md](docs/scripts.md) for every npm script and caveats.

## Project Structure

```text
src/
  index.js                         process entrypoint
  app/                             bootstrap, env, config, logger, alerts, services
  client/                          Discord client and event wiring
  interactions/                    command/component dispatcher and policy executor
  modules/
    tempvc/                        main TempVC feature
    community/                     utility and tag reward commands
    core/                          core module hook and shared folders
  database/                        Prisma schema and repositories
  jobs/                            optional BullMQ runtime
  locales/                         shared localization catalogs
  scripts/                         maintenance scripts
tests/                             Vitest coverage for handlers, env, policies, TempVC hardening
docs/                              onboarding and maintenance docs
```

## Documentation

- [Overview](docs/overview.md)
- [Architecture](docs/architecture.md)
- [Setup](docs/setup.md)
- [Configuration](docs/configuration.md)
- [Commands](docs/commands.md)
- [Scripts](docs/scripts.md)
- [TempVC component](docs/components/tempvc.md)
- [Community component](docs/components/community.md)
- [Core interactions](docs/components/core-interactions.md)
- [Database](docs/components/database.md)
- [Runtime and developer alerts](docs/components/runtime-alerts.md)
- [API surface](docs/api.md)
- [Examples](docs/examples.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Testing](docs/testing.md)
- [AI agent guide](docs/ai-agent-guide.md)
- [Extension guide](docs/extension-guide.md)
- [Conventions](docs/conventions.md)

## Troubleshooting

Fast checks:

```powershell
npm run start:check
npm run prisma:validate
npm run commands:register
npm test
```

Common issues:

- Commands are missing: set `DISCORD_TEST_GUILD_ID` for development, then run
  `npm run commands:register`.
- MongoDB fails: make sure `DATABASE_URL` starts with `mongodb://` or
  `mongodb+srv://` and includes a database name such as `/tempvoice`.
- Rooms are not created: confirm the bot has `Manage Channels` and `Move
Members`, and that Server Members and Voice States intents are enabled.
- Developer alerts do not send: set `DEV_ALERT_ENABLED=true` and provide at
  least one of `DEV_ALERT_USER_ID`, `DEV_ALERT_CHANNEL_ID`, or
  `DEV_ALERT_WEBHOOK_URL`.
- Silent host stops: hard kills cannot send an immediate shutdown alert, but the
  runtime heartbeat sends an unexpected downtime alert on the next startup when
  developer alerts are enabled.

More detail is in [docs/troubleshooting.md](docs/troubleshooting.md).

## Contribution Notes

- Keep runtime code CommonJS: `require(...)` and `module.exports`.
- Add commands through module folders so discovery can validate them.
- Use `commandMetadata(...)` for every command.
- Keep domain behavior in services and database access in repositories.
- Run this before handing off changes:

```powershell
npm run format:check
npm run lint
npm test
npm run start:check
```

## AI Agent Notes

- Read [docs/ai-agent-guide.md](docs/ai-agent-guide.md) first.
- Safe read-only commands: `rg`, `rg --files`, `npm run start:check`,
  `npm run prisma:validate`, `npm run format:check`, `npm test`.
- Mutating commands: `npm run format`, `npm run prisma:migrate`,
  `npm run prisma:seed`, `npm run commands:register`.
- Do not expose real values from `.env`, especially Discord tokens and webhook
  URLs.
