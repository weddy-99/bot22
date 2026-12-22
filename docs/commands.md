# Discord Commands

Commands are discovered from module folders and registered by:

```powershell
npm run commands:register
```

The current registry loads `33` slash commands from `community` and `tempvc`.
There are no active context-menu commands or autocomplete handlers in the
current module inventory. The current module inventory also includes `3` prefix
commands.

## Command Registration

Defined in:

```text
src/scripts/register-commands.js
```

Behavior:

- Loads `.env`.
- Discovers modules from `src/modules`.
- Registers `registry.commandDefinitions()` with Discord REST API.
- Uses guild registration if `DISCORD_TEST_GUILD_ID` is set.
- Uses global registration otherwise.

Examples:

```powershell
npm run commands:register
```

Development guild registration:

```env
DISCORD_TEST_GUILD_ID=123456789012345678
```

## TempVC Setup Commands

| Command         | Defined in                                               | Who can use it                                                        | Visibility | What it does                                                                                   |
| --------------- | -------------------------------------------------------- | --------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `/setup`        | `src/modules/tempvc/commands/chat-input/setup.js`        | User needs Administrator. Bot needs Manage Channels and Move Members. | Public     | Creates/stores the TempVC guild config and creates the Join-to-Create voice channel.           |
| `/sendsettings` | `src/modules/tempvc/commands/chat-input/sendsettings.js` | Privileged TempVC/admin flow                                          | Private    | Sends the main fixed control panel to a selected channel and stores panel channel/message IDs. |
| `/setupstaff`   | `src/modules/tempvc/commands/chat-input/setupstaff.js`   | Configured bot owner from `OWNER_ID` or `OWNER_IDS`                   | Private    | Opens menus to toggle privileged panel owners and staff roles.                                 |
| `/panel`        | `src/modules/tempvc/commands/chat-input/panel.js`        | Configured owner, Discord app owner, or stored privileged owner       | Private    | Opens panel customization controls for text, footer, author, color, and button emojis.         |
| `/camera`       | `src/modules/tempvc/commands/chat-input/camera.js`       | User needs Administrator.                                             | Private    | Marks a voice channel as a camera room, sets the grace window, or turns the requirement off.   |

### `/setup`

Options:

| Option         | Type                   | Required | Meaning                                                               |
| -------------- | ---------------------- | -------- | --------------------------------------------------------------------- |
| `category`     | Channel, category only | Yes      | Category where temporary voice rooms are created.                     |
| `channel_name` | String                 | No       | Name for the Join-to-Create channel. Defaults to `➕ Join to Create`. |

Example:

```text
/setup category:Temp Voice channel_name:Join to Create
```

Expected result:

- Bot creates a voice channel in the selected category.
- Bot writes `TempVoiceConfig` for the guild.
- Users can join that channel to create temporary rooms.

Common mistakes:

- Bot role is below a role or category overwrite that blocks channel creation.
- Server Members or Voice States intent is disabled.
- Running command outside a guild.
- Using a normal voice channel instead of a category for `category`.

### `/sendsettings`

Options:

| Option    | Type    | Required | Meaning                                      |
| --------- | ------- | -------- | -------------------------------------------- |
| `channel` | Channel | Yes      | Channel where the main panel should be sent. |

Example:

```text
/sendsettings channel:#settings
```

Expected result:

- Sends the master TempVC control panel.
- Stores `panelChannelId` and `panelMessageId` in `TempVoiceConfig`.

### `/panel`

Options: none.

Example:

```text
/panel
```

Expected result:

- Replies privately with a preview.
- The preview uses the fixed local image `src/assets/mainpanal.png`.
- Provides customization buttons for:
  - basic info
  - author
  - footer
  - button emojis

Important current behavior:

- There is no Panel Design Mode.
- There is no user-provided panel image URL flow.
- Image design is fixed by the local Canva asset.

### `/camera`

Options:

| Option    | Type    | Required | Meaning                                                       |
| --------- | ------- | -------- | ------------------------------------------------------------- |
| `channel` | Channel | No       | Voice channel where an open camera is required.               |
| `grace`   | Integer | No       | Seconds allowed with the camera off, 30 to 600, default `60`. |
| `off`     | Boolean | No       | Turns the camera requirement off for the guild.               |

