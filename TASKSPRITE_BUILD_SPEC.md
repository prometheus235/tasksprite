# TaskSprite — GitHub Copilot Build Instructions

## How to use this file

1. Create a new folder named `tasksprite` for the project.
2. Open that folder in your GitHub Copilot desktop app.
3. Add this file to the project root as `TASKSPRITE_BUILD_SPEC.md`.
4. Ask Copilot Agent to read the entire specification and implement **Phase 1 only**.
5. Let it inspect the environment and existing files before changing anything. Review its plan, then allow it to proceed.

Your local Ollama model is the **development assistant** through GitHub Copilot. Do not add Ollama or any LLM integration to the finished TaskSprite application.

---

# 1. Product overview

Build **TaskSprite**, a local-first productivity tracker with customizable desktop notifications. When a task becomes due or overdue, the application should notify the user. Users can choose the small image/sticker associated with each notification event.

Example:

- Task: Prepare customer follow-up email
- Due: 3:00 PM
- At 3:05 PM, if still incomplete: show an overdue notification with the user's selected sticker.
- Users can open an administration/settings area to associate different stickers and message templates with different notification events.

The application must work without internet access or cloud services after installation.

# 2. Core product principles

- Local-first, single-user installation by default.
- No account, cloud sync, hosted backend, or external API.
- No SQL database requirement.
- Persist application data locally using IndexedDB, preferably through Dexie.js.
- Store uploaded sticker/image blobs in IndexedDB; store metadata and associations as records.
- Do not use JavaScript in-memory state as the only persistence layer.
- Do not integrate Ollama, an LLM, or AI features into the shipped application.
- The app must work without GitHub Copilot or Ollama being installed.
- Keep browser development and future desktop packaging on a shared codebase.
- Do not claim notifications can fire after a browser is closed. Browser notifications are only dependable while the web app and its scheduler are active. Native desktop notifications and background lifecycle support will be addressed in the Tauri phase.
- Do not add unnecessary libraries or infrastructure.

# 3. Preferred technology

## Phase 1 web application

- React
- TypeScript
- Vite
- Tailwind CSS
- Lucide React for icons
- Dexie.js for IndexedDB
- date-fns for date/time utilities
- React Router only if routing is genuinely needed

## Later desktop phase

- Tauri 2
- Native OS notification capability
- A carefully designed background scheduling/lifecycle approach

Do not add Tauri during Phase 1. First make the web application work reliably at localhost.

# 4. User experience and visual direction

Build a polished, modern productivity interface.

- Professional, uncluttered dashboard.
- Friendly visual personality, with playful stickers mainly appearing in notifications and the sticker administration area.
- Responsive layout.
- Light, dark, and system theme options.
- Clear visual hierarchy, accessible contrast, keyboard-friendly controls, useful empty states, and loading/error feedback.
- Avoid excessive gradients, decorative clutter, and oversized cards.
- Use consistent spacing, typography, buttons, inputs, badges, and modal patterns.

Suggested primary navigation:

1. Dashboard
2. My Tasks
3. Notifications
4. Sticker Library
5. Settings

The notification and sticker areas may initially be basic placeholders in Phase 1, but establish clean navigation and component boundaries for them.

# 5. Phase 1 — Build the functional foundation

Implement only the following in the first delivery.

## Dashboard

Show:

- Tasks due today.
- Pending tasks.
- In-progress tasks.
- Completed tasks.
- Overdue tasks.
- Completion percentage for the selected day or period.
- A list of upcoming tasks.
- A quick-add task interaction.

Dashboard values must come from the persisted task data, not hardcoded demo numbers.

## Task management

Users must be able to:

- Create a task.
- Edit a task.
- Delete a task, with confirmation.
- Mark a task complete.
- Reopen a completed task.
- Change task status.
- Search tasks.
- Filter by status, category, priority, and date.
- Sort by due date, priority, or creation date.

Task fields:

- `id`
- `title` (required)
- `description` (optional)
- `categoryId` (optional)
- `priority`: low, medium, high, urgent
- `status`: pending, in_progress, completed
- `dueAt` (optional date/time, stored consistently)
- `createdAt`
- `updatedAt`
- `completedAt` (optional)

Do not store `overdue` as a permanent status that can become stale. Derive overdue state from the task's due date/time and whether it is completed. A task is overdue when its due time has passed and it is not completed.

## Categories

Provide a few editable default categories:

- Work
- Personal
- Learning
- General

Users should be able to create, rename, and delete categories. When deleting a category, handle associated tasks safely (for example, move them to General or uncategorized after confirmation).

## Settings

Include:

- Theme: light, dark, system.
- Time display preference if useful.
- Basic data management section.
- A clear indication that data is stored locally in this browser/device.

## Persistence

Use Dexie.js with a versioned database schema.

Suggested stores:

- `tasks`
- `categories`
- `notificationRules`
- `stickers`
- `notificationHistory`
- `settings`

For Phase 1, implement and use tasks, categories, and settings. Define the future stores only if doing so is useful and does not create unused complexity.

All task and category changes must persist across reloads and browser restarts. Add sensible database initialization and error handling.

# 6. Future phases — Do not implement yet

