# Testing

The project uses Vitest.

Run all tests:

```powershell
npm test
```

Watch mode:

```powershell
npm run test:watch
```

## Current Test Areas

| File                                      | Covers                                              |
| ----------------------------------------- | --------------------------------------------------- |
| `tests/env.test.js`                       | Environment validation.                             |
| `tests/custom-id.test.js`                 | Component custom ID building/parsing.               |
| `tests/executor.test.js`                  | Interaction execution and acknowledgement behavior. |
| `tests/policies.test.js`                  | Command policy enforcement.                         |
| `tests/handler-validation.test.js`        | Handler export contracts.                           |
| `tests/module-discovery.test.js`          | Module discovery and validation.                    |
| `tests/guild-settings-repository.test.js` | Guild settings repository behavior.                 |
| `tests/dev-alerts.test.js`                | Developer alert behavior.                           |
| `tests/logger.test.js`                    | Logger setup behavior.                              |
| `tests/panel.test.js`                     | TempVC panel utilities.                             |
| `tests/temp-voice-hardening.test.js`      | TempVC safety/hardening behavior.                   |
| `tests/temp-voice-recovery.test.js`       | TempVC recovery behavior.                           |
| `tests/camera-gate.test.js`               | Camera gate state machine and service behavior.     |

## Good Tests To Add

- New command metadata and execution behavior.
- New service behavior with mocked Discord objects.
- Repository null guards.
- Recovery behavior for restart-sensitive TempVC changes.
- Developer alert behavior for new error paths.

## AI Agent Notes

- Prefer focused tests over live Discord/database tests.
- Do not require real credentials in default tests.
- For TempVC voice-state bugs, add or update recovery/hardening tests.
