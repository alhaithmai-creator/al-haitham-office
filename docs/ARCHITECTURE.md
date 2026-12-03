# Architecture — v0.9.0

The application is a Node.js modular monolith with a static Arabic RTL PWA. `server.js` exposes owner-authenticated APIs for dashboard data, executive chat, tasks, project portfolio, memory, documents, audit, backup/restore, and health. `agents.js` contains an OpenAI-compatible model gateway, CEO and ten specialist agents, keyword-based organizational knowledge retrieval, and a persisted task worker. `core.js` owns company definitions and persistence.

Railway PostgreSQL stores the current office state in one JSONB row. The task queue is persisted as task records (`queued` + `runRequested`) and processed by one in-process worker. Pending jobs survive process restarts; stale `running` jobs are re-queued after a recovery threshold. This is a single-replica design and is not a distributed queue: run one app replica until a distributed lock/queue is introduced.

Knowledge retrieval ranks memory and document text by keyword overlap and injects the most relevant excerpts into agent context. It is not vector/embedding retrieval and does not guarantee semantic recall. Owner feedback is saved as an explicitly approved memory entry.

Backup restore validates the snapshot shape and requires a typed confirmation. It restores operational collections while preserving the current owner accounts, sessions, and connection settings. External integrations are not connected; email, calendar, and GitHub adapters require provider-specific OAuth/token setup and scoped approvals.

## v0.11 additions
- `src/schedules.js`: recurring employee jobs on the server (idempotent run keys, daily cap, deliverable saved as a dated document, colleague hand-off via `readsFrom`).
- `src/meetings.js`: real meetings (per-participant model contributions, CEO minutes + decisions + action items, minutes archived, action items become tasks that wait for the owner; weekly repeat; crash recovery).
- `src/business.js`: services catalog (client-facing only when active and tools confirmed), clients/CRM, opportunities, price quotes with an owner-approval state machine. Prices are entered by the owner only.
- `src/live.js`: live office state. Every state comes from a real task or meeting record.
- `public/app.js`: new pages (meetings, clients, quotes, services, schedules) and a dependency-free WebGL 3D office (labels, picking, camera controls, mobile auto-fit).
- Tests: `node --test` (36 unit/API tests). Browser flows were exercised with headless Chromium against the real server.

## v0.12 additions
- `src/ops.js`: notifications driven by real audit events (with per-type preferences and an unread badge), AI usage tracking (calls, failures, characters per provider / employee / kind, daily alert), and performance metrics computed only from task and meeting records. The CEO review is refused when data is too thin.
- `core.audit()` now supports listeners; `agents.askModel` reports every provider call through `hooks.onCall` and carries the employee/task context via `AsyncLocalStorage`.
- Not included on purpose: on-time metrics (no task deadlines exist yet) and a per-employee tool-permission matrix (there is nothing to enforce it against until real external tools are connected).
- Environment: `AI_DAILY_CALL_ALERT` (default 150), `SCHEDULE_DAILY_CAP` (default 6), `TZ_OFFSET_MIN` (default 180).

## v0.13 additions
- `src/profiles.js`: detailed job profiles for the ten employees, injected into every scheduled task.
- `src/snapshots.js`: real data snapshots (finance, performance, company) given to employees and to the CEO so reports rest on facts.
- `src/schedules.js`: ten staggered weekly schedules (one per employee), with hand-offs between colleagues; public-facing outputs wait in the approvals batch, internal ones do not.
- `src/autonomy.js`: master switch ("run the company"), CEO routine (daily brief, weekly planning, weekly report, monthly report), automatic schedule creation proposed by the CEO within hard limits, circuit breaker after repeated failures, and the weekly approvals batch with a ready-to-publish outbox.
- `public/app.js`: autonomy page, approvals batch page, schedule creation, and a rebuilt WebGL office: human figures that walk along aisles, sit, type and gesture; first-person walk-through; follow mode; mobile pad.
- Not implemented: automatic publishing to social platforms (needs connected accounts and API keys), web search for employees (needs a search API key), image/video generation.
- Tests: `node --test` (48). Browser flows were exercised with headless Chromium against the real server.
