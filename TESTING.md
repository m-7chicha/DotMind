# Testing and Release Status

## Reproducible checks

Run these from the project root:

```bash
npm test
npm run lint
npm run build
```

Latest run: `npm test` passed **25/25** tests (0 failures, 0 skips); `npm run lint` passed; `npm run build` passed.

`npm test` uses Node's built-in test runner with temporary databases/vaults. The current suite covers SQLite indexing and versioning, Markdown serialization and rebuild, backlinks/search/frontmatter/attachments, external file creation/edit/move/delete, conflict retention, interrupted writes, WYSIWYG Markdown conversion, backup integrity, migration rollback, path traversal, and symlink boundaries.

## End-to-end scenarios verified in this environment

- On a temporary vault, external Markdown create/edit/move/delete operations were reconciled into the index; deletion left recoverable data.
- A stale simultaneous save was rejected without replacing the external version; Keep Both retained a second file.
- A browser page with a note already open reflected a subsequent external Markdown edit without restarting the app.
- Backup restore was exercised against a real temporary SQLite database and vault tree. The snapshot was integrity-checked; post-backup vault files were retained in a `.pre-rollback-*` sibling while the original snapshot was restored.
- The final Linux AppImage was built and launched against a temporary data directory; its packaged kernel returned `{"status":"ok","sqliteIntegrity":{"ok":true,"detail":"ok"}}` from `/api/health`.
- Fedora built the DEB, RPM, and Pacman packages after installing `libxcrypt-compat` and `bsdtar`. The DEB control/data archives and Pacman metadata were inspected; the RPM header/payload SHA-256 digests passed, and an RPM transaction dry-run passed with signature checks bypassed because the package is unsigned.
- A Windows x64 portable `.exe` was built and identified as a PE executable. It was not run. The NSIS installer build stopped with `spawn wine ENOENT`; no native Windows environment is available here.
- Local server binding, cross-origin state-changing request rejection, and note-path traversal were tested. Webpage response bounds and private-address filtering were inspected in code, not independently fuzzed. This is not a full penetration test.

## Release status and limitations

- **GitHub Releases:** the prerelease [v0.1.0](https://github.com/m-7chicha/DotMind/releases/tag/v0.1.0) contains the AppImage, DEB, RPM, Pacman package, and Windows portable executable.
- **AppImage:** built and launched successfully on Fedora with isolated temporary data. No package install/upgrade/uninstall flow applies to the portable image.
- **DEB:** built and archive-inspected. Installation, upgrade, uninstall, and launch from a DEB installation were not tested.
- **RPM:** built; header and payload digests passed and a dry-run transaction passed with `--nosignature --nodeps`. It is unsigned. Actual install, launch, upgrade, and uninstall were not tested.
- **Pacman:** built and archive-inspected. No Pacman package-manager installation or lifecycle test was run.
- **Windows portable:** built on Fedora and identified as a PE executable, but not run. The Wine installation stalled before installing any packages, so the NSIS installer was not built. No Windows-native build or test was performed.
- **Migration/source of truth:** SQLite remains required by some application workflows. Markdown-only rebuild is not yet a complete replacement for the database; preserve existing databases and attachments.
- **WYSIWYG:** automated bridge tests cover headings, emphasis, lists, task lists, tables, links, and wikilinks. Full repeated save/reopen coverage for every editor extension is not verified.
- **Recovery and conflicts:** interrupted-temp-file recovery and API conflict retention were tested. A real application process crash and the conflict-resolution modal's full browser workflow were not exercised.
- **Attachments:** rebuild tests confirm attachment files remain discoverable, but full attachment association, editor access, and repeated external-change lifecycle are not verified.
- **Upgrade/uninstall:** no package-manager installation, upgrade, or uninstall flow has been tested.
- **Updates:** no update source is configured; the updater dependency was removed and no update notification is shipped.
- **Signing:** the generated RPM is unsigned; no signing key or Windows code-signing certificate is configured.
- **Dependency advisories:** `npm install` reported 9 advisories (6 moderate, 3 high); no blanket or forced dependency upgrade was applied.

Warnings observed during builds: Vite reports a future `configLoader: 'native'` compatibility warning and a large renderer chunk. Node also reports `node:sqlite` as experimental. These warnings did not fail the verified build.
