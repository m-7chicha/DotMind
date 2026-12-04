# DOT MIND Markdown Migration Status

## Current status

The SQLite-to-Markdown transition is **not complete**. Markdown vault files and attachments synchronize with the app and support partial index rebuilding, but other workflows still depend on SQLite. Keep existing databases and backups.

## Safety currently implemented

- Preview reports create/skip/conflict outcomes without writing note files.
- Migration stops on existing-file conflicts rather than overwriting either side.
- A backup contains a SQLite `VACUUM INTO` snapshot, storage configuration when present, existing vault trees, and a SHA-256 manifest.
- SQLite integrity is checked before migration and rollback.
- Rollback verifies the manifest, restores the database/configuration/vault snapshot, and moves any post-backup vault tree to a `.pre-rollback-*` sibling instead of deleting it.

## Verified temporary-vault test

The automated migration test creates a real temporary SQLite database and vault, checks backup hashes, verifies that a tampered backup is rejected, executes a migration, adds post-backup data, restores the snapshot, checks SQLite integrity, and confirms the displaced newer tree remains recoverable.

This test does not certify every existing-user vault layout or prove that every application feature can be rebuilt from Markdown. See [TESTING.md](./TESTING.md).
