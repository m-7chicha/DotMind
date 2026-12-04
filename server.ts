import express from 'express';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { watch } from 'chokidar';
import { createServer as createViteServer } from 'vite';
import { DotMindDatabase } from './src/server/db.ts';
import { seedBigBrainDataset, seedDemoVaultIfEmpty } from './src/server/seed.ts';
import { ensureSystemDocumentationNode } from './src/server/systemDoc.ts';
import {
  createSafeSubdirectory,
  ensureVaultDirectory,
  getStorageConfigSnapshot,
  getVaultDiskPath,
  listSafeSubdirectories,
  updatePersistedStorageConfig,
} from './src/server/storageManager.ts';
import {
  getOpenConflicts,
  getIndexedHash,
  isDotMindWriteEcho,
  rememberIndexedHash,
  loadOpenConflicts,
  detectAndPreserveConflict,
  atomicWriteMarkdown,
  markDotMindWriteEcho,
  rebuildVaultIndex,
  reconcileVaultMarkdown,
  resolveConflict,
  serializeMarkdownDocument,
  sha256Content,
  writeMarkdownFile,
} from './src/server/markdownVault.ts';
import {
  createMigrationBackup,
  executeMarkdownMigration,
  previewMarkdownMigration,
  rollbackMarkdownMigration,
} from './src/server/vaultMigration.ts';
import {
  analyzeCsvContent,
  convertCsvToSpreadsheetXml,
  processUploadedDocument,
  rebuildDocumentFromSheets,
} from './src/server/fileProcessor.ts';
import {
  escapeHtml,
  isResponseFrameable,
  sanitizeHtmlForSandbox,
} from './src/server/browserSanitizer.ts';
import {
  isSystemDocNode,
  type RelationshipType,
  type SheetPreviewData,
} from './src/shared/types.ts';


function safeMarkdownName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled';
}

function resolveNodeMarkdownPath(
  store: DotMindDatabase,
  vaultId: string,
  node: { id: string; title: string; folderId: string | null; metadata: Record<string, unknown> },
): string {
  const vault = store.listVaults().find((item) => item.id === vaultId);
  if (!vault) throw new Error('Vault not found.');
  const vaultRoot = getVaultDiskPath(vault.name, vault.id);
  const dotmind =
    node.metadata?.dotmind &&
    typeof node.metadata.dotmind === 'object' &&
    !Array.isArray(node.metadata.dotmind)
      ? node.metadata.dotmind as Record<string, unknown>
      : null;
  let candidate: string;
  if (dotmind && typeof dotmind.path === 'string') {
    if (
      path.isAbsolute(dotmind.path) ||
      path.win32.isAbsolute(dotmind.path) ||
      dotmind.path.split(/[\\/]/).includes('..')
    ) {
      throw new Error('The note path in its metadata is not a safe vault-relative path.');
    }
    candidate = path.resolve(vaultRoot, dotmind.path);
  } else {
  const folderById = new Map(store.listFolders(vaultId).map((folder) => [folder.id, folder]));
  const parts: string[] = [];
  let current = node.folderId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const folder = folderById.get(current);
    if (!folder) break;
    parts.unshift(safeMarkdownName(folder.name));
    current = folder.parentId;
  }
    candidate = path.resolve(vaultRoot, ...parts, `${safeMarkdownName(node.title)}.md`);
  }
  const relative = path.relative(vaultRoot, candidate);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative) ||
    relative.split(path.sep)[0] === '.dotmind'
  ) {
    throw new Error('The note path must remain inside the vault and outside DotMind metadata.');
  }
  let current = vaultRoot;
  for (const part of relative.split(path.sep).slice(0, -1)) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error('Symbolic-link directories are not allowed in note paths.');
    }
  }
  if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) {
    throw new Error('Symbolic-link note files are not allowed.');
  }
  return candidate;
}

function serializeNodeFrontmatter(node: any, content: string): string {
  const dotmind =
    node.metadata?.dotmind &&
    typeof node.metadata.dotmind === 'object' &&
    !Array.isArray(node.metadata.dotmind)
      ? { ...node.metadata.dotmind }
      : {};
  dotmind.id = dotmind.id ?? node.id;
  return serializeMarkdownDocument({
    title: node.title,
    created: node.createdAt?.slice(0, 10),
    updated: new Date().toISOString().slice(0, 10),
    tags: node.tags,
    type: node.type,
    dotmind,
  }, content);
}

function publicConflict(conflict: ReturnType<typeof getOpenConflicts>[number]) {
  return {
    id: conflict.id,
    relativePath: conflict.relativePath,
    fileSha256: conflict.fileSha256,
    dotmindBufferSha256: conflict.dotmindBufferSha256,
    detectedAt: conflict.detectedAt,
    dotmindPreview: conflict.dotmindPreview,
    externalPreview: conflict.externalPreview,
    externalMissing: conflict.externalMissing,
  };
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 127) return true; // 127.0.0.0/8 loopback
    if (parts[0] === 10) return true; // 10.0.0.0/8 private
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return true; // 192.168.0.0/16
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local metadata
    if (parts[0] === 0) return true;
    return false;
  }
  if (!net.isIPv6(ip)) return false;
  const lower = ip.toLowerCase().split('%')[0];
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice('::ffff:'.length);
    if (net.isIPv4(tail)) return isPrivateOrLoopbackIp(tail);
    const mappedHex = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const high = Number.parseInt(mappedHex[1], 16);
      const low = Number.parseInt(mappedHex[2], 16);
      return isPrivateOrLoopbackIp(`${high >>> 8}.${high & 255}.${low >>> 8}.${low & 255}`);
    }
  }
  const embeddedIpv4 = lower.match(/::(?:[0-9a-f]{1,4}:)*(\d{1,3}(?:\.\d{1,3}){3})$/)?.[1];
  if (embeddedIpv4) return isPrivateOrLoopbackIp(embeddedIpv4);
  if (lower === '::1' || lower === '::') return true;
  const firstHextet = Number.parseInt(lower.split(':')[0] || '0', 16);
  return (firstHextet & 0xfe00) === 0xfc00 ||
    (firstHextet & 0xffc0) === 0xfe80 ||
    (firstHextet & 0xff00) === 0xff00;
}

