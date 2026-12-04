# DOT MIND Reliability and Security Review

## Scope and limits

This is a focused code and reliability review, not an independent penetration test. The app was exercised on Fedora/Linux with temporary vaults. Windows behavior and package-manager installation flows were not tested.

## Findings

- **Local server exposure:** Express binds to `127.0.0.1`, not all interfaces. State-changing API calls reject unapproved browser origins. There is no authentication for other processes running as the same local user; do not expose the port through a proxy or bind it to a LAN address.
- **Filesystem boundaries:** Web-mode storage paths are checked against the application data root after resolving existing symlinks. Note paths reject traversal and symlink components. Desktop mode intentionally permits the user-selected local mother folder.
- **External browser:** Fetches are user initiated, bounded by response size and timeout, and revalidate redirect destinations against private-address restrictions. This is not a substitute for a full SSRF penetration test.
- **Concurrency and recovery:** Stale note writes are rejected, conflicts are persisted, atomic writes use compare-before-write, and rollback restores verified snapshots while preserving displaced vault contents.
- **Persistence:** SQLite is still required by some features. Markdown-only rebuild is partial, so deleting the database is unsafe.
- **Dependency audit:** `npm install` reported 9 dependency advisories (6 moderate, 3 high). They were not automatically fixed; a dependency-by-dependency review remains outstanding.

## Verified checks

The current automated tests include path traversal and symlink escapes, interrupted writes, stale saves, conflict retention, external Markdown reconciliation, backup tamper detection, and a real temporary-database rollback. See [TESTING.md](./TESTING.md) for the current test and packaging results.
