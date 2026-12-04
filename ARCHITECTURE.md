# DOT MIND Architecture (Current)

## Runtime

- React 19, TypeScript, Vite, and Tiptap provide the workspace and visual editor.
- Express hosts the local API and watches configured Markdown vaults.
- Electron launches the built server bundle in the main process and hosts the UI in a sandboxed renderer.
- Node.js `node:sqlite` provides the current application database and FTS5 index.

## Persistence boundary

Vault Markdown files and attachments are synchronized with the local database and can rebuild part of the index. SQLite is still required by some application workflows; Markdown-only operation is not complete. Migration previews are non-destructive, backups include a database snapshot, storage configuration, and available vault trees, and rollback retains the displaced tree beside the restored one.

## Local security boundary

The server binds to `127.0.0.1`. It rejects disallowed cross-origin state-changing API requests, applies path containment checks in web mode (including existing symlinks), and validates note paths and external browser redirects. The local API has no authentication against other processes running as the same user and must not be exposed as a network service.

## Optional services

No AI/DAS provider integration, API key, account, cloud service, or update source is part of the current application. Update notifications are absent until a release source is deliberately configured.

For verified behavior and remaining gaps, see [TESTING.md](./TESTING.md).
