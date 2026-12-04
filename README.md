# DOT MIND

DOT MIND is a local-first Markdown knowledge workspace for creating linked notes, exploring backlinks and graphs, searching a personal vault, and editing documents visually. It includes a web workspace and an Electron desktop shell, with no required cloud account, AI provider, or recurring service.

**Maintainer:** [@m-7chicha](https://github.com/m-7chicha)

## Current status

- The application has a local Express kernel and SQLite index. Markdown vault files and attachments are synchronized and rebuildable in some workflows, but SQLite is still required by other features. Do not remove an existing database or treat Markdown-only operation as complete.
- External Markdown changes are watched and reflected in an open editor. Stale simultaneous saves are rejected and represented as conflicts rather than silently replacing either version.
- No built-in AI/DAS provider interface, required API key, account, cloud service, or update notification source is provided.
- The Linux AppImage has been built and smoke-tested in a Fedora environment. Other package and Windows status is recorded in [TESTING.md](./TESTING.md).

## Run on Fedora

Requirements: Node.js 22.5+ and npm.

```bash
npm install
npm run build
npm run dev
```

Open `http://127.0.0.1:3000`. To launch the Electron desktop app instead:

```bash
npm run desktop:start
```

More setup and platform details: [INSTALL.md](./INSTALL.md).

## Verification

```bash
npm test
npm run lint
npm run build
```

See [TESTING.md](./TESTING.md) for scenario coverage, known gaps, build results, and platform release status.
