# TaskSprite

TaskSprite is a local-first, single-user productivity tracker built with React, TypeScript, Vite, Tailwind CSS, and Dexie IndexedDB.

## Run locally

```bash
cd tasksprite
npm install
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`.

## Desktop app

Install Rust from https://rustup.rs. Windows also needs Microsoft C++ Build Tools (the "Desktop development with C++" workload). macOS needs `xcode-select --install`.

```bash
npm install
npm run desktop         # try it
npm run desktop:build   # make the installer, in src-tauri/target/release/bundle
```

Reminders open in a large always-on-top popup with the sticker. Closing the window keeps TaskSprite in the tray; **Quit** in the tray menu stops reminders. The tray menu can also start TaskSprite at login. The desktop app has its own data, so move yours with Export JSON and Import JSON.

## Checks

```bash
npm run typecheck
npm test
npm run lint
npm run build
npm run preview
```

## Data and privacy

- Tasks, categories, and settings are stored in IndexedDB in this browser/device.
- Due dates are stored as ISO 8601 UTC strings and displayed in the user's local timezone.
- Tasks without due dates are never overdue.
- Overdue task status is recalculated while the app is open.
- JSON export/import is available in Settings. Exports include tasks, categories, app preferences, and notification rules. Imports are validated and require confirmation before replacing existing data.
- Spreadsheet import is available from My Tasks. XLSX, XLS, and CSV files are processed locally in the browser.

## Spreadsheet import

Supported columns can use common names such as:

- Task title / Title / Task / Name
- Description / Details / Notes
- Category / Category name
- Priority
- Due date / Deadline
- Due time
- Status

For ambiguous date values such as `12/11/2026`, use `YYYY-MM-DD` or an unambiguous value such as `31/12/2026`. Excel date serial values and Excel date cells are supported. The import preview lets you map columns manually, validate rows, choose duplicate handling, and choose how unknown categories are handled.

## Notification engine

The Notifications area supports configurable local browser-notification rules for due-soon, overdue, completion, missed, daily summary, and rescheduled events. Notification occurrences and their delivery state are persisted locally, with retry, stale-processing recovery, deduplication, snooze, dismissal, and recent history.

Browser permission is requested only after the user selects **Enable notifications**. The scheduler checks deadlines while TaskSprite is open and reconciles missed events after the app is reopened. A browser cannot reliably run the scheduler after it is closed. Native background scheduling is planned for the future Tauri phase. Each rule can have a sticker, sound, quiet hours and snooze time, with a preview button.

## Sticker library

Upload up to 20 PNG, JPG, WebP or GIF stickers (2 MB each). They are stored in IndexedDB and included in JSON export. Some desktop systems do not show images in notifications, so TaskSprite also shows the sticker in an in-app popup. Custom sounds play only after you have clicked in the app since opening it; otherwise the system sound is used.

## Current limitations

The desktop installers are unsigned, so the system may warn before opening them.

## Spreadsheet import safety

TaskSprite uses the official SheetJS 0.20.3 distribution for local XLSX, XLS, and CSV parsing. Uploads are limited to 10 MB and 5,000 data rows; malformed, unsupported, or password-protected files are rejected. Spreadsheet contents are processed in the browser and are not uploaded.