Example:

```text
/camera channel:#Camera room grace:60
```

Expected result:

- Every member in that channel with the camera off gets a DM right away and is
  disconnected after the grace window if the camera stays off.
- Opening the camera cancels the window.
- The channel must be a permanent voice channel, not the Join to Create channel
  and not a temporary room.

## TempVC Room Commands

These commands operate on a managed temporary room. In normal use, the caller
must be the room owner, co-owner, staff, or configured privileged admin depending
on the action.

| Command     | Options                       | Visibility | What it does                                                                            |
| ----------- | ----------------------------- | ---------- | --------------------------------------------------------------------------------------- |
| `/help`     | none                          | Private    | Shows the TempVC user guide.                                                            |
| `/rename`   | `name` string required        | Private    | Renames the caller's temporary room. Also saves owner preference.                       |
| `/limit`    | `limit` integer required      | Private    | Sets user limit from `0` to `99`; `0` removes the limit.                                |
| `/bitrate`  | `value` integer required      | Private    | Sets voice bitrate in kbps, clamped by guild capabilities.                              |
| `/lock`     | none                          | Private    | Denies `Connect` for everyone.                                                          |
| `/unlock`   | none                          | Private    | Allows joining again.                                                                   |
| `/hide`     | none                          | Private    | Denies `ViewChannel` for everyone.                                                      |
| `/show`     | none                          | Private    | Makes the room visible again.                                                           |
| `/permit`   | `target` mentionable required | Private    | Permits a user or role.                                                                 |
| `/reject`   | `target` mentionable required | Private    | Rejects a user or role.                                                                 |
| `/ban`      | `user` required               | Private    | Bans a user from the room and disconnects them if present.                              |
| `/unban`    | `user` required               | Private    | Removes a user ban.                                                                     |
| `/invite`   | `user` required               | Private    | Permits a user and tries to send an invite DM.                                          |
| `/kick`     | `user` required               | Private    | Disconnects a member from the room.                                                     |
| `/claim`    | none                          | Private    | Claims a room if the owner has left. Staff/admin can force-confirm if owner is present. |
| `/transfer` | `user` required               | Private    | Transfers ownership to a user currently in the room.                                    |

Examples:

```text
/rename name:Study Room
/limit limit:5
/permit target:@Friend
/reject target:@Muted
/ban user:@Spammer
/invite user:@Friend
/transfer user:@CoOwner
```

Common mistakes:

- User is not inside a managed temporary room.
- The room owner is still present when trying `/claim`.
- Transfer target is not inside the room.
- Limit is outside `0` to `99`.
- Discord rate limits repeated channel renames.

## TempVC Panel Controls

Panel IDs are defined in:

```text
src/modules/tempvc/utils/panel.js
```

Panel buttons are shown as emojis. The current order is:

| Row | Buttons                                      |
| --- | -------------------------------------------- |
| 1   | Rename, Limit, Privacy, Trust, Untrust       |
| 2   | Ban, Unban, Invite, Kick, Cancel/Delete Room |
| 3   | Claim, Transfer, Lock, Clear Chat            |

Component handlers:

| Kind        | File                                                          | Route                  |
| ----------- | ------------------------------------------------------------- | ---------------------- |
| Button      | `src/modules/tempvc/components/buttons/legacy-button.js`      | `tempvc:legacy:button` |
| Select menu | `src/modules/tempvc/components/select-menus/legacy-select.js` | `tempvc:legacy:select` |
| Modal       | `src/modules/tempvc/components/modals/legacy-modal.js`        | `tempvc:legacy:modal`  |

Privacy menu options:

- Hide channel
- Show channel
- Lock channel
- Unlock channel
- Private chat
- Public chat

Invite DM block buttons:

- Block invites from this inviter.
- Block all TempVC invites.

## Community Commands

