# Build and Run DOT MIND

DOT MIND is a local Electron/React application with an Express kernel and a local SQLite index. It does not require an AI provider, API key, account, cloud service, or updater source.

## Requirements

- Node.js 22.5 or newer (the server uses `node:sqlite`).
- npm.
- For the packaged desktop app, a graphical session supported by Electron.

## Fedora: install dependencies, build, and run

From the project directory:

```bash
npm install
npm run build
```

Run the local web workspace:

```bash
npm run dev
```

Open `http://127.0.0.1:3000`. The development server binds to loopback only.

Run the Electron desktop app:

```bash
npm run desktop:start
```

The desktop command builds the renderer and packaged server bundle before starting Electron. By default, app data is stored in Electron's user-data directory; the mother storage folder can be selected in the app.

## Linux package build commands

```bash
npm run desktop:linux
```

For all current Linux targets on Fedora, install the small additional tools required by DEB and Pacman packaging:

```bash
sudo dnf install libxcrypt-compat bsdtar
```

See [TESTING.md](./TESTING.md) for build and runtime status. Building an artifact does not mean it has been tested through installation, upgrade, and uninstall.

## Windows

The Windows packaging target is `npm run desktop:win`. Building NSIS from Linux requires Wine; the current Fedora environment does not have it. A portable `.exe` can be built with `npm run build && npx electron-builder --win portable --config electron-builder.yml`, but a Linux cross-build is not Windows verification. Do not treat Windows as supported until an installer has been built and installed, launched, upgraded, and uninstalled on Windows.

## Local data paths

- `DOTMIND_DATA_DIR`: override the data/index directory.
- `DOTMIND_CONFIG_DIR`: override the storage configuration directory.
- `PORT`: override the local HTTP port (default `3000`).

SQLite remains part of the current application. Markdown-vault migration and rebuild behavior is still under active verification; do not delete an existing SQLite database based only on the migration preview.
