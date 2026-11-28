# Architecture — v0.9.0

The application is a Node.js modular monolith with a static Arabic RTL PWA. `server.js` exposes owner-authenticated APIs for dashboard data, executive chat, tasks, project portfolio, memory, documents, audit, backup/restore, and health. `agents.js` contains an OpenAI-compatible model gateway, CEO and ten specialist agents, keyword-based organizational knowledge retrieval, and a persisted task worker. `core.js` owns company definitions and persistence.

Railway PostgreSQL stores the current office state in one JSONB row. The task queue is persisted as task records (`queued` + `runRequested`) and processed by one in-process worker. Pending jobs survive process restarts; stale `running` jobs are re-queued after a recovery threshold. This is a single-replica design and is not a distributed queue: run one app replica until a distributed lock/queue is introduced.

Knowledge retrieval ranks memory and document text by keyword overlap and injects the most relevant excerpts into agent context. It is not vector/embedding retrieval and does not guarantee semantic recall. Owner feedback is saved as an explicitly approved memory entry.

Backup restore validates the snapshot shape and requires a typed confirmation. It restores operational collections while preserving the current owner accounts, sessions, and connection settings. External integrations are not connected; email, calendar, and GitHub adapters require provider-specific OAuth/token setup and scoped approvals.
