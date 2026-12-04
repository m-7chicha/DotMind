import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DotMindDatabase } from './db.ts';
import { serializeMarkdownDocument } from './markdownVault.ts';
import {
  ensureVaultDirectory,
  getVaultDiskPath,
  resolveSafeDirectory,
  slugifyVaultName,
} from './storageManager.ts';

export interface MigrationPreview {
  previewOnly: true;
  sourceDatabase: string;
  destination: string;
  backupDirectory: string;
  nodeCount: number;
  folderCount: number;
  relationshipCount: number;
  attachmentCount: number;
  proposedFiles: Array<{ sourceId: string; destination: string; action: 'create' | 'skip' | 'conflict' }>;
  conflicts: Array<{ destination: string; sourceId: string; reason: string }>;
  unsupported: Array<{ sourceId: string; reason: string }>;
  sourceChecksum: string;
  destructiveChanges: false;
}

export interface MigrationBackup {
  backupDirectory: string;
  databaseBackup: string;
  manifestPath: string;
  sha256: Record<string, string>;
}

export interface MigrationResult {
  destination: string;
  backup: MigrationBackup;
  writtenFiles: number;
  copiedAttachments: number;
  verified: boolean;
  manifestPath: string;
  conflicts: MigrationPreview['conflicts'];
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function listBackupFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filePath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`Backup cannot include symbolic links: ${filePath}`);
      }
      if (entry.isDirectory()) walk(filePath);
      else if (entry.isFile() && entry.name !== 'backup-manifest.json') files.push(filePath);
    }
  };
  walk(root);
  return files;
}

function assertDatabaseIntegrity(databasePath: string): void {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const result = database.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
    if (result?.integrity_check !== 'ok') {
      throw new Error(`SQLite integrity verification failed: ${result?.integrity_check ?? 'unknown'}`);
    }
  } finally {
    database.close();
  }
}

function safeFolderName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled';
}

function uniqueDestination(destination: string): string {
  if (!fs.existsSync(destination)) return destination;
  const ext = path.extname(destination);
  const stem = destination.slice(0, destination.length - ext.length);
  let index = 2;
  while (fs.existsSync(`${stem}-${index}${ext}`)) index++;
  return `${stem}-${index}${ext}`;
}

function copyAttachmentSafely(sourceBase64: string, destination: string): string {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const source = Buffer.from(sourceBase64, 'base64');
  if (fs.existsSync(destination)) {
    const existing = fs.readFileSync(destination);
    if (existing.equals(source)) return destination;
    const alternative = uniqueDestination(destination);
    fs.writeFileSync(alternative, source, { flag: 'wx', mode: 0o600 });
    return alternative;
  }
  fs.writeFileSync(destination, source, { flag: 'wx', mode: 0o600 });
  return destination;
}

function resolveFolderPath(
  vaultRoot: string,
  folders: Array<{ id: string; name: string; parentId: string | null }>,
  folderId: string | null,
): string {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = folderId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const folder = byId.get(current);
    if (!folder) break;
    parts.unshift(safeFolderName(folder.name));
    current = folder.parentId;
  }
  return path.resolve(vaultRoot, ...parts);
}

