# Railway deployment — v0.5.0

1. Push the repository contents to GitHub.
2. Deploy the repository as a Railway service.
3. Attach a Railway PostgreSQL service and expose its `DATABASE_URL` reference to the app service.
4. Set `NODE_ENV=production`, `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` (12+ characters), and the AI gateway variables `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` in Railway Variables.
5. Railway uses `npm start`; the server listens on the injected `PORT` value.
6. Generate a public domain for the app's listening port. Verify `/health` reports `status: ok` and `database: postgresql`.

Never commit `.env`, passwords, API keys, or database snapshots. Existing owner accounts are not reset by changing `OWNER_PASSWORD` after their first creation. The current persistence model is a single JSONB state row; plan backups before production data migration.


## New in 0.5.0
The owner dashboard now includes a text document library, executive Markdown report export, and a sanitized JSON backup download. The backup omits session tokens and password hashes/salts. It is a manual export, not an automated backup schedule.

After deployment, verify `/health`, sign in, open Documents, create a short test document, and download a report and backup. Configure AI gateway variables separately before testing CEO/employee model calls.
