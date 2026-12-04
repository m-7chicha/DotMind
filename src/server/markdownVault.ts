import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { DotMindDatabase } from './db.ts';
import type { KnowledgeNode, NodeType, RelationshipType } from '../shared/types.ts';

export interface MarkdownDocument {
  frontmatter: Record<string, unknown>;
  body: string;
  raw: string;
  relativePath: string;
  absolutePath: string;
  sha256: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface VaultIndexIssue {
  code: 'duplicate_id' | 'duplicate_title' | 'broken_link' | 'unsupported_frontmatter';
  path?: string;
  message: string;
}

export interface VaultRebuildResult {
  documents: MarkdownDocument[];
  attachments: string[];
  issues: VaultIndexIssue[];
  totalBytes: number;
}

export interface ReconciliationResult {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  brokenLinks: number;
  issueCount: number;
}

export interface ConflictRecord {
  id: string;
  vaultRoot: string;
  relativePath: string;
  absolutePath: string;
  fileSha256: string;
  dotmindBufferSha256: string;
  lastIndexedSha256: string;
  dotmindCopyPath: string;
  externalCopyPath: string;
  detectedAt: string;
  resolved: boolean;
  dotmindPreview: string;
  externalPreview: string;
  externalMissing: boolean;
}

const openConflictCopies = new Map<string, ConflictRecord>();
const dotmindWriteEchoes = new Map<string, { sha256: string; expiresAt: number }>();
const indexedFileHashes = new Map<string, string>();

export function markDotMindWriteEcho(absolutePath: string, sha256: string): void {
  dotmindWriteEchoes.set(path.resolve(absolutePath), {
    sha256,
    expiresAt: Date.now() + 5000,
  });
}

export function isDotMindWriteEcho(absolutePath: string, sha256: string): boolean {
  const resolved = path.resolve(absolutePath);
  const echo = dotmindWriteEchoes.get(resolved);
  if (!echo) return false;
  if (echo.expiresAt < Date.now()) {
    dotmindWriteEchoes.delete(resolved);
    return false;
  }
  if (echo.sha256 === sha256) {
    dotmindWriteEchoes.delete(resolved);
    return true;
  }
  return false;
}

export function rememberIndexedHash(absolutePath: string, sha256: string): void {
  indexedFileHashes.set(path.resolve(absolutePath), sha256);
}

export function getIndexedHash(absolutePath: string): string | null {
  return indexedFileHashes.get(path.resolve(absolutePath)) ?? null;
}

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function sha256Content(value: string | Buffer): string {
  return sha256(value);
}

export function writeMarkdownFile(
  absolutePath: string,
  content: string,
  expectedSha256?: string,
): string {
  const exists = fs.existsSync(absolutePath);
  const currentSha256 = exists ? sha256(fs.readFileSync(absolutePath)) : sha256(Buffer.alloc(0));
  if (expectedSha256 === undefined && exists) {
    throw new Error('Markdown file already exists; refusing to overwrite it.');
  }
  if (expectedSha256 !== undefined && currentSha256 !== expectedSha256) {
    throw new Error('Markdown file changed during save; refusing to overwrite the newer version.');
  }

  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  const temporaryPath = `${absolutePath}.dotmind-tmp-${process.pid}-${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    if (expectedSha256 === undefined) {
      fs.linkSync(temporaryPath, absolutePath);
      fs.unlinkSync(temporaryPath);
    } else {
      const currentAtCommit = fs.existsSync(absolutePath)
        ? sha256(fs.readFileSync(absolutePath))
        : sha256(Buffer.alloc(0));
      if (currentAtCommit !== expectedSha256) {
        throw new Error('Markdown file changed during save; refusing to overwrite the newer version.');
      }
      fs.renameSync(temporaryPath, absolutePath);
    }
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
  return sha256(content);
}

function splitFrontmatter(raw: string): { frontmatter: Record<string, unknown>; body: string } {
  if (!raw.startsWith('---\n') && !raw.startsWith('---\r\n')) {
    return { frontmatter: {}, body: raw };
  }
  const normalized = raw.replace(/\r\n/g, '\n');
  const end = normalized.indexOf('\n---\n', 4);
  if (end < 0) return { frontmatter: {}, body: raw };
  const yamlText = normalized.slice(4, end);
  const body = normalized.slice(end + 5);
  try {
    const parsed = YAML.parse(yamlText);
    return {
      frontmatter: parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {},
      body,
    };
  } catch {
    return { frontmatter: {}, body: raw };
  }
}

export function parseMarkdownDocument(
  absolutePath: string,
  vaultRoot: string,
): MarkdownDocument {
  const raw = fs.readFileSync(absolutePath, 'utf8');
  const normalized = raw.replace(/\r\n/g, '\n');
  const split = splitFrontmatter(normalized);
  const stat = fs.statSync(absolutePath);
  return {
    frontmatter: split.frontmatter,
    body: split.body,
    raw,
    relativePath: path.relative(vaultRoot, absolutePath).replace(/\\/g, '/'),
    absolutePath,
    sha256: sha256(raw),
    mtimeMs: stat.mtimeMs,
    sizeBytes: stat.size,
  };
}

export function serializeMarkdownDocument(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  const clean = Object.fromEntries(
    Object.entries(frontmatter).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(clean).length === 0) return body.replace(/^\n/, '');
  const yamlText = YAML.stringify(clean, { lineWidth: 0 }).trimEnd();
  return `---\n${yamlText}\n---\n\n${body.replace(/^\n/, '')}`;
}

export function atomicWriteMarkdown(
  absolutePath: string,
  frontmatter: Record<string, unknown>,
  body: string,
): void {
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  const content = serializeMarkdownDocument(frontmatter, body);
  const temporaryPath = `${absolutePath}.dotmind-tmp-${process.pid}-${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporaryPath, absolutePath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
}

function walkFiles(root: string, predicate: (relativePath: string) => boolean): string[] {
  if (!fs.existsSync(root)) return [];
  const result: string[] = [];
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.includes('.dotmind-tmp-') || entry.name.includes('.dotmind-resolve-')) continue;
      if (entry.name === '.dotmind') continue;
      const absolutePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(absolutePath);
      } else if (entry.isFile()) {
        const relativePath = path.relative(root, absolutePath).replace(/\\/g, '/');
        if (predicate(relativePath)) result.push(absolutePath);
      }
    }
  };
  visit(root);
  return result.sort((a, b) => a.localeCompare(b));
}