function serializeNodeMarkdown(store: DotMindDatabase, node: ReturnType<DotMindDatabase['getNode']>): string {
  if (!node) return '';
  const relationshipLines = store.listRelationships()
    .filter((relationship) => relationship.sourceId === node.id)
    .map((relationship) => {
      const target = store.getNode(relationship.targetId);
      return target
        ? {
            id: relationship.id,
            to: `[[${target.title}]]`,
            type: relationship.type,
            explanation: relationship.explanation,
            provenance: relationship.provenance,
            confidence: relationship.confidence,
            verification: relationship.verificationStatus,
          }
        : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return serializeMarkdownDocument({
    title: node.title,
    created: node.createdAt.slice(0, 10),
    updated: node.updatedAt.slice(0, 10),
    tags: node.tags,
    type: node.type,
    dotmind: {
      id: node.id,
      projects: node.projectIds,
      relationships: relationshipLines,
      memoryDimension: node.memoryDimension,
      region: node.region,
      verification: node.verificationStatus,
      origin: node.origin,
      author: node.author,
      pinned: node.isPinned,
      favorite: node.isFavorite,
    },
  }, node.content);
}

export function createMigrationBackup(
  store: DotMindDatabase,
  sourceDatabase: string,
  dataRoot: string,
): MigrationBackup {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDirectory = path.join(dataRoot, 'migration-backups', stamp);
  fs.mkdirSync(backupDirectory, { recursive: true });
  const databaseBackup = path.join(backupDirectory, 'dotmind.db');
  const escaped = databaseBackup.replace(/'/g, "''");
  store.db.exec(`VACUUM INTO '${escaped}'`);
  assertDatabaseIntegrity(databaseBackup);

  const configPath = path.join(dataRoot, 'storage-config.json');
  if (fs.existsSync(configPath)) {
    fs.copyFileSync(configPath, path.join(backupDirectory, 'storage-config.json'));
  }

  for (const vault of store.listVaults()) {
    const vaultRoot = getVaultDiskPath(vault.name, vault.id);
    if (!fs.existsSync(vaultRoot)) continue;
    const destination = path.join(backupDirectory, 'vaults', vault.id);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(vaultRoot, destination, { recursive: true, errorOnExist: true, force: false });
  }

  const sha256: Record<string, string> = {};
  for (const filePath of listBackupFiles(backupDirectory)) {
    sha256[path.relative(backupDirectory, filePath).replace(/\\/g, '/')] = sha256File(filePath);
  }
  const manifestPath = path.join(backupDirectory, 'backup-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify({
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    sourceDatabase,
    vaults: store.listVaults().map((vault) => ({ id: vault.id, name: vault.name })),
    sha256,
  }, null, 2), 'utf8');

  return { backupDirectory, databaseBackup, manifestPath, sha256 };
}

export function previewMarkdownMigration(
  store: DotMindDatabase,
  sourceDatabase: string,
  dataRoot: string,
  vaultId: string,
): MigrationPreview {
  const vault = store.listVaults().find((item) => item.id === vaultId);
  if (!vault) throw new Error('Vault not found.');
  const destination = ensureVaultDirectory(vault.name, vault.id);
  const nodes = store.listNodes().filter((node) => node.vaultId === vaultId);
  const folders = store.listFolders(vaultId);
  const relationships = store.listRelationships().filter((relationship) =>
    nodes.some((node) => node.id === relationship.sourceId) &&
    nodes.some((node) => node.id === relationship.targetId),
  );
  const documents = store.listDocuments();
  const attachmentCount = documents.filter((document) =>
    nodes.some((node) => node.id === document.nodeId),
  ).length;
  const proposedFiles: MigrationPreview['proposedFiles'] = [];
  const conflicts: MigrationPreview['conflicts'] = [];
  const unsupported: MigrationPreview['unsupported'] = [];
  const reservedPaths = new Set<string>();

  for (const node of nodes) {
    if (node.isDemo) {
      unsupported.push({ sourceId: node.id, reason: 'Synthetic demo node excluded from real vault migration.' });
      continue;
    }
    const folderPath = resolveFolderPath(destination, folders, node.folderId);
    const base = safeFolderName(node.title);
    let candidate = path.join(folderPath, `${base}.md`);
    let action: 'create' | 'skip' | 'conflict' = 'create';
    const normalizedCandidate = path.resolve(candidate).toLowerCase();
    if (reservedPaths.has(normalizedCandidate)) {
      action = 'conflict';
      conflicts.push({
        destination: path.relative(destination, candidate).replace(/\\/g, '/'),
        sourceId: node.id,
        reason: 'Two database notes map to the same portable Markdown path.',
      });
    } else if (fs.existsSync(candidate)) {
      const existing = fs.readFileSync(candidate, 'utf8');
      const sourceRaw = serializeNodeMarkdown(store, node);
      if (existing === sourceRaw) action = 'skip';
      else {
        action = 'conflict';
        conflicts.push({
          destination: path.relative(destination, candidate).replace(/\\/g, '/'),
          sourceId: node.id,
          reason: 'An existing Markdown file has different content.',
        });
      }
    }
    reservedPaths.add(normalizedCandidate);
    proposedFiles.push({
      sourceId: node.id,
      destination: path.relative(destination, candidate).replace(/\\/g, '/'),
      action,
    });
  }

  return {
    previewOnly: true,
    sourceDatabase,
    destination,
    backupDirectory: path.join(dataRoot, 'migration-backups'),
    nodeCount: nodes.length,
    folderCount: folders.length,
    relationshipCount: relationships.length,
    attachmentCount,
    proposedFiles,
    conflicts,
    unsupported,
    sourceChecksum: fs.existsSync(sourceDatabase) ? sha256File(sourceDatabase) : '',
    destructiveChanges: false,
  };
}

export function executeMarkdownMigration(
  store: DotMindDatabase,
  sourceDatabase: string,
  dataRoot: string,
  vaultId: string,
): MigrationResult {
  const preview = previewMarkdownMigration(store, sourceDatabase, dataRoot, vaultId);
  if (preview.conflicts.length > 0) {
    throw new Error(`Migration stopped: ${preview.conflicts.length} existing file conflict(s) require resolution.`);
  }
  const backup = createMigrationBackup(store, sourceDatabase, dataRoot);
  const vault = store.listVaults().find((item) => item.id === vaultId)!;
  const destination = ensureVaultDirectory(vault.name, vault.id);
  const nodes = store.listNodes().filter((node) => node.vaultId === vaultId);
  const folders = store.listFolders(vaultId);
  const documents = store.listDocuments();
  let writtenFiles = 0;
  let copiedAttachments = 0;

  for (const node of nodes) {
    if (node.isDemo) continue;
    const folderPath = resolveFolderPath(destination, folders, node.folderId);
    fs.mkdirSync(folderPath, { recursive: true });
    let candidate = path.join(folderPath, `${safeFolderName(node.title)}.md`);
    if (fs.existsSync(candidate)) {
      const existing = fs.readFileSync(candidate, 'utf8');
      const content = serializeNodeMarkdown(store, node);
      if (existing !== content) throw new Error(`Migration stopped before overwrite: ${candidate}`);
    } else {
      fs.writeFileSync(candidate, serializeNodeMarkdown(store, node), { encoding: 'utf8', mode: 0o600 });
      writtenFiles++;
    }

    for (const document of documents) {
      if (document.nodeId !== node.id || !document.fileDataBase64) continue;
      const category =
        /^image\//i.test(document.mimeType) ? 'images'
        : /pdf|document|sheet|word|excel|text|csv/i.test(document.mimeType) ? 'documents'
        : 'other';
      const attachmentName = path.basename(document.filename).replace(/[\u0000-\u001f]/g, '_') || 'attachment';
      const destinationAttachment = path.join(destination, 'attachments', category, attachmentName);
      const written = copyAttachmentSafely(document.fileDataBase64, destinationAttachment);
      if (written) copiedAttachments++;
    }
  }

  const manifestPath = path.join(destination, '.dotmind-migration.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify({
    schemaVersion: 1,
    migratedAt: new Date().toISOString(),
    sourceDatabase,
    backup: backup.backupDirectory,
    nodeCount: nodes.filter((node) => !node.isDemo).length,
  }, null, 2), 'utf8');

  const verification = previewMarkdownMigration(store, sourceDatabase, dataRoot, vaultId);
  const verified = verification.conflicts.length === 0 &&
    verification.proposedFiles.every((item) => item.action === 'create' || item.action === 'skip');
  if (!verified) throw new Error('Migration verification failed.');

  return {
    destination,
    backup,
    writtenFiles,
    copiedAttachments,
    verified,
    manifestPath,
    conflicts: verification.conflicts,
  };
}

