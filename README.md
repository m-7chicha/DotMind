# DOT MIND

DOT MIND is a local-first knowledge workspace for writing Markdown notes, connecting them with links, and exploring them through search, backlinks, graph views, and a 3D brain visualization. It includes a visual editor, a local web workspace, and an Electron desktop shell.

**Maintainer:** [@m-7chicha](https://github.com/m-7chicha)

No AI provider, API key, account, cloud service, or subscription is required.

## What it does

- Write and edit notes in a visual editor; link notes with `[[Note Title]]`.
- Browse backlinks and relationships, search indexed notes, and explore graph views.
- Open a local Markdown vault and synchronize many external file changes while the app is running.
- Detect stale simultaneous edits and retain conflicts instead of silently replacing either version.
- Use the app locally through a browser or its Electron desktop shell.

## Downloads

**GitHub Releases:** [View available downloads](https://github.com/m-7chicha/DotMind/releases). The files built in this environment are local and are not public downloads yet.

| Platform/package | Current status |
| --- | --- |
| Linux AppImage (x86_64) | Built locally and launched successfully on Fedora against a temporary data directory; not published yet. |
| Linux DEB | Built locally; archive metadata and payload were inspected. Package installation and upgrade/uninstall were not tested. |
| Linux RPM | Built locally; payload/header digests and a dry-run transaction passed. It is unsigned; install/launch/uninstall were not tested. |
| Linux Pacman package | Built locally; archive and package metadata were inspected. Installation with Pacman was not tested. |
| Windows portable `.exe` | Built locally and identified as a Windows PE executable, but not run. It is not an NSIS installer. |
| Windows NSIS installer | Not built: the Linux build stopped because Wine is unavailable. No Windows-native build or test has been done. |

Only files attached to a GitHub release are public downloads. Other old or local files in a `release/` folder are not official downloads.

## Run from source

### Requirements

- Node.js 22.5 or newer (the server uses the built-in `node:sqlite` module).
- npm.
- A graphical desktop session to run the Electron app.

### Fedora/Linux: web workspace

```bash
git clone https://github.com/m-7chicha/DotMind.git
cd DotMind
npm install
npm run build
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The development server binds to loopback.

### Fedora/Linux: Electron desktop app

From the project directory, after installing dependencies:

```bash
npm run desktop:start
```

This builds the renderer and local server bundle, then starts Electron.

## Build packages yourself

Run these commands from the project directory:

```bash
npm run desktop:linux
```

On Fedora, DEB packaging needs the `libxcrypt-compat` package and Pacman packaging needs `bsdtar`:

```bash
sudo dnf install libxcrypt-compat bsdtar
```

The current build produced these local files:

```text
release/DOT MIND-0.1.0.AppImage
release/dot-mind_0.1.0_amd64.deb
release/dot-mind-0.1.0.x86_64.rpm
release/dot-mind-0.1.0.pacman
```

The AppImage has been launched successfully. The other Linux packages were built and their archives inspected, but their package-manager installation flows have not been verified.

The Windows packaging target is:

```bash
npm run desktop:win
```

On Fedora, this command currently fails during NSIS packaging because Wine is missing. A Windows portable executable was built separately with:

```bash
npm run build
npx electron-builder --win portable --config electron-builder.yml
```

It appears in `release/` but has not been run. Windows-native installation, launch, upgrade, and uninstall remain untested.

Building a package locally does not publish it. Package uploads are performed separately as GitHub Releases.

## Data, privacy, and recovery

- The local server binds to `127.0.0.1`; do not expose it on a network interface.
- `DOTMIND_DATA_DIR` and `DOTMIND_CONFIG_DIR` can override local data/config paths. `PORT` changes the default HTTP port (`3000`).
- Markdown vault files and attachments are synchronized and rebuildable in some workflows, but SQLite is still required by other features. **Do not delete an existing database or rely on Markdown-only operation as a complete replacement.**
- Keep backups of both the SQLite database and Markdown vault/attachments until the migration and recovery work is complete.
- Web-mode storage checks reject traversal and symlink escapes. Desktop mode uses the local folder selected by the user.

## Tests

Run the checks from the project directory:

```bash
npm test
npm run lint
npm run build
```

The latest recorded run passed **25/25 tests**, with lint and build passing. Coverage includes Markdown serialization/rebuild, backlinks and search, external file changes, conflict retention, interrupted writes, backup integrity, migration rollback, and path-boundary checks. See [TESTING.md](./TESTING.md) for exact results and unverified scenarios.

## Known limitations

- Markdown-only operation is incomplete; SQLite remains necessary for some application workflows.
- The complete conflict-resolution UI flow, real application process-crash recovery, full attachment lifecycle, and repeated rich-text save/reopen behavior are not fully verified.
- No Windows installer has been tested on Windows, and Linux package-manager install/upgrade/uninstall flows have not been tested.
- No automatic update source is configured.

## License

The package currently declares `UNLICENSED` and the repository has no license file. Public visibility does not grant permission to reuse or redistribute the code.

## More documentation

- [Installation and packaging details](./INSTALL.md)
- [Test and release status](./TESTING.md)
- [Architecture overview](./ARCHITECTURE.md)
