import { getSystemDocId } from '../shared/types.ts';
import type { DotMindDatabase } from './db.ts';

export const SYSTEM_DOC_TITLE = 'DOT MIND Documentation';
export const SYSTEM_DOC_VERSION = '2.1.0';

export const SYSTEM_DOC_CONTENT = `# DOT MIND Guide

> Built-in reference for the current application. It is not a promise that unfinished migration or packaging work is complete.

DOT MIND is a local workspace for visual Markdown editing, note organization, graph views, projects, and document tools. The desktop app and local server run on your machine; no AI provider, API key, account, cloud service, or updater source is required.

## Writing and organizing

- Use **Visual** for the rich-text editor. Markdown syntax is available through the explicit Markdown mode; Preview shows the rendered result.
- Create notes and folders in the selected vault. Wiki-links such as \`[[Note Title]]\` connect notes and appear as backlinks.
- The Context Inspector shows links, note properties, and saved history.
- Graph and 3D Brain views visualize notes and relationships; Projects groups related work.
- The Browser view can fetch webpages only when requested. Imported files and attachments remain local to the configured data folders.

## Markdown vaults and data safety

Markdown files and attachments are synchronized with the vault and can be re-indexed. External Markdown changes are watched while the application is open. If a file changes while DotMind also has unsaved edits, DotMind records a conflict instead of silently choosing either version.

SQLite still supports application workflows that are not fully rebuilt from Markdown. Keep the existing database and make backups; do not treat the current migration as a completed replacement for SQLite. Migration rollback restores the backed-up database, storage configuration, and vault tree while retaining the displaced newer tree beside it as a \`.pre-rollback-*\` copy.

## Local access and privacy

- The local kernel binds to \`127.0.0.1\`; it is not intended to be exposed as a network server and has no authentication for other local processes.
- In web mode, storage paths are constrained to the application data root. Desktop mode allows selecting a local mother folder.
- DotMind does not contact a release service for updates because none is configured.

## Run from source

Use Node.js 22.5 or newer:

\`\`\`bash
npm install
npm run build
npm run dev
\`\`\`

Open \`http://127.0.0.1:3000\`. For the Electron desktop app, run \`npm run desktop:start\`. See the repository's INSTALL.md and TESTING.md for verified commands and current platform limitations.
`;

/**
 * Guarantees that the built-in gold DOT MIND Documentation note exists
 * inside the specified vault and stays upgraded to the latest SYSTEM_DOC_VERSION.
 * Never marked as demo seed data.
 */
export function ensureSystemDocumentationNode(
  store: DotMindDatabase,
  vaultId = 'vault_local_primary',
): void {
  const vaults = store.listVaults();
  if (!vaults.some((v) => v.id === vaultId)) return;

  const docId = getSystemDocId(vaultId);
  const existing = store.getNode(docId);

  if (!existing) {
    store.createNode({
      id: docId,
      vaultId,
      folderId: null,
      type: 'Document',
      title: SYSTEM_DOC_TITLE,
      content: SYSTEM_DOC_CONTENT,
      memoryDimension: 'semantic',
      region: 'prefrontal',
      regionAuto: false,
      tags: ['documentation', 'guide', 'built-in'],
      metadata: {
        isSystemDoc: true,
        accentColor: 'gold',
        builtInVersion: SYSTEM_DOC_VERSION,
      },
      origin: 'system:dotmind-docs',
      author: 'DOT MIND System',
      verificationStatus: 'verified',
      isPinned: true,
      isFavorite: true,
      isDemo: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    return;
  }

  const needsUpgrade = existing.metadata?.builtInVersion !== SYSTEM_DOC_VERSION;
  const needsLockRepair =
    existing.archivedAt !== null ||
    !existing.isPinned ||
    !existing.isFavorite ||
    existing.metadata?.isSystemDoc !== true ||
    existing.metadata?.accentColor !== 'gold';

  if (needsUpgrade || needsLockRepair) {
    store.db
      .prepare('UPDATE nodes SET archived_at = NULL, is_demo = 0, is_pinned = 1, is_favorite = 1 WHERE id = ?')
      .run(docId);
    store.updateNode(docId, {
      ...(needsUpgrade ? { title: SYSTEM_DOC_TITLE, content: SYSTEM_DOC_CONTENT } : {}),
      isPinned: true,
      isFavorite: true,
      metadata: {
        ...existing.metadata,
        isSystemDoc: true,
        accentColor: 'gold',
        builtInVersion: SYSTEM_DOC_VERSION,
      },
      editedBy: 'DOT MIND Documentation Update',
    });
  }
}
