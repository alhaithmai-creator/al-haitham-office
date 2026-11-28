# Architecture — v0.5.0

The application is a modular Node.js monolith with a static Arabic RTL PWA. `server.js` exposes owner-authenticated endpoints for dashboard data, executive chat, tasks, project portfolio, memory, audit, and health. `agents.js` contains the OpenAI-compatible model gateway and role-specific prompts for the CEO and ten specialist agents. `core.js` owns company definitions and persistence.

Railway PostgreSQL stores the current office state in a JSONB row. The state includes users, hashed session tokens with expirations, projects, tasks, messages, memory, and audit events. This is a practical foundation but is not a normalized relational schema. Local development uses a JSON file.

The project portfolio is now a first-class object. Tasks may reference a project. The latest owner-approved memory entries and active project summaries are included in the model context. Model output remains untrusted. Owner approval is required for consequential external actions; no external action adapters are installed yet.

The next architectural milestones are normalized tables, durable background jobs, file-backed organizational knowledge, semantic retrieval, integration adapters with scoped permissions, and operational monitoring.


Version 0.5.0 adds owner-managed text documents to the JSONB state and includes up to five bounded document excerpts in the shared agent context. The owner can export a Markdown operating report and a sanitized JSON snapshot. The snapshot excludes active sessions and password salts/hashes. No third-party OAuth adapters, semantic vector index, durable worker queue, or automated restore pipeline are implemented in this version.