function ensureFolderChain(
  store: DotMindDatabase,
  vaultId: string,
  relativeDirectory: string,
): string | null {
  if (!relativeDirectory || relativeDirectory === '.') return null;
  const parts = relativeDirectory.replace(/\\/g, '/').split('/').filter(Boolean);
  let parentId: string | null = null;
  for (const name of parts) {
    const existing = store.listFolders(vaultId).find((folder) =>
      folder.vaultId === vaultId &&
      folder.parentId === parentId &&
      folder.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const created = store.createFolder({
      vaultId,
      parentId,
      name,
      isDemo: false,
    });
    parentId = created.id;
  }
  return parentId;
}

export function reconcileVaultMarkdown(
  store: DotMindDatabase,
  vaultId: string,
  vaultRoot: string,
): ReconciliationResult {
  const rebuilt = rebuildVaultIndex(vaultRoot);
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let deleted = 0;
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  const indexedDocuments: MarkdownDocument[] = [];

  for (const document of rebuilt.documents) {
    indexedDocuments.push(document);
    seenPaths.add(document.relativePath);
    const dotmind =
      document.frontmatter.dotmind &&
      typeof document.frontmatter.dotmind === 'object' &&
      !Array.isArray(document.frontmatter.dotmind)
        ? document.frontmatter.dotmind as Record<string, unknown>
        : {};
    const existingId =
      typeof dotmind.id === 'string' && dotmind.id.trim()
        ? dotmind.id.trim()
        : null;
    const title =
      typeof document.frontmatter.title === 'string' && document.frontmatter.title.trim()
        ? document.frontmatter.title.trim()
        : path.basename(document.relativePath, path.extname(document.relativePath));
    const tags = Array.isArray(document.frontmatter.tags)
      ? document.frontmatter.tags.map((tag) => String(tag))
      : typeof document.frontmatter.tags === 'string'
        ? document.frontmatter.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
        : [];
    const type =
      typeof document.frontmatter.type === 'string' && document.frontmatter.type.trim()
        ? document.frontmatter.type as NodeType
        : 'Note';
    const relativeDirectory = path.posix.dirname(document.relativePath);
    const folderId = ensureFolderChain(store, vaultId, relativeDirectory);
    const metadataDotmind = {
      ...dotmind,
      id: existingId ?? `md_${sha256(document.relativePath).slice(0, 12)}`,
      path: document.relativePath,
    };
    const id = typeof metadataDotmind.id === 'string'
      ? metadataDotmind.id
      : `md_${sha256(document.relativePath).slice(0, 12)}`;
    seenIds.add(id);
    const existing = store.getNode(id);
    const commonMetadata = {
      ...document.frontmatter,
      dotmind: metadataDotmind,
    };
    if (existing) {
      if (
        existing.title === title &&
        existing.content === document.body &&
        JSON.stringify(existing.tags) === JSON.stringify(tags) &&
        existing.folderId === folderId &&
        existing.type === type &&
        JSON.stringify(existing.metadata) === JSON.stringify(commonMetadata)
      ) {
        unchanged++;
      } else {
        store.updateNode(id, {
          title,
          content: document.body,
          tags,
          type,
          folderId,
          metadata: commonMetadata,
          skipVersion: false,
          editedBy: 'External Markdown change',
        });
        updated++;
      }
    } else {
      store.createNode({
        id,
        vaultId,
        folderId,
        type,
        title,
        content: document.body,
        tags,
        metadata: commonMetadata,
        origin: 'external_markdown',
        author: 'External Editor',
        verificationStatus: 'verified',
        isDemo: false,
      });
      created++;
    }
    rememberIndexedHash(document.absolutePath, document.sha256);
  }

  for (const document of indexedDocuments) {
    const dotmind =
      document.frontmatter.dotmind &&
      typeof document.frontmatter.dotmind === 'object' &&
      !Array.isArray(document.frontmatter.dotmind)
        ? document.frontmatter.dotmind as Record<string, unknown>
        : {};
    if (!Array.isArray(dotmind.relationships)) continue;
    const sourceId = typeof dotmind.id === 'string' ? dotmind.id : '';
    if (!sourceId) continue;
    const specs = dotmind.relationships.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)),
    );
    const currentRelationships = store.listRelationships().filter((relationship) =>
      relationship.sourceId === sourceId && relationship.provenance === 'imported',
    );
    const desiredIds = new Set<string>();
    for (const spec of specs) {
      const targetRef = typeof spec.to === 'string' ? spec.to : '';
      const targetTitle = targetRef.match(/^\[\[([^\]|#]+)/)?.[1]?.trim() ?? targetRef.trim();
      const target = store.listNodes().find((node) =>
        node.vaultId === vaultId && node.title.toLowerCase() === targetTitle.toLowerCase(),
      );
      if (!target) {
        rebuilt.issues.push({
          code: 'broken_link',
          path: document.relativePath,
          message: `Unresolved Markdown relationship target "${targetTitle}".`,
        });
        continue;
      }
      const id = typeof spec.id === 'string' && spec.id.trim()
        ? spec.id
        : `rel_md_${sha256(`${sourceId}:${target.id}:${String(spec.type ?? 'Related')}`).slice(0, 16)}`;
      desiredIds.add(id);
      const current = store.listRelationships().find((relationship) => relationship.id === id);
      const type = typeof spec.type === 'string' ? spec.type as RelationshipType : 'Related to';
      const explanation = typeof spec.explanation === 'string' ? spec.explanation : '';
      const confidence = typeof spec.confidence === 'number' ? spec.confidence : 1;
      const verificationStatus = spec.verification === 'suggested' ? 'suggested' : 'verified';
      if (
        current &&
        current.targetId === target.id &&
        current.type === type &&
        current.explanation === explanation &&
        current.confidence === confidence &&
        current.verificationStatus === verificationStatus
      ) continue;
      if (current) store.deleteRelationship(current.id);
      store.createRelationship({
        id,
        sourceId,
        targetId: target.id,
        type,
        explanation,
        provenance: 'imported',
        confidence,
        verificationStatus,
      });
    }
    for (const relationship of currentRelationships) {
      if (!desiredIds.has(relationship.id)) store.deleteRelationship(relationship.id);
    }
  }

  for (const id of seenIds) {
    const node = store.getNode(id);
    if (node?.content.includes('[[')) {
      store.updateNode(id, { content: node.content, skipVersion: true });
    }
  }

  for (const existing of store.listNodes()) {
    if (existing.vaultId !== vaultId || existing.isDemo) continue;
    const storedPath =
      existing.metadata?.dotmind &&
      typeof existing.metadata.dotmind === 'object' &&
      !Array.isArray(existing.metadata.dotmind)
        ? (existing.metadata.dotmind as Record<string, unknown>).path
        : undefined;
    if (typeof storedPath === 'string' && !seenPaths.has(storedPath)) {
      const deletedAt = new Date().toISOString().replace(/[:.]/g, '-');
      const trashRoot = path.join(vaultRoot, '.dotmind', 'trash');
      const recoveryPath = path.join(trashRoot, `${existing.id}-${deletedAt}.md`);
      const dotmind =
        existing.metadata?.dotmind &&
        typeof existing.metadata.dotmind === 'object' &&
        !Array.isArray(existing.metadata.dotmind)
          ? existing.metadata.dotmind as Record<string, unknown>
          : {};
      const recoveryContent = serializeMarkdownDocument({
        ...existing.metadata,
        title: existing.title,
        tags: existing.tags,
        type: existing.type,
        dotmind: { ...dotmind, id: existing.id, deletedPath: storedPath },
      }, existing.content);
      writeMarkdownFile(recoveryPath, recoveryContent);
      const attachmentRoot = path.join(trashRoot, `${existing.id}-${deletedAt}-attachments`);
      for (const attachment of store.listDocuments().filter((item) => item.nodeId === existing.id)) {
        if (!attachment.fileDataBase64) continue;
        const safeName = path.basename(attachment.filename).replace(/[\u0000-\u001f]/g, '_') || 'attachment';
        fs.mkdirSync(attachmentRoot, { recursive: true });
        fs.writeFileSync(
          path.join(attachmentRoot, safeName),
          Buffer.from(attachment.fileDataBase64, 'base64'),
          { flag: 'wx', mode: 0o600 },
        );
      }
      store.deleteNodePermanent(existing.id);
      deleted++;
    } else if (!seenIds.has(existing.id) && typeof storedPath !== 'string') {
      // Preserve SQLite-only records until a migration explicitly converts them.
      continue;
    }
  }

  return {
    created,
    updated,
    deleted,
    unchanged,
    brokenLinks: rebuilt.issues.filter((issue) => issue.code === 'broken_link').length,
    issueCount: rebuilt.issues.length,
  };
}

export function getOpenConflicts(): ConflictRecord[] {
  return Array.from(openConflictCopies.values()).filter((record) => !record.resolved);
}

export function loadOpenConflicts(vaultRoots: string[]): void {
  for (const vaultRoot of vaultRoots) {
    const conflictDir = path.join(vaultRoot, '.dotmind', 'conflicts');
    if (!fs.existsSync(conflictDir)) continue;
    for (const entry of fs.readdirSync(conflictDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const filePath = path.join(conflictDir, entry.name);
      try {
        const record = JSON.parse(fs.readFileSync(filePath, 'utf8')) as ConflictRecord;
        const absoluteVaultRoot = path.resolve(vaultRoot);
        const expectedNotePath = path.resolve(absoluteVaultRoot, record.relativePath);
        const expectedConflictRoot = path.resolve(absoluteVaultRoot, '.dotmind', 'conflicts') + path.sep;
        if (
          typeof record.id === 'string' &&
          path.resolve(record.vaultRoot) === absoluteVaultRoot &&
          typeof record.relativePath === 'string' &&
          !path.isAbsolute(record.relativePath) &&
          !record.relativePath.split(/[\\/]/).includes('..') &&
          typeof record.absolutePath === 'string' &&
          path.resolve(record.absolutePath) === expectedNotePath &&
          typeof record.dotmindCopyPath === 'string' &&
          path.resolve(record.dotmindCopyPath).startsWith(expectedConflictRoot) &&
          typeof record.externalCopyPath === 'string' &&
          path.resolve(record.externalCopyPath).startsWith(expectedConflictRoot)
        ) {
          openConflictCopies.set(record.id, record);
        }
      } catch (error) {
        console.error(`Unable to load saved conflict record ${filePath}:`, error);
      }
    }
  }
}

function hashFileIfPresent(filePath: string): string {
  return fs.existsSync(filePath) ? sha256(fs.readFileSync(filePath)) : sha256(Buffer.alloc(0));
}

function persistConflict(conflict: ConflictRecord, vaultRoot: string): void {
  const conflictDir = path.join(vaultRoot, '.dotmind', 'conflicts');
  fs.mkdirSync(conflictDir, { recursive: true });
  fs.writeFileSync(
    path.join(conflictDir, `${conflict.id}.json`),
    JSON.stringify(conflict, null, 2),
    { encoding: 'utf8', mode: 0o600 },
  );
}

export function resolveConflict(
  conflictId: string,
  resolution: 'keep-dotmind' | 'keep-external' | 'keep-both',
): { resolved: boolean; resolvedPath?: string } {
  const conflict = openConflictCopies.get(conflictId);
  if (!conflict) return { resolved: false };
  const expectedConflictRoot = path.resolve(conflict.vaultRoot, '.dotmind', 'conflicts') + path.sep;
  if (
    !path.resolve(conflict.absolutePath).startsWith(`${path.resolve(conflict.vaultRoot)}${path.sep}`) ||
    !path.resolve(conflict.dotmindCopyPath).startsWith(expectedConflictRoot) ||
    !path.resolve(conflict.externalCopyPath).startsWith(expectedConflictRoot)
  ) {
    throw new Error('Conflict recovery paths failed vault-boundary validation.');
  }
  if (hashFileIfPresent(conflict.absolutePath) !== conflict.fileSha256) {
    throw new Error('The Markdown file changed again while this conflict was open. Reconcile and resolve the newer conflict first.');
  }

  let resolvedPath = conflict.absolutePath;
  if (resolution === 'keep-both') {
    const raw = fs.readFileSync(conflict.dotmindCopyPath, 'utf8');
    const split = splitFrontmatter(raw);
    const metadata = { ...split.frontmatter };
    const dotmind = metadata.dotmind && typeof metadata.dotmind === 'object' && !Array.isArray(metadata.dotmind)
      ? { ...(metadata.dotmind as Record<string, unknown>) }
      : {};
    const title = typeof metadata.title === 'string' ? metadata.title : path.basename(conflict.relativePath, '.md');
    const nextTitle = `${title} (DotMind conflict)`;
    const nextId = `md_${crypto.randomUUID()}`;
    metadata.title = nextTitle;
    metadata.dotmind = { ...dotmind, id: nextId };
    const directory = path.dirname(conflict.absolutePath);
    const extension = path.extname(conflict.absolutePath) || '.md';
    const stem = path.basename(conflict.absolutePath, extension);
    resolvedPath = path.join(directory, `${stem} (DotMind conflict)${extension}`);
    let suffix = 2;
    while (fs.existsSync(resolvedPath)) {
      resolvedPath = path.join(directory, `${stem} (DotMind conflict ${suffix})${extension}`);
      suffix++;
    }
    atomicWriteMarkdown(resolvedPath, metadata, split.body);
    rememberIndexedHash(resolvedPath, hashFileIfPresent(resolvedPath));
  } else {
    const sourcePath = resolution === 'keep-external'
      ? conflict.externalCopyPath
      : conflict.dotmindCopyPath;
    const tempPath = `${conflict.absolutePath}.dotmind-resolve-${crypto.randomUUID()}`;
    try {
      if (conflict.externalMissing && resolution === 'keep-external') {
        fs.rmSync(conflict.absolutePath, { force: true });
      } else {
        fs.writeFileSync(tempPath, fs.readFileSync(sourcePath), { flag: 'wx', mode: 0o600 });
        if (hashFileIfPresent(conflict.absolutePath) !== conflict.fileSha256) {
          throw new Error('The Markdown file changed while the conflict resolution was being applied.');
        }
        fs.renameSync(tempPath, conflict.absolutePath);
      }
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }
    rememberIndexedHash(conflict.absolutePath, hashFileIfPresent(conflict.absolutePath));
  }

  conflict.resolved = true;
  persistConflict(conflict, conflict.vaultRoot);
  return { resolved: true, resolvedPath };
}

export function detectAndPreserveConflict(input: {
  vaultRoot: string;
  absolutePath: string;
  dotmindBuffer: string;
  lastIndexedSha256: string;
  force?: boolean;
}): ConflictRecord | null {
  const externalMissing = !fs.existsSync(input.absolutePath);
  const raw = externalMissing ? Buffer.alloc(0) : fs.readFileSync(input.absolutePath);
  const fileSha256 = sha256(raw);
  const dotmindSha256 = sha256(input.dotmindBuffer);
  const diskChanged = fileSha256 !== input.lastIndexedSha256;
  if ((!diskChanged && !input.force) || fileSha256 === dotmindSha256) return null;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = crypto.randomUUID();
  const conflictDir = path.join(input.vaultRoot, '.dotmind', 'conflicts');
  fs.mkdirSync(conflictDir, { recursive: true });
  const basename = path.basename(input.absolutePath, path.extname(input.absolutePath));
  const dotmindCopyPath = path.join(conflictDir, `${stamp}-${id}-${basename}-dotmind.md`);
  const externalCopyPath = path.join(conflictDir, `${stamp}-${id}-${basename}-external.md`);
  fs.writeFileSync(dotmindCopyPath, input.dotmindBuffer, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  fs.writeFileSync(externalCopyPath, raw, { mode: 0o600, flag: 'wx' });
  const conflict: ConflictRecord = {
    id,
    vaultRoot: input.vaultRoot,
    relativePath: path.relative(input.vaultRoot, input.absolutePath).replace(/\\/g, '/'),
    absolutePath: input.absolutePath,
    fileSha256,
    dotmindBufferSha256: dotmindSha256,
    lastIndexedSha256: input.lastIndexedSha256,
    dotmindCopyPath,
    externalCopyPath,
    detectedAt: new Date().toISOString(),
    resolved: false,
    dotmindPreview: input.dotmindBuffer.slice(0, 1200),
    externalPreview: raw.toString('utf8').slice(0, 1200),
    externalMissing,
  };
  openConflictCopies.set(conflict.id, conflict);
  persistConflict(conflict, input.vaultRoot);
  return conflict;
}

export function rebuildVaultIndex(vaultRoot: string): VaultRebuildResult {
  const markdownPaths = walkFiles(vaultRoot, (relativePath) =>
    /\.md$/i.test(relativePath),
  );
  const attachmentPaths = walkFiles(vaultRoot, (relativePath) =>
    !/\.md$/i.test(relativePath),
  );
  const documents = markdownPaths.map((filePath) =>
    parseMarkdownDocument(filePath, vaultRoot),
  );
  const issues: VaultIndexIssue[] = [];
  const idMap = new Map<string, string>();
  const titleMap = new Map<string, string[]>();

  for (const document of documents) {
    const dotmind = document.frontmatter.dotmind;
    if (dotmind && typeof dotmind === 'object' && !Array.isArray(dotmind)) {
      const id = (dotmind as Record<string, unknown>).id;
      if (typeof id === 'string' && id.trim()) {
        const previous = idMap.get(id);
        if (previous) {
          issues.push({
            code: 'duplicate_id',
            path: document.relativePath,
            message: `Duplicate DotMind ID "${id}" also used by "${previous}".`,
          });
        } else {
          idMap.set(id, document.relativePath);
        }
      }
    }
    const title =
      typeof document.frontmatter.title === 'string'
        ? document.frontmatter.title.trim().toLowerCase()
        : path.basename(document.relativePath, path.extname(document.relativePath)).trim().toLowerCase();
    const paths = titleMap.get(title) ?? [];
    paths.push(document.relativePath);
    titleMap.set(title, paths);
  }

  for (const [title, paths] of titleMap) {
    if (paths.length > 1) {
      issues.push({
        code: 'duplicate_title',
        message: `Duplicate title "${title}" found in: ${paths.join(', ')}`,
      });
    }
  }

  const knownPaths = new Set(documents.map((document) => document.relativePath));
  const knownTitles = new Set(titleMap.keys());
  for (const document of documents) {
    const wikilinkRegex = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
    let match: RegExpExecArray | null;
    while ((match = wikilinkRegex.exec(document.body)) !== null) {
      const target = match[1].trim();
      if (!target) continue;
      const candidatePath = path
        .resolve(vaultRoot, path.dirname(document.relativePath), `${target}.md`)
        .replace(/\\/g, '/');
      const vaultRelative = path.relative(vaultRoot, candidatePath).replace(/\\/g, '/');
      const rootCandidate = `${target}.md`;
      if (
        !knownPaths.has(vaultRelative) &&
        !knownPaths.has(rootCandidate) &&
        !knownTitles.has(target.trim().toLowerCase())
      ) {
        issues.push({
          code: 'broken_link',
          path: document.relativePath,
          message: `Broken wikilink "[[${target}]]".`,
        });
      }
    }
  }

  return {
    documents,
    attachments: attachmentPaths.map((filePath) =>
      path.relative(vaultRoot, filePath).replace(/\\/g, '/'),
    ),
    issues,
    totalBytes: documents.reduce((sum, document) => sum + document.sizeBytes, 0),
  };
}

