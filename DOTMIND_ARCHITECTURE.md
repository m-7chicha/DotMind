# DOT MIND Architecture Status

The Markdown-first design remains the intended data model, but it is not yet a complete runtime invariant: current application workflows still depend on SQLite. Markdown synchronization, external-change watching, conflict preservation, vault backup, and partial index rebuilding are implemented; full Markdown-only operation is not.

The current React/Tiptap frontend communicates with an Express kernel bound to `127.0.0.1`. SQLite with FTS5 remains active. Electron packages the renderer and a compiled local server bundle. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the current component boundaries and [TESTING.md](./TESTING.md) for verified scenarios and release blockers.

No AI/DAS UI, provider routes, updater source, account, or cloud dependency is required by the current application. Legacy database tables and records are retained for non-destructive compatibility.
