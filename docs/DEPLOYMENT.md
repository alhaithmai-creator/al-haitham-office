# Railway deployment — v0.9.0

1. Push repository contents to GitHub.
2. Deploy through the existing Railway service.
3. Attach Railway PostgreSQL and expose `DATABASE_URL` to the app.
4. Preserve owner and AI variables: `OWNER_EMAIL`, `OWNER_PASSWORD`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`.
5. Railway runs `npm start`; the server listens on injected `PORT`.
6. Run one application replica in this release because the background worker is process-local.
7. Verify `/health`, then sign in and run a small task. The task should move from queued to running and then completed/awaiting approval/failed.
8. Export a backup before testing restore. Restore requires the typed phrase `RESTORE AL HAITHAM AI OFFICE` unless the configured office name differs.

Never commit `.env`, API keys, passwords, or database snapshots. Keep Railway PostgreSQL backups enabled; the application JSON export is a manual recovery artifact, not a substitute for provider-level backups.
