# TempVC Component

TempVC is the main feature module. It creates, manages, recovers, and deletes
temporary Discord voice rooms.

## Key Files

| File                                                 | Purpose                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/modules/tempvc/tempvc.module.js`                | Module manifest. Creates `TempVoiceService` on startup.                         |
| `src/modules/tempvc/services/temp-voice.service.js`  | Main domain service for rooms, recovery, panels, permissions, invites, cleanup. |
| `src/database/repositories/temp-voice.repository.js` | Prisma access for TempVC config, rooms, preferences, stats, and global config.  |
| `src/modules/tempvc/events/voice-state-update.js`    | Forwards voice state changes to the service.                                    |
| `src/modules/tempvc/events/ready.js`                 | Runs startup recovery.                                                          |
| `src/modules/tempvc/events/channel-delete.js`        | Cleans database/link state when a managed channel is deleted.                   |
| `src/modules/tempvc/utils/panel.js`                  | Panel button IDs, fixed image, embeds, buttons, localization helper.            |
| `src/modules/tempvc/utils/room-permissions.js`       | Voice/text permission overwrite builders.                                       |
| `src/modules/tempvc/components/*/legacy-*.js`        | Legacy button, select menu, and modal handlers.                                 |
| `src/modules/tempvc/commands/chat-input/*.js`        | Slash command handlers.                                                         |

## Why It Exists

Discord does not have native temporary room ownership. This module adds that
state:

- who owns a room
- who can manage it
- who is trusted or banned
- whether it is locked, hidden, or private-chat
- whether there is a linked text channel
- which panel message belongs to the room

The state is stored in MongoDB so the bot can recover after restart.

## Inputs

- Discord `voiceStateUpdate`, `ready`, and `channelDelete` events.
- Slash commands such as `/setup`, `/rename`, `/claim`, `/invite`.
- Panel buttons, select menus, and modal submissions.
- Env/config values:
  - `TEMPVC_CLEANUP_INTERVAL_SECONDS`
  - `OWNER_ID`
  - `OWNER_IDS`
  - `DEFAULT_LOCALE`

## Outputs

- Discord voice channels.
- Optional linked text channels.
- Discord embeds and control panels.
- Permission overwrites.
- Audit log records.
- TempVC database records.
- Developer logs on failures.

## Startup

`tempvc.module.js` runs:

```js
const service = new TempVoiceService(app);
app.services.tempVoice = service;
await service.start();
```

`TempVoiceService.start()`:

- Loads existing rooms into memory.
- Starts periodic cleanup using `TEMPVC_CLEANUP_INTERVAL_SECONDS`.

The module `ready` event then runs:

```js
await app.services.tempVoice.recover();
```

## Room Creation

A room is created when:

1. A member joins the configured creator channel.
2. `handleVoiceStateUpdate` detects the new channel ID.
3. `createFor` checks that TempVC is enabled and the member is still in the
   creator channel.
4. If the user already has an active room, the bot moves them back there.
5. If the old stored room is missing, the stale record is deleted.
6. The bot creates a new voice channel under the configured category.
7. The bot moves the member into the new channel.
8. The room is saved in `TempVoiceRoom`.
9. The room panel is sent/refreshed.
10. Stats and audit logs are updated.

Important database constraint:

```prisma
@@unique([guildId, ownerId])
```

One user can own only one TempVC room per guild.

## Room Deletion

Rooms are deleted when:

- The voice channel becomes empty.
- Periodic cleanup finds an empty or missing channel.
- A panel delete confirmation is accepted.
- A managed channel is deleted manually in Discord.

Deletion removes:

- voice channel if it still exists
- linked text channel if present
- `TempVoiceRoom` record
- in-memory room cache entry

## Startup Recovery

`TempVoiceService.recover()` handles restart safety:

- Disables broken configs when the guild/category/creator channel is missing.
- Removes stored rooms for guilds the bot no longer has.
- Deletes orphaned linked text channels when voice channels are gone.
- Deletes rooms that are empty at startup.
- Re-applies permission overwrites for active rooms.
- Recovers users still sitting in Join-to-Create by calling room creation again.

This is the handler that prevents users from being stuck after Railway or the
host restarts the bot.

## Permissions

Voice room permissions are built by:

```text
src/modules/tempvc/utils/room-permissions.js
```

Rules:

- Existing category overwrites are copied.
- Locked rooms deny `Connect` to everyone.
- Hidden rooms deny `ViewChannel` to everyone.
- Private chat denies `SendMessages` to everyone.
- Owner and co-owners get manage-level room access.
- Trusted users/roles can view/connect/speak.
- Banned users/roles are denied view/connect/speak.
- Bot gets the permissions needed to manage the room.

Linked text channels:

- Everyone is denied view.
- Owner, co-owners, trusted users, trusted roles, and participants get access.
- Bot gets manage access.

## Panel System

Panel utility file:

```text
src/modules/tempvc/utils/panel.js
```

Current design rule:

- The image is fixed to `src/assets/mainpanal.png`.
- Panel Design Mode is removed.
- User-provided panel image URLs are not supported.

The panel still allows text and emoji customization:

- title
- description
- color
- author name/icon
- footer text/icon
- button emojis

Button order:

| Row | Buttons                                      |
| --- | -------------------------------------------- |
| 1   | Rename, Limit, Privacy, Trust, Untrust       |
| 2   | Ban, Unban, Invite, Kick, Cancel/Delete Room |
| 3   | Claim, Transfer, Lock, Clear Chat            |

## Invite Privacy

`invite()`:

- Adds the target to trusted and invited lists.
- Checks whether the target blocked all invites.
- Checks whether the target blocked this inviter.
- Applies a per-inviter/target cooldown.
- Tries to DM an invite payload.
- Reports blocked, cooldown, failed DM, or success back to the caller.

DM block actions:

- `btn_dm_block_inviter_<inviterId>`
- `btn_dm_block_invites`

Stored in:

```text
TempVoicePreference.blockAllInvites
TempVoicePreference.blockedInviterIds
```

## Claim Behavior

Slash command:

```text
/claim
```

Panel button:

```text
btn_claim
```

Rules:

- User must be in a managed temporary room.
- If the current owner is absent, the caller can claim.
- If the current owner is present, only staff/admin can get a force-confirm
  prompt.
- Claim updates owner ID, clears the claimer from co-owner list, and reapplies
  permissions.

## Camera Room

A guild can mark one permanent voice channel as a camera room with `/camera channel:`.

- Members in that room with `selfVideo` false get a DM at once and a single grace window
  (`cameraGraceSeconds`, default 60) before they are disconnected.
- When that DM cannot be delivered, the same warning is posted in the room with a mention
  of the member.
- Opening the camera cancels the window, and switching the camera off again while inside
  starts a fresh window from that moment.
- Pending windows are stored in `CameraGatePending` with an absolute `deadlineAt`, so a
  restart resumes the remaining time instead of starting over.
- Messages are plain text from `camera.dm_warn` and `camera.dm_kick`. A failed DM falls back
  to `camera.mention` and `camera.mention_kick` in the room, and the removal still happens.
- The service lives in `src/modules/tempvc/services/camera-gate.service.js` and is wired
  through `src/modules/tempvc/events/voice-state-camera.js`, which listens on its own
  `voiceStateUpdate` because `handleVoiceStateUpdate` ignores updates where the channel
  did not change.

## Common Failure Points

- Bot lacks Manage Channels or Move Members.
- Bot role is too low in role hierarchy.
- Category or creator channel was deleted.
- User is no longer in the creator channel when creation runs.
- Room record exists but channel was manually deleted.
- Discord rate limits channel renames.
- `channelId` is null in voice events. The repository now guards null room
  lookups and the service normalizes channel IDs.

## How To Validate

Read-only:

```powershell
npm run start:check
npm test -- tests/temp-voice-hardening.test.js
npm test -- tests/temp-voice-recovery.test.js
```

Full suite:

```powershell
npm test
```

Manual Discord check:

1. Run `/setup`.
2. Join Join-to-Create.
3. Confirm a room is created and you are moved.
4. Use panel Claim, Lock, Invite, and Clear Chat.
5. Leave the room and confirm it is deleted.
6. Restart the bot while a user is in Join-to-Create and confirm recovery moves
   them into a room.

## AI Agent Notes

- Start with `src/modules/tempvc/services/temp-voice.service.js`.
- For button behavior, read `panel.js` first to map IDs, then the legacy handler.
- Keep room state changes going through `TempVoiceService` and
  `TempVoiceRepository`.
- Do not reintroduce Panel Design Mode or external image URL panel flow unless
  explicitly requested.
