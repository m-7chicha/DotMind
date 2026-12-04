# DOT MIND Release Readiness

## Release principles

- Keep notes and attachments local; do not require AI keys, accounts, cloud services, recurring costs, GitHub, or CI.
- Do not publish or distribute artifacts without explicit approval.
- Do not describe SQLite-to-Markdown migration as complete while application workflows still depend on SQLite.
- Do not announce Windows support until a Windows installer has been built and installed, launched, upgraded, and uninstalled on Windows.
- Add update notifications only after a release source is deliberately configured. No source is configured, so update checks are absent.

## Build commands

```bash
npm install
npm test
npm run lint
npm run build
npm run desktop:linux-appimage
npm run desktop:linux-deb
npm run desktop:linux-rpm
npm run desktop:linux-pacman
npm run desktop:win
```

Artifacts are written to `release/`. Build success is not proof of installation, upgrade, or uninstall behavior. Record the platform and runtime tests separately in [TESTING.md](./TESTING.md).

## Current blockers

- The DEB, RPM, and Pacman builds require an approved project homepage value in package metadata. No URL is configured, so those builds are blocked rather than assigned a placeholder.
- The Windows NSIS cross-build on Fedora requires Wine; Wine is not available in the tested environment. No Windows-native build or test has been performed.
- AppImage startup was smoke-tested locally, but install, upgrade, and uninstall behavior has not been tested.
- Markdown-only rebuild does not replace SQLite for all current features.

## Desktop security expectations

- Electron uses context isolation, no Node integration in the renderer, and a sandboxed renderer.
- The local kernel binds to `127.0.0.1`; it is not a network service and has no authentication for local processes.
- Storage path selection is confined to the app data root in web mode. Desktop mode permits the user-selected local mother folder.
- Test external file changes and conflict behavior against temporary vaults before any future distribution.