async function validateExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '169.254.169.254'
  ) {
    throw new Error('Access to loopback or internal network hosts is blocked by browser isolation policy.');
  }
  if (net.isIP(hostname) && isPrivateOrLoopbackIp(hostname)) {
    throw new Error('Access to private or loopback IP addresses is blocked.');
  }
  const resolved = await dns.lookup(hostname, { all: true });
  for (const addr of resolved) {
    if (isPrivateOrLoopbackIp(addr.address)) {
      throw new Error('Resolved destination IP falls within a protected private or loopback range.');
    }
  }
  return parsed;
}

async function readLimitedResponseText(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel();
    throw new Error(`The webpage response exceeds the ${maxBytes}-byte limit.`);
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`The webpage response exceeds the ${maxBytes}-byte limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function startServer() {
  const app = express();
  const configuredPort = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
    throw new Error('PORT must be a valid TCP port between 1 and 65535.');
  }
  const PORT = configuredPort;

  app.use(express.json({ limit: '16mb' }));
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    const allowedOrigins = new Set([
      `http://127.0.0.1:${PORT}`,
      `http://localhost:${PORT}`,
    ]);
    if (origin && !allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'Cross-origin API requests are not allowed.' });
      return;
    }
    next();
  });

  const dataRoot = process.env.DOTMIND_DATA_DIR?.trim()
    ? path.resolve(process.env.DOTMIND_DATA_DIR.trim())
    : path.resolve(process.cwd(), 'data');
  const dbPath = path.join(dataRoot, 'dotmind.db');
  const store = new DotMindDatabase(dbPath);
  store.relocateOuterUniverseNodes();
  for (const v of store.listVaults()) {
    ensureSystemDocumentationNode(store, v.id);
    ensureVaultDirectory(v.name, v.id);
  }
  const activeVaultWatchRoots = store.listVaults().map((vault) =>
    getVaultDiskPath(vault.name, vault.id),
  );
  const vaultRevisions = new Map(store.listVaults().map((vault) => [vault.id, 0]));
  loadOpenConflicts(activeVaultWatchRoots);
  for (const root of activeVaultWatchRoots) {
    const vault = store.listVaults().find((item) => getVaultDiskPath(item.name, item.id) === root);
    if (vault) reconcileVaultMarkdown(store, vault.id, root);
    for (const document of rebuildVaultIndex(root).documents) {
      rememberIndexedHash(document.absolutePath, document.sha256);
    }
  }
  const vaultWatcher = watch(activeVaultWatchRoots, {
    ignoreInitial: true,
    ignored: (watchedPath) => watchedPath.split(path.sep).includes('.dotmind'),
    awaitWriteFinish: { stabilityThreshold: 300, pollInterval: 100 },
  });
  let reconciliationTimer: ReturnType<typeof setTimeout> | null = null;
  const reconcileWatchers = (watchedPath?: string) => {
    if (watchedPath && fs.existsSync(watchedPath) && /\.md$/i.test(watchedPath)) {
      const diskHash = crypto.createHash('sha256')
        .update(fs.readFileSync(watchedPath))
        .digest('hex');
      if (isDotMindWriteEcho(watchedPath, diskHash)) return;
    }
    if (reconciliationTimer) clearTimeout(reconciliationTimer);
    reconciliationTimer = setTimeout(() => {
      for (const vault of store.listVaults()) {
        try {
          const vaultRoot = getVaultDiskPath(vault.name, vault.id);
          reconcileVaultMarkdown(store, vault.id, vaultRoot);
          vaultRevisions.set(vault.id, (vaultRevisions.get(vault.id) ?? 0) + 1);
        } catch (error) {
          console.error(`Unable to reconcile Markdown vault "${vault.name}" (${vault.id}):`, error);
        }
      }
    }, 250);
  };
  vaultWatcher.on('add', reconcileWatchers);
  vaultWatcher.on('change', reconcileWatchers);
  vaultWatcher.on('unlink', reconcileWatchers);
  vaultWatcher.on('addDir', reconcileWatchers);
  vaultWatcher.on('unlinkDir', reconcileWatchers);
  vaultWatcher.on('error', (error) => console.error('Vault filesystem watcher error:', error));
  // Health & Kernel Status
  app.get('/api/health', async (_req, res) => {
    const integrity = store.getIntegrityStatus();
    res.json({
      status: 'ok',
      runtime: 'Node.js + SQLite FTS5 (Tauri-Portable Kernel)',
      sqliteIntegrity: integrity,
      nodeCount: store.countNodes(),
    });
  });

  // Complete workspace state snapshot
  app.get('/api/workspace', async (_req, res) => {
    res.json({
      vaults: store.listVaults(),
      folders: store.listFolders(),
      projects: store.listProjects(),
      nodes: store.listNodes(),
      relationships: store.listRelationships(),
      documents: store.listDocuments(),
      members: store.listProjectMembers(),
      conversations: store.listConversations(),
      bookmarks: store.listBookmarks(),
      neuralHealth: store.computeNeuralHealth(),
      vaultRevisions: Object.fromEntries(vaultRevisions),
      storageConfig: getStorageConfigSnapshot(store),
    });
  });

  // Mother Storage Directory Configuration & Safe Browser
  app.get('/api/storage/config', (_req, res) => {
    res.json({ storageConfig: getStorageConfigSnapshot(store) });
  });

  app.post('/api/storage/config', (req, res) => {
    try {
      const { motherDir, setupCompleted } = req.body ?? {};
      updatePersistedStorageConfig({
        motherDir: typeof motherDir === 'string' && motherDir.trim() ? motherDir.trim() : undefined,
        setupCompleted: typeof setupCompleted === 'boolean' ? setupCompleted : undefined,
      });
      for (const v of store.listVaults()) {
        ensureVaultDirectory(v.name, v.id);
      }
      const snapshot = getStorageConfigSnapshot(store);
      store.appendAuditLog({
        actorType: 'human',
        actorId: 'Local Owner',
        operation: 'update_storage_config',
        targetType: 'system',
        targetId: 'mother_dir',
        targetTitle: snapshot.displayPath,
        dataAccessed: `Mother storage configured (setupCompleted=${snapshot.setupCompleted})`,
        authorizingPolicyId: null,
        decision: 'allowed',
        reversible: true,
      });
      res.json({ storageConfig: snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid storage path.' });
    }
  });

  app.get('/api/storage/browse', (req, res) => {
    try {
      const dir = typeof req.query.dir === 'string' && req.query.dir.trim() ? req.query.dir.trim() : undefined;
      res.json(listSafeSubdirectories(dir));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to browse directory.' });
    }
  });

  app.post('/api/storage/mkdir', (req, res) => {
    try {
      const { parentDir, name } = req.body ?? {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Folder name is required.' });
        return;
      }
      const base =
        typeof parentDir === 'string' && parentDir.trim()
          ? parentDir.trim()
          : getStorageConfigSnapshot(store).motherDir;
      const createdPath = createSafeSubdirectory(base, name.trim());
      res.status(201).json({ createdPath, listing: listSafeSubdirectories(base) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder.' });
    }
  });

  // Vaults & Folders
  app.post('/api/vaults', (req, res) => {
    const { name, description } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Vault name is required.' });
      return;
    }
    const vault = store.createVault(name.trim(), typeof description === 'string' ? description.trim() : '');
    const inbox = store.createFolder({ vaultId: vault.id, name: '00 Inbox', isDemo: false });
    ensureSystemDocumentationNode(store, vault.id);
    const folderPath = ensureVaultDirectory(vault.name, vault.id);
    vaultWatcher.add(folderPath);
    vaultRevisions.set(vault.id, 0);
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local Owner',
      operation: 'create_vault',
      targetType: 'vault',
      targetId: vault.id,
      targetTitle: vault.name,
      dataAccessed: `Created vault folder at ${folderPath}`,
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: true,
    });
    res.status(201).json({
      vault,
      defaultFolder: inbox,
      folderPath,
      storageConfig: getStorageConfigSnapshot(store),
    });
  });

  app.post('/api/vaults/:id/sync-folder', (req, res) => {
    res.status(410).json({
      error: 'Bulk database-to-vault sync is disabled because it could overwrite Markdown files. Use the reviewed migration flow instead.',
    });
  });

  app.post('/api/vaults/:id/reconcile-markdown', (req, res) => {
    try {
      const vault = store.listVaults().find((item) => item.id === req.params.id);
      if (!vault) {
        res.status(404).json({ error: 'Vault not found.' });
        return;
      }
      const vaultRoot = getVaultDiskPath(vault.name, vault.id);
      res.json(reconcileVaultMarkdown(store, vault.id, vaultRoot));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Markdown reconciliation failed.' });
    }
  });

  app.get('/api/vaults/:id/revision', (req, res) => {
    if (!store.listVaults().some((vault) => vault.id === req.params.id)) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    res.json({ revision: vaultRevisions.get(req.params.id) ?? 0 });
  });

  app.get('/api/conflicts', (_req, res) => {
    res.json({ conflicts: getOpenConflicts().map(publicConflict) });
  });

  app.post('/api/conflicts/:id/resolve', (req, res) => {
    const resolution = req.body?.resolution;
    if (!['keep-dotmind', 'keep-external', 'keep-both'].includes(resolution)) {
      res.status(400).json({ error: 'Invalid conflict resolution.' });
      return;
    }
    const conflict = getOpenConflicts().find((item) => item.id === req.params.id);
    const result = resolveConflict(req.params.id, resolution);
    if (!result.resolved) {
      res.status(404).json({ error: 'Conflict not found.' });
      return;
    }
    if (conflict) {
      const vault = store.listVaults().find((item) =>
        getVaultDiskPath(item.name, item.id) === conflict.vaultRoot,
      );
      if (vault) {
        reconcileVaultMarkdown(store, vault.id, conflict.vaultRoot);
        vaultRevisions.set(vault.id, (vaultRevisions.get(vault.id) ?? 0) + 1);
      }
    }
    const resolvedPath = result.resolvedPath;
    const resolvedNode = resolvedPath
      ? store.listNodes().find((node) => {
          const dotmind = node.metadata?.dotmind;
          return dotmind && typeof dotmind === 'object' &&
            (dotmind as Record<string, unknown>).path ===
              (conflict ? path.relative(conflict.vaultRoot, resolvedPath).replace(/\\/g, '/') : '');
        })
      : undefined;
    res.json({ ...result, nodeId: resolvedNode?.id });
  });

  app.post('/api/vaults/:id/rebuild-index', (req, res) => {
    try {
      const vault = store.listVaults().find((item) => item.id === req.params.id);
      if (!vault) {
        res.status(404).json({ error: 'Vault not found.' });
        return;
      }
      const vaultRoot = getVaultDiskPath(vault.name, vault.id);
      fs.mkdirSync(path.join(vaultRoot, '.dotmind'), { recursive: true });
      const result = rebuildVaultIndex(vaultRoot);
      store.appendAuditLog({
        actorType: 'human',
        actorId: 'Local Owner',
        operation: 'rebuild_vault_index',
        targetType: 'vault',
        targetId: vault.id,
        targetTitle: vault.name,
        dataAccessed: `Indexed ${result.documents.length} Markdown documents and ${result.attachments.length} attachments`,
        authorizingPolicyId: null,
        decision: 'allowed',
        reversible: true,
      });
      res.json({
        vaultRoot,
        documentCount: result.documents.length,
        attachmentCount: result.attachments.length,
        totalBytes: result.totalBytes,
        issues: result.issues,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rebuild vault index.' });
    }
  });

  app.post('/api/vaults/:id/migration-preview', (req, res) => {
    try {
      res.json(previewMarkdownMigration(store, dbPath, dataRoot, req.params.id));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create migration preview.' });
    }
  });

  app.post('/api/vaults/:id/migrate-markdown', (req, res) => {
    try {
      const preview = previewMarkdownMigration(store, dbPath, dataRoot, req.params.id);
      if (!req.body?.confirmed) {
        res.status(409).json({ error: 'Explicit confirmation is required.', preview });
        return;
      }
      if (preview.conflicts.length > 0) {
        res.status(409).json({
          error: 'Migration stopped because existing files would conflict.',
          preview,
        });
        return;
      }
      const result = executeMarkdownMigration(store, dbPath, dataRoot, req.params.id);
      res.json({ migrated: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Migration failed.' });
    }
  });

  app.post('/api/vaults/:id/migration-rollback', (req, res) => {
    try {
      const backupDirectory = typeof req.body?.backupDirectory === 'string'
        ? req.body.backupDirectory
        : '';
      if (!backupDirectory) {
        res.status(400).json({ error: 'backupDirectory is required.' });
        return;
      }
      const result = rollbackMarkdownMigration(store, dbPath, dataRoot, backupDirectory);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  });

  app.post('/api/vaults/:id/clear', (req, res) => {
    const vault = store.listVaults().find((v) => v.id === req.params.id);
    if (!vault) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    res.status(409).json({
      error: 'Clear Vault is disabled to prevent deleting Markdown source files. Remove notes from the vault in an external editor, then let DotMind reconcile.',
    });
  });

  app.delete('/api/vaults/:id', (req, res) => {
    const vault = store.listVaults().find((v) => v.id === req.params.id);
    if (!vault) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    if (store.listVaults().length <= 1) {
      res.status(400).json({ error: 'Cannot delete the only remaining vault. Use Clear Vault instead.' });
      return;
    }
    const confirmName = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
    if (confirmName !== vault.name.trim()) {
      res.status(400).json({ error: `Type exact vault name "${vault.name}" to confirm deletion.` });
      return;
    }
    const vaultRoot = getVaultDiskPath(vault.name, vault.id);
    vaultWatcher.unwatch(vaultRoot);
    const ok = store.deleteVault(vault.id);
    if (!ok) {
      res.status(400).json({ error: 'Unable to delete vault.' });
      return;
    }
    vaultRevisions.delete(vault.id);
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local Owner',
      operation: 'delete_vault',
      targetType: 'vault',
      targetId: vault.id,
      targetTitle: vault.name,
      dataAccessed: 'Deleted vault permanently',
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: false,
    });
    res.json({ ok: true, storageConfig: getStorageConfigSnapshot(store) });
  });

  app.post('/api/folders', (req, res) => {
    const { vaultId, parentId, name } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Folder name is required.' });
      return;
    }
    const folder = store.createFolder({
      vaultId: vaultId || 'vault_local_primary',
      parentId: parentId || null,
      name: name.trim(),
      isDemo: false,
    });
    res.status(201).json({ folder });
  });

  app.patch('/api/folders/:id', (req, res) => {
    const { name } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Folder name is required.' });
      return;
    }
    const folder = store.renameFolder(req.params.id, name.trim());
    if (!folder) {
      res.status(404).json({ error: 'Folder not found.' });
      return;
    }
    res.json({ folder });
  });

  app.delete('/api/folders/:id', (req, res) => {
    const ok = store.deleteFolder(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Folder not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Nodes CRUD + Versioning + Daily Notes + Backlinks
  app.post('/api/nodes', (req, res) => {
    try {
      const {
        vaultId,
        folderId,
        type,
        title,
        content,
        memoryDimension,
        region,
        regionAuto,
        tags,
        metadata,
        projectIds,
        origin,
        author,
        isPinned,
        isFavorite,
      } = req.body ?? {};
      if (!title || typeof title !== 'string' || title.trim().length === 0) {
        res.status(400).json({ error: 'Node title is required.' });
        return;
      }
      const node = store.createNode({
        vaultId: vaultId || 'vault_local_primary',
        folderId: folderId ?? null,
        type: type || 'Note',
        title: title.trim(),
        content: typeof content === 'string' ? content : '',
        memoryDimension,
        region: region ?? 'auto',
        regionAuto: typeof regionAuto === 'boolean' ? regionAuto : region === undefined || region === 'auto',
        tags: Array.isArray(tags) ? tags.map(String) : [],
        metadata:
          metadata && typeof metadata === 'object' && !Array.isArray(metadata)
            ? (metadata as Record<string, unknown>)
            : {},
        projectIds: Array.isArray(projectIds) ? projectIds.map(String) : [],
        origin: origin || 'manual',
        author: author || 'Local User',
        verificationStatus: 'verified',
        isPinned: Boolean(isPinned),
        isFavorite: Boolean(isFavorite),
        isDemo: false,
      });
      store.appendAuditLog({
        actorType: 'human',
        actorId: author || 'Local User',
        operation: 'create',
        targetType: 'node',
        targetId: node.id,
        targetTitle: node.title,
        dataAccessed: `Created ${node.type} in ${node.region}`,
        authorizingPolicyId: null,
        decision: 'allowed',
        reversible: true,
      });
      try {
        const filePath = resolveNodeMarkdownPath(store, node.vaultId, node);
        const vault = store.listVaults().find((item) => item.id === node.vaultId);
        if (!vault) throw new Error('Vault not found.');
        const vaultRoot = getVaultDiskPath(vault.name, vault.id);
        const relativePath = path.relative(vaultRoot, filePath).replace(/\\/g, '/');
        const nodeWithPath = store.updateNode(node.id, {
          metadata: {
            ...node.metadata,
            dotmind: {
              ...(node.metadata.dotmind && typeof node.metadata.dotmind === 'object'
                ? node.metadata.dotmind as Record<string, unknown>
                : {}),
              id: node.id,
              path: relativePath,
            },
          },
          skipVersion: true,
        });
        if (!nodeWithPath) throw new Error('Created note could not be indexed.');
        const fileContent = serializeNodeFrontmatter(nodeWithPath, nodeWithPath.content);
        const sha = writeMarkdownFile(filePath, fileContent);
        markDotMindWriteEcho(filePath, sha);
        rememberIndexedHash(filePath, sha);
        res.status(201).json({ node: nodeWithPath });
      } catch (error) {
        store.deleteNodePermanent(node.id);
        const isCollision = error instanceof Error && /already exists|EEXIST/.test(error.message);
        res.status(isCollision ? 409 : 500).json({
          error: error instanceof Error ? error.message : 'Failed to write the Markdown note.',
        });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create node.' });
    }
  });

  app.post('/api/nodes/daily', (req, res) => {
    const dateStr = typeof req.body?.date === 'string' ? req.body.date : undefined;
    const vaultId = typeof req.body?.vaultId === 'string' && req.body.vaultId.trim()
      ? req.body.vaultId.trim()
      : 'vault_local_primary';
    const node = store.getOrCreateDailyNote(dateStr, vaultId);
    res.json({ node });
  });

  app.patch('/api/nodes/:id', (req, res) => {
    const existing = store.getNode(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    const nextTitle =
      typeof req.body?.title === 'string' ? req.body.title.trim() || 'Untitled Note' : existing.title;
    const nextContent =
      typeof req.body?.content === 'string' ? req.body.content : existing.content;
    const vault = store.listVaults().find((item) => item.id === existing.vaultId);
    let filePath: string | null = null;
    let vaultRoot: string | null = null;
    let diskHash: string | null = null;
    let proposedMarkdown = '';
    const rawMeta = req.body?.metadata;
    const proposedMetadata =
      rawMeta && typeof rawMeta === 'object' && !Array.isArray(rawMeta)
        ? { ...existing.metadata, ...(rawMeta as Record<string, unknown>) }
        : existing.metadata;
    const proposedNode = {
      ...existing,
      title: nextTitle,
      content: nextContent,
      metadata: proposedMetadata,
    };
    const expectedUpdatedAt =
      typeof req.body?.expectedUpdatedAt === 'string' ? req.body.expectedUpdatedAt : null;
    const staleEditor = expectedUpdatedAt !== null && expectedUpdatedAt !== existing.updatedAt;
    if (vault) {
      vaultRoot = getVaultDiskPath(vault.name, vault.id);
      filePath = resolveNodeMarkdownPath(store, vault.id, {
        ...existing,
        title: nextTitle,
        folderId: req.body?.folderId !== undefined ? req.body.folderId : existing.folderId,
        metadata: existing.metadata,
      });
      diskHash = fs.existsSync(filePath)
        ? sha256Content(fs.readFileSync(filePath))
        : sha256Content(Buffer.alloc(0));
      proposedMarkdown = serializeNodeFrontmatter(proposedNode, nextContent);
      const lastIndexedHash = getIndexedHash(filePath);
      const externalChanged = lastIndexedHash !== null && diskHash !== lastIndexedHash;
      if ((staleEditor || externalChanged) && vaultRoot) {
        const conflict = detectAndPreserveConflict({
          vaultRoot,
          absolutePath: filePath,
          dotmindBuffer: proposedMarkdown,
          lastIndexedSha256: lastIndexedHash ?? diskHash,
          force: staleEditor,
        });
        if (conflict) {
          res.status(409).json({
            conflict: publicConflict(conflict),
            error: 'The note changed since this editor buffer was loaded. Both versions were preserved; no version was overwritten.',
          });
          return;
        }
      }
    }

    const updated = store.updateNode(req.params.id, {
      title: req.body?.title,
      content: req.body?.content,
      type: req.body?.type,
      folderId: req.body?.folderId,
      region: req.body?.region,
      regionAuto: typeof req.body?.regionAuto === 'boolean' ? req.body.regionAuto : undefined,
      memoryDimension: req.body?.memoryDimension,
      tags: req.body?.tags,
      metadata:
        rawMeta && typeof rawMeta === 'object' && !Array.isArray(rawMeta)
          ? (rawMeta as Record<string, unknown>)
          : undefined,
      verificationStatus: req.body?.verificationStatus,
      isPinned: req.body?.isPinned,
      isFavorite: req.body?.isFavorite,
      projectIds: req.body?.projectIds,
      skipVersion: Boolean(req.body?.skipVersion),
      editedBy: 'Local User',
    });
    if (!updated) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    const updatedVault = store.listVaults().find((item) => item.id === updated.vaultId);
    if (updatedVault) {
      try {
        const filePath = resolveNodeMarkdownPath(store, updatedVault.id, updated);
        const dotmindPath = path.relative(getVaultDiskPath(updatedVault.name, updatedVault.id), filePath).replace(/\\/g, '/');
        const metadataWithPath = {
          ...updated.metadata,
          dotmind: {
            ...(updated.metadata?.dotmind && typeof updated.metadata.dotmind === 'object'
              ? updated.metadata.dotmind as Record<string, unknown>
              : {}),
            id: updated.id,
            path: dotmindPath,
          },
        };
        const metadataUpdated = store.updateNode(updated.id, {
          metadata: metadataWithPath,
          skipVersion: true,
          editedBy: 'DotMind Markdown write',
        });
        const finalNode = metadataUpdated ?? updated;
        const fileContent = serializeNodeFrontmatter(finalNode, finalNode.content);
        const sha = writeMarkdownFile(filePath, fileContent, diskHash ?? undefined);
        markDotMindWriteEcho(filePath, sha);
        rememberIndexedHash(filePath, sha);
        res.json({ node: finalNode, versions: store.getNodeVersions(req.params.id) });
        return;
      } catch (error) {
        store.updateNode(req.params.id, {
          title: existing.title,
          content: existing.content,
          type: existing.type,
          folderId: existing.folderId,
          region: existing.region,
          regionAuto: existing.regionAuto,
          memoryDimension: existing.memoryDimension,
          tags: existing.tags,
          metadata: existing.metadata,
          verificationStatus: existing.verificationStatus,
          isPinned: existing.isPinned,
          isFavorite: existing.isFavorite,
          projectIds: existing.projectIds,
          skipVersion: true,
        });
        const diskChangedDuringSave =
          filePath !== null &&
          vaultRoot !== null &&
          diskHash !== null &&
          (fs.existsSync(filePath)
            ? sha256Content(fs.readFileSync(filePath)) !== diskHash
            : diskHash !== sha256Content(Buffer.alloc(0)));
        if (diskChangedDuringSave && filePath && vaultRoot) {
          const conflict = detectAndPreserveConflict({
            vaultRoot,
            absolutePath: filePath,
            dotmindBuffer: proposedMarkdown,
            lastIndexedSha256: diskHash ?? '',
            force: true,
          });
          res.status(409).json({
            conflict: conflict ? publicConflict(conflict) : null,
            error: 'The Markdown file changed during save. The save was rejected and both versions were preserved.',
          });
          return;
        }
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Failed to save the Markdown note.',
        });
        return;
      }
    }
    res.json({ node: updated, versions: store.getNodeVersions(req.params.id) });
  });

  app.post('/api/nodes/:id/open', (req, res) => {
    const updated = store.updateNode(req.params.id, {
      lastOpenedAt: new Date().toISOString(),
      skipVersion: true,
    });
    if (!updated) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    res.json({ node: updated });
  });

  app.post('/api/nodes/:id/duplicate', (req, res) => {
    const copy = store.duplicateNode(req.params.id);
    if (!copy) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    res.status(201).json({ node: copy });
  });

  app.delete('/api/nodes/:id', (req, res) => {
    const node = store.getNode(req.params.id);
    if (!node) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    if (isSystemDocNode(node)) {
      res.status(403).json({
        error: 'DOT MIND Documentation is a built-in reference fixed for all users and cannot be deleted.',
      });
      return;
    }
    const vault = store.listVaults().find((item) => item.id === node.vaultId);
    if (vault) {
      try {
        const filePath = resolveNodeMarkdownPath(store, vault.id, node);
        if (fs.existsSync(filePath)) {
          const trashDir = path.join(getVaultDiskPath(vault.name, vault.id), '.dotmind', 'trash');
          fs.mkdirSync(trashDir, { recursive: true });
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          const trashPath = path.join(trashDir, `${stamp}-${safeMarkdownName(node.title)}.md`);
          fs.renameSync(filePath, trashPath);
          markDotMindWriteEcho(trashPath, '');
        }
      } catch {
        // Permanent database deletion remains explicit; a file move failure must be reported by reconciliation.
      }
    }
    store.deleteNodePermanent(req.params.id);
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local User',
      operation: 'delete_permanent',
      targetType: 'node',
      targetId: node.id,
      targetTitle: node.title,
      dataAccessed: 'Permanently deleted note/node by human owner',
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: false,
    });
    res.json({ ok: true });
  });

  app.get('/api/nodes/:id/backlinks', (req, res) => {
    res.json({ backlinks: store.getBacklinks(req.params.id) });
  });

  app.get('/api/nodes/:id/versions', (req, res) => {
    res.json({ versions: store.getNodeVersions(req.params.id) });
  });

  app.post('/api/nodes/:id/restore', (req, res) => {
    const versionNum = Number(req.body?.versionNum);
    if (!Number.isInteger(versionNum) || versionNum < 1) {
      res.status(400).json({ error: 'Valid versionNum is required.' });
      return;
    }
    const restored = store.restoreNodeVersion(req.params.id, versionNum);
    if (!restored) {
      res.status(404).json({ error: 'Version not found.' });
      return;
    }
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local User',
      operation: 'restore_version',
      targetType: 'node',
      targetId: restored.id,
      targetTitle: restored.title,
      dataAccessed: `Restored v${versionNum}`,
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: true,
    });
    res.json({ node: restored, versions: store.getNodeVersions(req.params.id) });
  });

  app.post('/api/nodes/:id/archive', (req, res) => {
    const node = store.getNode(req.params.id);
    if (!node) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    store.archiveNode(req.params.id);
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local User',
      operation: 'archive',
      targetType: 'node',
      targetId: node.id,
      targetTitle: node.title,
      dataAccessed: 'Soft-archived node (recoverable)',
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: true,
    });
    res.json({ ok: true });
  });

  app.get('/api/nodes/:id/context', (req, res) => {
    const ctx = store.reconstructDecisionContext(req.params.id);
    if (!ctx.focusNode) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    res.json(ctx);
  });

  // Relationships
  app.post('/api/relationships', (req, res) => {
    const { sourceId, targetId, type, explanation, provenance, confidence, verificationStatus } = req.body ?? {};
    if (!sourceId || !targetId || !type || !explanation) {
      res.status(400).json({ error: 'sourceId, targetId, type, and explanation are required.' });
      return;
    }
    const edge = store.createRelationship({
      sourceId,
      targetId,
      type: type as RelationshipType,
      explanation: String(explanation),
      provenance: provenance || 'manual',
      confidence: typeof confidence === 'number' ? confidence : 1.0,
      verificationStatus: verificationStatus || 'verified',
      isDemo: false,
    });
    res.status(201).json({ relationship: edge });
  });

  app.post('/api/relationships/:id/verify', (req, res) => {
    const rel = store.verifyRelationship(req.params.id);
    if (!rel) {
      res.status(404).json({ error: 'Relationship not found.' });
      return;
    }
    res.json({ relationship: rel });
  });

  app.delete('/api/relationships/:id', (req, res) => {
    const ok = store.deleteRelationship(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Relationship not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // 4-Dimension Search
  app.get('/api/search', (req, res) => {
    const q = String(req.query.q ?? '');
    const dimension = String(req.query.dimension ?? 'all') as
      | 'all'
      | 'fulltext'
      | 'semantic'
      | 'relationship'
      | 'temporal';
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const region = req.query.region ? String(req.query.region) : undefined;
    const type = req.query.type ? String(req.query.type) : undefined;
    const hits = store.search(q, dimension, { projectId, region, type });
    res.json({ hits });
  });

  // Document Processing Pipeline
  app.post('/api/documents/import', (req, res) => {
    try {
      const { filename, mimeType, content, fileDataBase64, projectIds, folderId, vaultId } =
        req.body ?? {};
      const safeContent = typeof content === 'string' ? content : '';
      const safeBase64 = typeof fileDataBase64 === 'string' ? fileDataBase64 : undefined;
      if (!filename || (typeof content !== 'string' && !safeBase64)) {
        res.status(400).json({ error: 'filename and content or fileDataBase64 are required.' });
        return;
      }

      const ext = String(filename).split('.').pop()?.toLowerCase() ?? 'txt';
      const baseTitle = String(filename).replace(/\.[^.]+$/, '');
      const node = store.createNode({
        vaultId: vaultId || 'vault_local_primary',
        folderId: folderId ?? null,
        type: 'Document',
        title: baseTitle,
        content: 'Processing imported document...',
        region: 'auto',
        regionAuto: true,
        memoryDimension: 'semantic',
        tags: ['imported', ext],
        projectIds: Array.isArray(projectIds) ? projectIds : [],
        origin: `import:${filename}`,
        author: 'Local User',
        verificationStatus: 'verified',
        isDemo: false,
      });

      const processed = processUploadedDocument({
        filename: String(filename),
        mimeType: String(mimeType || 'text/plain'),
        content: safeContent,
        fileDataBase64: safeBase64,
        nodeId: node.id,
      });

      const updatedNode = store.updateNode(node.id, {
        content: processed.summaryText,
        editedBy: 'Document Pipeline',
      });

      store.saveDocumentRecord(processed.record);
      store.appendAuditLog({
        actorType: 'human',
        actorId: 'Local User',
        operation: 'import_document',
        targetType: 'document',
        targetId: processed.record.id,
        targetTitle: filename,
        dataAccessed: `${processed.record.format} (${processed.record.sizeBytes} bytes)`,
        authorizingPolicyId: null,
        decision: 'allowed',
        reversible: true,
      });

      res.status(201).json({
        node: updatedNode,
        document: processed.record,
        csvAnalysis: processed.csvAnalysis,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Import failed.' });
    }
  });

  app.post('/api/documents/csv-preview', (req, res) => {
    const { content } = req.body ?? {};
    if (typeof content !== 'string') {
      res.status(400).json({ error: 'CSV content string is required.' });
      return;
    }
    const analysis = analyzeCsvContent(content);
    res.json({ analysis });
  });

  app.post('/api/documents/csv-export-xlsx', (req, res) => {
    const { filename, content } = req.body ?? {};
    if (typeof content !== 'string') {
      res.status(400).json({ error: 'CSV content string is required.' });
      return;
    }
    const analysis = analyzeCsvContent(content);
    const xml = convertCsvToSpreadsheetXml(String(filename || 'export.csv'), analysis, content);
    res.json({
      convertedFilename: String(filename || 'export.csv').replace(/\.csv$/i, '') + '_converted.xls',
      spreadsheetXml: xml,
      analysis,
    });
  });

  app.get('/api/documents/:id/raw', (req, res) => {
    const doc = store.getDocumentBinary(req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const safeFilename = doc.filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'document';
    const forceDownload = req.query.download === '1';
    const formatUpper = doc.format.toUpperCase();

    const safeMimeMap: Record<string, string> = {
      PDF: 'application/pdf',
      XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      XLS: 'application/vnd.ms-excel',
      CSV: 'text/csv; charset=utf-8',
      TSV: 'text/tab-separated-values; charset=utf-8',
      JSON: 'application/json; charset=utf-8',
      MD: 'text/markdown; charset=utf-8',
      TXT: 'text/plain; charset=utf-8',
    };
    const contentType = safeMimeMap[formatUpper] ?? 'text/plain; charset=utf-8';
    const disposition =
      forceDownload || formatUpper === 'XLSX' || formatUpper === 'XLS' ? 'attachment' : 'inline';

    const payload = doc.fileDataBase64
      ? Buffer.from(doc.fileDataBase64, 'base64')
      : Buffer.from(doc.rawPreview, 'utf8');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(payload);
  });

  // Inline CSV / TSV / XLSX Spreadsheet Editing
  app.patch('/api/documents/:id/sheets', (req, res) => {
    try {
      const existingDoc = store.getDocumentById(req.params.id);
      if (!existingDoc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const sheets = req.body?.sheets as SheetPreviewData[] | undefined;
      if (!Array.isArray(sheets) || sheets.length === 0) {
        res.status(400).json({ error: 'sheets array is required.' });
        return;
      }

      const { updated, summaryText } = rebuildDocumentFromSheets(existingDoc, sheets);
      store.saveDocumentRecord(updated);
      store.updateNode(existingDoc.nodeId, {
        content: summaryText,
        editedBy: 'Spreadsheet Table Editor',
      });
      store.appendAuditLog({
        actorType: 'human',
        actorId: 'Local User',
        operation: 'edit_document_sheets',
        targetType: 'document',
        targetId: updated.id,
        targetTitle: updated.filename,
        dataAccessed: `Updated ${updated.format} (${updated.rowCount ?? 0} rows, ${updated.sizeBytes} bytes)`,
        authorizingPolicyId: null,
        decision: 'allowed',
        reversible: true,
      });

      const sanitizedDoc = { ...updated, fileDataBase64: undefined };
      res.json({ document: sanitizedDoc });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update spreadsheet document.',
      });
    }
  });

  // Internal Browser Fetch Proxy (SSRF-Protected + Sanitized + Frameability Check)
  app.post('/api/browser/fetch', async (req, res) => {
    const rawUrl = String(req.body?.url ?? '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'URL is required.' });
      return;
    }
    let timeout: ReturnType<typeof setTimeout> | null = null;
    try {
      let currentUrl = await validateExternalUrl(rawUrl);
      const controller = new AbortController();
      timeout = setTimeout(() => controller.abort(), 9000);
      let upstream: Response | null = null;
      for (let hop = 0; hop <= 3; hop++) {
        const resUpstream = await fetch(currentUrl.toString(), {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': 'DotMind-InternalBrowser/1.0',
            Accept: 'text/html,application/xhtml+xml,text/plain,application/json',
          },
        });
        if (resUpstream.status >= 300 && resUpstream.status < 400) {
          const loc = resUpstream.headers.get('location');
          if (!loc) {
            upstream = resUpstream;
            break;
          }
          const nextUrl = new URL(loc, currentUrl);
          currentUrl = await validateExternalUrl(nextUrl.toString());
          continue;
        }
        upstream = resUpstream;
        break;
      }
      if (!upstream) {
        throw new Error('Too many redirects while fetching webpage.');
      }

      const finalUrl = currentUrl;
      const frameCheck = isResponseFrameable(upstream.headers);
      const contentType = upstream.headers.get('content-type') || 'text/plain';
      const rawBody = await readLimitedResponseText(upstream, 350000);

      if (contentType.includes('html') || /^\s*<!doctype\s+html/i.test(rawBody)) {
        const cleaned = sanitizeHtmlForSandbox(rawBody, finalUrl.toString());
        res.json({
          url: finalUrl.toString(),
          status: upstream.status,
          contentType,
          title: cleaned.title,
          sanitizedHtml: cleaned.sanitizedHtml,
          plainText: cleaned.plainText,
          isSpaShell: cleaned.isSpaShell,
          frameable: frameCheck.frameable,
          frameBlockReason: frameCheck.reason ?? null,
        });
      } else {
        res.json({
          url: finalUrl.toString(),
          status: upstream.status,
          contentType,
          title: finalUrl.hostname + finalUrl.pathname,
          sanitizedHtml: `<pre style="font-family:monospace;color:#f5f5f5;background:#0a0a0a;padding:16px;white-space:pre-wrap;">${escapeHtml(rawBody)}</pre>`,
          plainText: rawBody,
          isSpaShell: false,
          frameable: frameCheck.frameable,
          frameBlockReason: frameCheck.reason ?? null,
        });
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch webpage safely.',
      });
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  });

  app.post('/api/browser/bookmarks', (req, res) => {
    const { title, url, linkedNodeId } = req.body ?? {};
    if (!title || !url) {
      res.status(400).json({ error: 'title and url are required.' });
      return;
    }
    const trimmedUrl = String(url).trim();
    if (!/^(?:https?:\/\/|dotmind:\/\/)/i.test(trimmedUrl)) {
      res.status(400).json({ error: 'Bookmark URL must start with http://, https://, or dotmind://' });
      return;
    }
    const bookmark = store.addBookmark(String(title).trim(), trimmedUrl, linkedNodeId ?? null);
    res.status(201).json({ bookmark, bookmarks: store.listBookmarks() });
  });

  // Collaboration & Projects
  app.post('/api/projects', (req, res) => {
    const { name, description, projectType, status, color, vaultId } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const project = store.createProject({
      vaultId: typeof vaultId === 'string' && vaultId.trim() ? vaultId.trim() : 'vault_local_primary',
      name: name.trim(),
      description: String(description || ''),
      projectType: typeof projectType === 'string' && projectType.trim() ? projectType.trim() : 'Engineering',
      status: status === 'planning' || status === 'archived' ? status : 'active',
      color: String(color || '#38BDF8'),
      isDemo: false,
    });
    res.status(201).json({ project });
  });

  app.patch('/api/projects/:id', (req, res) => {
    const { name, description, projectType, status, color } = req.body ?? {};
    const updated = store.updateProject(req.params.id, {
      name: typeof name === 'string' ? name : undefined,
      description: typeof description === 'string' ? description : undefined,
      projectType: typeof projectType === 'string' ? projectType : undefined,
      status:
        status === 'active' || status === 'planning' || status === 'archived' ? status : undefined,
      color: typeof color === 'string' ? color : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: updated });
  });

  app.delete('/api/projects/:id', (req, res) => {
    const ok = store.deleteProject(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/projects/:id/members', (req, res) => {
    const { name, email, role } = req.body ?? {};
    if (!name || !email || !role) {
      res.status(400).json({ error: 'name, email, and role are required.' });
      return;
    }
    const member = store.addProjectMember({
      projectId: req.params.id,
      name: String(name),
      email: String(email),
      role,
    });
    res.status(201).json({ member });
  });

  app.post('/api/projects/:id/messages', (req, res) => {
    const { message, author, authorRole, channelType, nodeId } = req.body ?? {};
    if (!message) {
      res.status(400).json({ error: 'message is required.' });
      return;
    }
    const msg = store.addConversationMessage({
      projectId: req.params.id,
      nodeId: nodeId ?? null,
      channelType: channelType || 'project_chat',
      author: String(author || 'Local Owner'),
      authorRole: String(authorRole || 'Owner'),
      message: String(message),
    });
    res.status(201).json({ message: msg });
  });

  // Export Vault & Demo Seed / Density Scaling Management
  app.get('/api/vault/export', (_req, res) => {
    res.json(store.exportVaultJson());
  });

  app.post('/api/vault/seed-big-data', (req, res) => {
    const requested = Number(req.body?.count ?? req.body?.targetCount);
    const count = Number.isFinite(requested) && requested >= 50 && requested <= 800 ? requested : 390;
    if (store.countNodes() <= 1) {
      store.setSetting('demo_purged', '0');
      seedDemoVaultIfEmpty(store);
    }
    const result = seedBigBrainDataset(store, count);
    ensureSystemDocumentationNode(store, 'vault_local_primary');
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local Owner',
      operation: 'seed_big_data',
      targetType: 'vault',
      targetId: 'vault_local_primary',
      targetTitle: 'Seeded Big Data Neural Corpus',
      dataAccessed: `Added ${result.insertedNodes} nodes and ${result.insertedRelationships} synapses`,
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: true,
    });
    res.json({ ...result, totalNodes: store.countNodes() });
  });

  app.post('/api/vault/test-sparse', (_req, res) => {
    const result = store.trimToSparseSample();
    ensureSystemDocumentationNode(store, 'vault_local_primary');
    store.setSetting('sparse_test_mode', '1');
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local Owner',
      operation: 'test_sparse_topology',
      targetType: 'vault',
      targetId: 'vault_local_primary',
      targetTitle: 'Switched to Sparse Neural Sample',
      dataAccessed: `Trimmed ${result.removedNodes} corpus nodes (${result.remainingNodes} remaining)`,
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: true,
    });
    res.json(result);
  });

  app.post('/api/vault/purge-demo', (_req, res) => {
    const result = store.purgeDemoData();
    ensureSystemDocumentationNode(store, 'vault_local_primary');
    store.appendAuditLog({
      actorType: 'human',
      actorId: 'Local Owner',
      operation: 'purge_demo_seed',
      targetType: 'vault',
      targetId: 'vault_local_primary',
      targetTitle: 'Cleared Demonstration Seed Data',
      dataAccessed: `Removed ${result.removedNodes} demonstration nodes`,
      authorizingPolicyId: null,
      decision: 'allowed',
      reversible: false,
    });
    res.json(result);
  });

  // Mount Vite middleware in development or serve built dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.env.DOTMIND_APP_ROOT || process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`DOT MIND Kernel listening locally at http://127.0.0.1:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DOT MIND server:', err);
  process.exit(1);
});