export function rollbackMarkdownMigration(
  store: DotMindDatabase,
  sourceDatabase: string,
  dataRoot: string,
  backupDirectory: string,
): { restored: boolean; restartRequired: boolean } {
  const resolvedBackup = path.resolve(backupDirectory);
  const resolvedRoot = path.resolve(dataRoot);
  const relativeBackup = path.relative(resolvedRoot, resolvedBackup);
  if (!relativeBackup || relativeBackup.startsWith('..') || path.isAbsolute(relativeBackup)) {
    throw new Error('Rollback backup must remain inside the DotMind data directory.');
  }
  const databaseBackup = path.join(resolvedBackup, 'dotmind.db');
  if (!fs.existsSync(databaseBackup)) throw new Error('Database backup not found.');
  const manifestPath = path.join(resolvedBackup, 'backup-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('Backup manifest not found.');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    schemaVersion?: number;
    sha256?: Record<string, string>;
    vaults?: Array<{ id: string; name: string }>;
  };
  if (manifest.schemaVersion !== 1 || !manifest.sha256 || typeof manifest.sha256 !== 'object') {
    throw new Error('Backup manifest is invalid or unsupported.');
  }
  if (
    manifest.vaults !== undefined &&
    (!Array.isArray(manifest.vaults) ||
      manifest.vaults.some((vault) => !vault || typeof vault.id !== 'string' || typeof vault.name !== 'string'))
  ) {
    throw new Error('Backup vault metadata is invalid.');
  }
  for (const [relativePath, expectedHash] of Object.entries(manifest.sha256)) {
    const filePath = path.resolve(resolvedBackup, relativePath);
    const relative = path.relative(resolvedBackup, filePath);
    if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(filePath)) {
      throw new Error(`Backup file is missing or escapes the backup directory: ${relativePath}`);
    }
    if (fs.lstatSync(filePath).isSymbolicLink() || sha256File(filePath) !== expectedHash) {
      throw new Error(`Backup integrity verification failed for ${relativePath}.`);
    }
  }
  if (manifest.sha256['dotmind.db'] === undefined) {
    throw new Error('Backup manifest does not include the SQLite database.');
  }
  assertDatabaseIntegrity(databaseBackup);

  const resolvedDatabase = path.resolve(sourceDatabase);
  const databaseDirectory = path.dirname(resolvedDatabase);
  fs.mkdirSync(databaseDirectory, { recursive: true });
  const temporaryDatabase = `${resolvedDatabase}.rollback-${crypto.randomUUID()}`;
  fs.copyFileSync(databaseBackup, temporaryDatabase);
  assertDatabaseIntegrity(temporaryDatabase);

  const configBackup = path.join(resolvedBackup, 'storage-config.json');
  let backupMotherDir: string | null = null;
  if (fs.existsSync(configBackup)) {
    const config = JSON.parse(fs.readFileSync(configBackup, 'utf8')) as { motherDir?: unknown };
    if (typeof config.motherDir !== 'string' || !config.motherDir.trim()) {
      throw new Error('Backup storage configuration is invalid.');
    }
    backupMotherDir = resolveSafeDirectory(config.motherDir);
  }
  const vaults = manifest.vaults ?? store.listVaults().map((vault) => ({ id: vault.id, name: vault.name }));
  const vaultSnapshots = vaults.map(({ id, name }) => {
    if (
      typeof id !== 'string' ||
      !id ||
      id === '.' ||
      id === '..' ||
      /[\\/]/.test(id) ||
      typeof name !== 'string'
    ) {
      throw new Error('Backup vault metadata is invalid.');
    }
    const target = backupMotherDir
      ? path.join(backupMotherDir, slugifyVaultName(name, id))
      : getVaultDiskPath(name, id);
    const snapshot = path.resolve(resolvedBackup, 'vaults', id);
    const relativeSnapshot = path.relative(resolvedBackup, snapshot);
    if (relativeSnapshot.startsWith('..') || path.isAbsolute(relativeSnapshot)) {
      throw new Error('Backup vault path escapes the backup directory.');
    }
    const staged = `${target}.rollback-${crypto.randomUUID()}`;
    if (fs.existsSync(snapshot) && (!fs.lstatSync(snapshot).isDirectory() || fs.lstatSync(snapshot).isSymbolicLink())) {
      throw new Error(`Backup vault is not a safe directory: ${id}`);
    }
    return { target, snapshot, snapshotExists: fs.existsSync(snapshot), staged };
  });
  try {
    for (const vault of vaultSnapshots) {
      if (!vault.snapshotExists) continue;
      fs.mkdirSync(path.dirname(vault.target), { recursive: true });
      fs.cpSync(vault.snapshot, vault.staged, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
    }
  } catch (error) {
    fs.rmSync(temporaryDatabase, { force: true });
    for (const vault of vaultSnapshots) {
      fs.rmSync(vault.staged, { recursive: true, force: true });
    }
    throw error;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const targets = [
    resolvedDatabase,
    `${resolvedDatabase}-wal`,
    `${resolvedDatabase}-shm`,
    path.join(resolvedRoot, 'storage-config.json'),
  ];
  const preserved: Array<{ source: string; saved: string }> = [];
  const installed: string[] = [];
  let temporaryConfig: string | null = null;
  store.db.close();
  try {
    for (const target of targets) {
      if (!fs.existsSync(target)) continue;
      const saved = `${target}.pre-rollback-${stamp}`;
      fs.renameSync(target, saved);
      preserved.push({ source: target, saved });
    }
    fs.renameSync(temporaryDatabase, resolvedDatabase);
    installed.push(resolvedDatabase);
    if (fs.existsSync(configBackup)) {
      temporaryConfig = `${path.join(resolvedRoot, 'storage-config.json')}.rollback-${crypto.randomUUID()}`;
      fs.copyFileSync(configBackup, temporaryConfig);
      fs.renameSync(temporaryConfig, path.join(resolvedRoot, 'storage-config.json'));
      installed.push(path.join(resolvedRoot, 'storage-config.json'));
    }
    for (const vault of vaultSnapshots) {
      if (fs.existsSync(vault.target)) {
        const saved = `${vault.target}.pre-rollback-${stamp}`;
        fs.renameSync(vault.target, saved);
        preserved.push({ source: vault.target, saved });
      }
      if (vault.snapshotExists) {
        fs.renameSync(vault.staged, vault.target);
        installed.push(vault.target);
      }
    }
    assertDatabaseIntegrity(resolvedDatabase);
  } catch (error) {
    fs.rmSync(temporaryDatabase, { force: true });
    if (temporaryConfig) fs.rmSync(temporaryConfig, { force: true });
    for (const target of installed.reverse()) {
      fs.rmSync(target, { recursive: true, force: true });
    }
    for (const item of preserved.reverse()) {
      if (fs.existsSync(item.saved)) fs.renameSync(item.saved, item.source);
    }
    for (const vault of vaultSnapshots) {
      fs.rmSync(vault.staged, { recursive: true, force: true });
    }
    throw error;
  }

  for (const vault of vaultSnapshots) {
    fs.rmSync(vault.staged, { recursive: true, force: true });
  }
  return { restored: true, restartRequired: true };
}