| Command         | Defined in                                                | Options                                 | Visibility | What it does                                                                            |
| --------------- | --------------------------------------------------------- | --------------------------------------- | ---------- | --------------------------------------------------------------------------------------- |
| `/change`       | `src/modules/community/commands/chat-input/change.js`     | `language` choice: English or Arabic    | Private    | Updates guild locale and refreshes panels. Requires Manage Guild.                       |
| `/check`        | `src/modules/community/commands/chat-input/check.js`      | `user` required                         | Public     | Staff/admin check for rooms where the user is trusted.                                  |
| `/image`        | `src/modules/community/commands/chat-input/image.js`      | `file` image attachment required        | Public     | Returns the Discord CDN URL for an uploaded image.                                      |
| `/info`         | `src/modules/community/commands/chat-input/info.js`       | none                                    | Public     | Shows system dashboard: panel owners, staff roles, room count, connected users.         |
| `/stats`        | `src/modules/community/commands/chat-input/stats.js`      | none                                    | Public     | Generates a server stats PNG with `sharp`. Cooldown: 10 seconds.                        |
| `/staffroles`   | `src/modules/community/commands/chat-input/staffroles.js` | subcommands `set/add/remove/clear/list` | Private    | Configures the roles used by `/staff` and `/user`. Requires Manage Guild.               |
| `/staff`        | `src/modules/community/commands/chat-input/staff.js`      | `mode` choice                           | Public     | Generates paginated staff board PNGs, clickable no-ping mentions, and a full HTML file. |
| `/studychamp`   | `src/modules/community/commands/chat-input/studychamp.js` | `file` CSV attachment required          | Public     | Owner-only. Renders the study challenge top 10 PNG from a CSV export and posts it.      |
| `/معلمين`       | `src/modules/community/commands/chat-input/teachers.js`   | `file` xlsx attachment required         | Private    | Uploads the teacher roster used to flag teachers missing from the XLSX file.            |
| `/user`         | `src/modules/community/commands/chat-input/user.js`       | `member` optional                       | Public     | Generates a user rank card using the highest configured/matching staff role.            |
| `/tagrole sync` | `src/modules/community/commands/chat-input/tagrole.js`    | subcommand `sync`                       | Private    | Manually syncs tag reward role state for all members.                                   |

Examples:

```text
/change language:English
/check user:@Member
/image file:banner.png
/info
/stats
/staffroles set admin:@Admin manager:@Manager event:@Events teacher:@Teacher
/معلمين file:teachers.xlsx
/staff mode:إدارة
/studychamp file:champions.csv
/user member:@Member
/tagrole sync
```

Common mistakes:

- `/change` requires Manage Guild.
- `/check` requires TempVC staff or privileged admin.
- `/image` rejects non-image attachments.
- `/studychamp` is owner-only and needs the exact CSV columns
  `Rank, UserId, Username, Tag, Day, TotalTime` with at least 10 `الإجمالي`
  rows.
- `/tagrole sync` requires `TAG_REWARD_ENABLED=true`, matching
  `TAG_REWARD_GUILD_ID`, and user permission Administrator or Manage Roles.

## Command Metadata

All commands use `commandMetadata` from:

```text
src/interactions/contracts.js
```

Important metadata fields:

| Field                     | Meaning                                            |
| ------------------------- | -------------------------------------------------- |
| `category`                | Display/grouping category.                         |
| `module`                  | Owning module. Must match module folder manifest.  |
| `cooldownSeconds`         | Per-user cooldown. TempVC commands default to `1`. |
| `requiredUserPermissions` | Discord permissions required from the user.        |
| `requiredBotPermissions`  | Discord permissions required from the bot.         |
| `guildOnly`               | Blocks DM use.                                     |
| `ownerOnly`               | Requires configured owner through policy.          |
| `defaultVisibility`       | `private` or `public`.                             |
| `featureFlag`             | Optional feature flag key.                         |

## AI Agent Notes

- To add or modify a command, inspect the command file, then its service method,
  then tests.
- After command changes, run:

```powershell
npm run start:check
npm run commands:register
```

- `npm run commands:register` changes Discord state. Avoid running it unless the
  user asked for registration or you are completing command deployment.
- Do not claim a command exists unless it appears in `src/modules/**/commands`
  and passes module discovery.