Keep the architecture ready for these features, but do not build them in Phase 1.

## Phase 2 — Notification engine

Notification events:

- Task due soon.
- Task overdue.
- Task completed.
- Task missed or significantly overdue.
- Daily summary.
- Task rescheduled.

Users should eventually configure each event with:

- Enabled/disabled.
- Notification title.
- Notification message template.
- Selected sticker.
- Sound preference.
- Repeat/escalation interval where appropriate.

Use deterministic application logic for scheduling. Notifications must not depend on an LLM.

For browser development, use the Notifications API only while the app is active and permissions are granted. Explain browser limitations in the UI or documentation. Do not pretend a closed browser can reliably run the scheduler.

## Phase 3 — Sticker library and administration

Users should eventually be able to:

- Upload PNG, JPG, JPEG, WebP, and GIF stickers.
- Preview stickers.
- Rename and delete stickers.
- Associate a sticker with each notification event.
- Preview the resulting notification.
- Use different stickers for different notification rules.
- Store sticker blobs locally in IndexedDB.
- Validate file type and reasonable file size.
- Avoid relying on remote image URLs.

A notification configuration should reference a sticker by ID, not duplicate the image data.

## Phase 4 — Tauri desktop application

Package the shared React application with Tauri 2.

Goals:

- Native notifications on supported operating systems.
- App can remain running when its main window is hidden or closed, subject to a deliberate tray/background design.
- Clear quit behaviour: quitting the app stops notifications.
- Startup and permission handling.
- macOS and Windows packaging.
- Test sticker presentation on both operating systems. Native notification image support varies; if a platform cannot show a custom image in the notification itself, provide a small in-app desktop popup as a fallback.
- Do not assume browser notification behaviour is equivalent to native desktop behaviour.

## Phase 5 — Public GitHub release and distribution

Only after Phases 1–4 are complete and the application passes final QA:

- Prepare a professional public GitHub repository.
- Write comprehensive README and installation documentation.
- Include application screenshots and demonstrations.
- Review dependencies, licensing, secrets, and repository history.
- Select an appropriate open-source license only after owner approval.
- Publish a versioned GitHub release.
- Attach Windows and macOS installers where supported.

This is a future milestone only. Do not create a GitHub remote, publish code, change repository visibility, or perform release actions before explicit authorization. Keep the current development workflow unchanged until then.

# 7. Architecture and code quality

Use a maintainable structure similar to:

```text
tasksprite/
├── public/
├── src/
│   ├── app/
│   ├── components/
│   │   ├── layout/
│   │   ├── dashboard/
│   │   ├── tasks/
│   │   └── ui/
│   ├── pages/
│   ├── database/
│   │   ├── db.ts
│   │   └── repositories/
│   ├── services/
│   ├── hooks/
│   ├── types/
│   ├── utils/
│   ├── styles/
│   ├── App.tsx
│   └── main.tsx
├── TASKSPRITE_BUILD_SPEC.md
├── package.json
└── README.md
```

Adjust the structure if there is a clear technical reason, but keep responsibilities separated.

Rules:

- Keep database access out of presentational components.
- Use typed models and service/repository functions.
- Keep date/time handling consistent and account for the user's local timezone.
- Avoid giant components and giant files.
- Avoid `any` unless there is a documented reason.
- Handle empty, invalid, and failed states.
- Do not add authentication.
- Do not add a server merely to access local data.
- Do not introduce Docker or cloud infrastructure.
- Do not add features outside the current phase without asking.

# 8. Testing and acceptance criteria for Phase 1

Before declaring Phase 1 complete, verify:

1. The project installs and starts using documented commands.
2. The app opens at localhost.
3. A task can be created, edited, completed, reopened, and deleted.
4. Task data survives a full page reload and browser restart.
5. Categories can be created and edited.
6. Dashboard counts update when tasks change.
7. Overdue tasks are derived correctly from due date/time and completion state.
8. Search, filters, and sorting work.
9. Theme selection persists.
10. No Ollama or external service is required to run the app.
11. TypeScript checks and production build pass.
12. No fake notification behaviour is presented as working functionality.

Add useful tests for date/overdue calculations and core data operations if the project setup supports them.

# 9. Required Copilot workflow

Work in small, reviewable steps.

First:

1. Inspect the current folder and environment.
2. Report the proposed implementation plan and folder structure.
3. Identify any missing prerequisites.
4. Wait for approval before making broad changes.

Then implement Phase 1 in this order:

1. Project setup and design tokens.
2. TypeScript data models.
3. Dexie database and repository/service layer.
4. Application layout and navigation.
5. Task creation and task list.
6. Task editing, completion, deletion, search, filters, and sorting.
7. Dashboard calculations and views.
8. Categories.
9. Settings and theme persistence.
10. Tests, build verification, and README.

After each major step:

- Run the relevant checks.
- Fix errors before proceeding.
- Summarize files changed and decisions made.
- Do not silently skip failed checks.

At the end, provide:

- Exact commands to run the app.
- Features implemented.
- Tests/build results.
- Known limitations.
- Recommended next step for Phase 2.

**Start by inspecting the project and presenting the plan. Implement Phase 1 only after the plan is approved.**
