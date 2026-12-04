# DOT MIND Project Status

The application is an actively developed local knowledge workspace. Do not treat this milestone as complete.

## Working and exercised

- React/Tiptap visual editor and Markdown/Preview modes.
- Local Express kernel, SQLite/FTS5 index, and Electron shell.
- Markdown vault reconciliation, external-change polling, persistent conflict resolution, and compare-before-write saves.
- Backup integrity verification and non-destructive rollback that preserves displaced vault data.
- Fedora AppImage build and local kernel launch smoke test.

## Incomplete or unverified

- SQLite is still required by some workflows; Markdown-only operation is not complete.
- Full repeated save/reopen testing for every rich-text extension is not complete.
- DEB/RPM/Pacman packaging is blocked until an approved project homepage is configured.
- Windows installer build and all Windows runtime checks are outstanding.
- Package-manager install/upgrade/uninstall flows are unverified.
- No update source is configured, so update notifications are not shipped.

See [TESTING.md](./TESTING.md) for commands, results, and exact platform status.
