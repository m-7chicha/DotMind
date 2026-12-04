import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  atomicWriteMarkdown,
  detectAndPreserveConflict,
  getOpenConflicts,
  loadOpenConflicts,
  parseMarkdownDocument,
  reconcileVaultMarkdown,
  rebuildVaultIndex,
  resolveConflict,
  sha256Content,
  writeMarkdownFile,
} from '../src/server/markdownVault.ts';
import { DotMindDatabase } from '../src/server/db.ts';
import {
  executeMarkdownMigration,
  previewMarkdownMigration,
  rollbackMarkdownMigration,
  createMigrationBackup,
} from '../src/server/vaultMigration.ts';
import { markdownToTiptapDoc, tiptapDocToMarkdown } from '../src/editor/markdownBridge.ts';

test('Markdown vault writes portable frontmatter and rebuilds from files', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-vault-'));
  const notePath = path.join(vault, '02 Research', 'Local Models.md');
  atomicWriteMarkdown(notePath, {
    title: 'Local Models',
    created: '2026-12-04',
    tags: ['research', 'ai'],
    type: 'Research',
    dotmind: { id: 'node_local_models' },
  }, '# Local Models\n\nSee [[Neural Networks]] and [[Missing Note]].\n');

  const parsed = parseMarkdownDocument(notePath, vault);
  assert.equal(parsed.frontmatter.title, 'Local Models');
  assert.match(parsed.raw, /^---\n/);
  assert.match(parsed.body, /# Local Models/);

  const rebuilt = rebuildVaultIndex(vault);
  assert.equal(rebuilt.documents.length, 1);
  assert.ok(rebuilt.issues.some((issue) => issue.code === 'broken_link'));
});

test('Deleting the rebuildable index leaves Markdown knowledge intact', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-vault-'));
  const notePath = path.join(vault, 'Note.md');
  atomicWriteMarkdown(notePath, { title: 'Portable Note', tags: [] }, 'Readable body.\n');
  fs.mkdirSync(path.join(vault, '.dotmind'), { recursive: true });
  fs.writeFileSync(path.join(vault, '.dotmind', 'index.db'), 'index-only');
  fs.rmSync(path.join(vault, '.dotmind', 'index.db'));

  assert.equal(fs.readFileSync(notePath, 'utf8').includes('Readable body'), true);
  assert.equal(rebuildVaultIndex(vault).documents.length, 1);
});

test('WYSIWYG Markdown round trip preserves headings, lists, tasks, tables and links', () => {
  const source = [
    '# Heading',
    '',
    'A **bold** and *italic* paragraph.',
    '',
    '- [ ] Open task',
    '- [x] Done task',
    '',
    '| Name | Status |',
    '| --- | --- |',
    '| Alpha | Ready |',
    '',
    'See [[Neural Networks]] and [External](https://example.com).',
  ].join('\n');
  const json = markdownToTiptapDoc(source);
  const markdown = tiptapDocToMarkdown(json);
  assert.match(markdown, /# Heading/);
  assert.match(markdown, /\*\*bold\*\*/);
  assert.match(markdown, /\*italic\*/);
  assert.match(markdown, /- \[ \] Open task/);
  assert.match(markdown, /- \[x\] Done task/);
  assert.match(markdown, /\| Name \| Status \|/);
  assert.match(markdown, /\[\[Neural Networks\]\]/);
  assert.match(markdown, /\[External\]\(https:\/\/example\.com\)/);
});

test('External Markdown create, edit, move and delete reconcile into the index', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_external', 'External Vault', '', new Date().toISOString());
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-external-'));
  const notePath = path.join(vault, 'Inbox', 'External.md');
  atomicWriteMarkdown(notePath, {
    title: 'External',
    tags: ['external'],
    type: 'Note',
  }, '# External\n\nFirst version.\n');

  const result = reconcileVaultMarkdown(store, 'vault_external', vault);
  assert.equal(result.created, 1);
  const node = store.listNodes().find((item) => item.title === 'External');
  assert.ok(node);

  atomicWriteMarkdown(notePath, {
    title: 'External Renamed',
    tags: ['external', 'edited'],
    type: 'Note',
  }, '# External Renamed\n\nSecond version.\n');
  const editResult = reconcileVaultMarkdown(store, 'vault_external', vault);
  assert.equal(editResult.updated, 1);
  assert.equal(store.getNode(node!.id)?.title, 'External Renamed');

  fs.rmSync(notePath);
  const deleteResult = reconcileVaultMarkdown(store, 'vault_external', vault);
  assert.equal(deleteResult.deleted, 1);
});

test('External Markdown rebuild keeps backlinks, search, frontmatter metadata and attachment files consistent', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_rebuild', 'Rebuild Vault', '', new Date().toISOString());
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-rebuild-'));
  atomicWriteMarkdown(path.join(vault, 'Target.md'), {
    title: 'Target',
    tags: ['target'],
    type: 'Note',
    dotmind: { id: 'target_note' },
  }, 'Target body.');
  atomicWriteMarkdown(path.join(vault, 'Source.md'), {
    title: 'Source',
    tags: ['source'],
    type: 'Note',
    priority: 'high',
    dotmind: {
      id: 'source_note',
      relationships: [{
        id: 'rel_from_markdown',
        to: '[[Target]]',
        type: 'Related to',
        explanation: 'Explicit Markdown relationship',
        provenance: 'imported',
        confidence: 0.9,
        verification: 'verified',
      }],
    },
  }, 'Searchable rebuild marker. See [[Target]].');
  fs.mkdirSync(path.join(vault, 'attachments'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'attachments', 'diagram.png'), Buffer.from([1, 2, 3]));

  const rebuilt = rebuildVaultIndex(vault);
  assert.deepEqual(rebuilt.attachments, ['attachments/diagram.png']);
  const result = reconcileVaultMarkdown(store, 'vault_rebuild', vault);
  assert.equal(result.created, 2);
  assert.equal(store.search('rebuild marker', 'fulltext')[0]?.node.id, 'source_note');
  assert.ok(store.getBacklinks('target_note').some((item) => item.sourceNodeId === 'source_note'));
  assert.ok(store.listRelationships().some((item) => item.id === 'rel_from_markdown'));
  assert.equal(store.getNode('source_note')?.metadata.priority, 'high');

  const oldPath = path.join(vault, 'Source.md');
  const movedPath = path.join(vault, 'Research', 'Source moved.md');
  fs.mkdirSync(path.dirname(movedPath), { recursive: true });
  fs.renameSync(oldPath, movedPath);
  atomicWriteMarkdown(movedPath, {
    title: 'Source moved',
    tags: ['source', 'moved'],
    type: 'Note',
    priority: 'urgent',
    dotmind: { id: 'source_note' },
  }, 'Searchable rebuild marker remains.');
  const moved = reconcileVaultMarkdown(store, 'vault_rebuild', vault);
  assert.equal(moved.created, 0);
  assert.equal(store.getNode('source_note')?.title, 'Source moved');
  assert.equal(store.getNode('source_note')?.metadata.priority, 'urgent');
  assert.ok(store.listRelationships().some((item) => item.sourceId === 'source_note'));

  fs.rmSync(movedPath);
  const deleted = reconcileVaultMarkdown(store, 'vault_rebuild', vault);
  assert.equal(deleted.deleted, 1);
  assert.equal(store.getNode('source_note'), null);
  const trashRoot = path.join(vault, '.dotmind', 'trash');
  assert.ok(fs.readdirSync(trashRoot).some((name) => name.startsWith('source_note-') && name.endsWith('.md')));
});

test('Simultaneous edits are persisted as conflicts and Keep Both retains both files', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-conflict-'));
  const notePath = path.join(vault, 'Conflict.md');
  const original = 'Original version.\n';
  const external = 'External application version.\n';
  const dotmind = 'DotMind editor version.\n';
  atomicWriteMarkdown(notePath, { title: 'Conflict', dotmind: { id: 'conflict_note' } }, original);
  const baseline = sha256Content(fs.readFileSync(notePath));
  atomicWriteMarkdown(notePath, { title: 'Conflict', dotmind: { id: 'conflict_note' } }, external);

  const conflict = detectAndPreserveConflict({
    vaultRoot: vault,
    absolutePath: notePath,
    dotmindBuffer: dotmind,
    lastIndexedSha256: baseline,
  });
  assert.ok(conflict);
  assert.equal(fs.readFileSync(notePath, 'utf8').includes('External application'), true);
  assert.equal(fs.existsSync(path.join(vault, '.dotmind', 'conflicts', `${conflict.id}.json`)), true);

  const reopenedConflicts = getOpenConflicts();
  assert.ok(reopenedConflicts.some((item) => item.id === conflict.id));
  loadOpenConflicts([vault]);
  const result = resolveConflict(conflict.id, 'keep-both');
  assert.equal(result.resolved, true);
  assert.equal(fs.readFileSync(notePath, 'utf8').includes('External application'), true);
  assert.ok(result.resolvedPath && fs.readFileSync(result.resolvedPath, 'utf8').includes('DotMind editor'));
});

test('Atomic Markdown writes refuse stale hashes and leave the external version untouched', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-atomic-'));
  const notePath = path.join(vault, 'Note.md');
  fs.writeFileSync(notePath, 'External write.\n');
  assert.throws(() => writeMarkdownFile(notePath, 'DotMind write.\n', sha256Content('Old content.\n')), /changed during save/);
  assert.equal(fs.readFileSync(notePath, 'utf8'), 'External write.\n');
  assert.deepEqual(fs.readdirSync(vault), ['Note.md']);
});

test('Interrupted atomic writes leave the previous note valid and ignore temp remnants in the index', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-interrupted-'));
  const notePath = path.join(vault, 'Note.md');
  fs.writeFileSync(notePath, 'Complete previous note.\n');
  fs.writeFileSync(`${notePath}.dotmind-tmp-123-${crypto.randomUUID()}`, 'Partial interrupted content');
  const rebuilt = rebuildVaultIndex(vault);
  assert.equal(rebuilt.documents.length, 1);
  assert.equal(rebuilt.documents[0].body, 'Complete previous note.\n');
  assert.deepEqual(rebuilt.attachments, []);
});

test('Migration backup is complete, verified and restores a real SQLite database', () => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-migration-'));
  const previousDataDir = process.env.DOTMIND_DATA_DIR;
  const previousConfigDir = process.env.DOTMIND_CONFIG_DIR;
  process.env.DOTMIND_DATA_DIR = dataRoot;
  process.env.DOTMIND_CONFIG_DIR = dataRoot;
  const sourceDatabase = path.join(dataRoot, 'dotmind.db');
  const store = new DotMindDatabase(sourceDatabase);
  const vault = store.createVault('Migration Vault');
  const node = store.createNode({
    vaultId: vault.id,
    type: 'Decision',
    title: 'Preserve Knowledge',
    content: 'SQLite data is migrated into Markdown.',
  });
  const preview = previewMarkdownMigration(store, sourceDatabase, dataRoot, vault.id);
  assert.equal(preview.previewOnly, true);
  assert.equal(preview.nodeCount, 1);
  const sourceVaultFile = path.join(preview.destination, 'external.md');
  fs.writeFileSync(sourceVaultFile, 'Original vault file.\n');

  const backup = createMigrationBackup(store, sourceDatabase, dataRoot);
  assert.equal(fs.existsSync(backup.databaseBackup), true);
  assert.equal(fs.existsSync(backup.manifestPath), true);
  assert.equal(
    fs.readFileSync(path.join(backup.backupDirectory, 'vaults', vault.id, 'external.md'), 'utf8'),
    'Original vault file.\n',
  );
  assert.ok(backup.sha256['dotmind.db']);
  const manifest = JSON.parse(fs.readFileSync(backup.manifestPath, 'utf8')) as { sha256: Record<string, string> };
  assert.equal(manifest.sha256['dotmind.db'], backup.sha256['dotmind.db']);
  const backupVaultFile = path.join(backup.backupDirectory, 'vaults', vault.id, 'external.md');
  fs.writeFileSync(backupVaultFile, 'Tampered backup.\n');
  assert.throws(
    () => rollbackMarkdownMigration(store, sourceDatabase, dataRoot, backup.backupDirectory),
    /integrity verification failed/,
  );
  assert.equal(store.getNode(node.id)?.content, 'SQLite data is migrated into Markdown.');
  fs.writeFileSync(backupVaultFile, 'Original vault file.\n');

  const conflictPath = path.join(preview.destination, 'Preserve Knowledge.md');
  fs.writeFileSync(conflictPath, 'A conflicting file.\n');
  assert.ok(previewMarkdownMigration(store, sourceDatabase, dataRoot, vault.id).conflicts.length > 0);
  assert.throws(() => executeMarkdownMigration(store, sourceDatabase, dataRoot, vault.id), /conflict/);
  fs.rmSync(conflictPath);
  const result = executeMarkdownMigration(store, sourceDatabase, dataRoot, vault.id);
  assert.equal(result.verified, true);
  assert.equal(fs.existsSync(path.join(preview.destination, 'Preserve Knowledge.md')), true);

  fs.writeFileSync(path.join(preview.destination, 'created-after-backup.md'), 'Keep newer data.\n');
  store.createNode({ vaultId: vault.id, type: 'Note', title: 'After Backup', content: 'Should disappear from restored index.' });
  const rollback = rollbackMarkdownMigration(store, sourceDatabase, dataRoot, backup.backupDirectory);
  assert.equal(rollback.restored, true);
  assert.equal(rollback.restartRequired, true);
  assert.equal(fs.readFileSync(path.join(preview.destination, 'external.md'), 'utf8'), 'Original vault file.\n');
  assert.equal(fs.existsSync(path.join(preview.destination, 'Preserve Knowledge.md')), false);
  assert.equal(fs.existsSync(path.join(preview.destination, 'created-after-backup.md')), false);
  const preservedVault = fs.readdirSync(path.dirname(preview.destination))
    .find((entry) => entry.startsWith(`${path.basename(preview.destination)}.pre-rollback-`));
  assert.ok(preservedVault);
  assert.equal(
    fs.readFileSync(path.join(path.dirname(preview.destination), preservedVault!, 'created-after-backup.md'), 'utf8'),
    'Keep newer data.\n',
  );
  const restored = new DotMindDatabase(sourceDatabase);
  assert.equal(restored.getNode(node.id)?.content, 'SQLite data is migrated into Markdown.');
  assert.equal(restored.getNodeByTitle('After Backup'), null);
  assert.deepEqual(restored.getIntegrityStatus(), { ok: true, detail: 'ok' });
  restored.db.close();

  if (previousDataDir === undefined) delete process.env.DOTMIND_DATA_DIR;
  else process.env.DOTMIND_DATA_DIR = previousDataDir;
  if (previousConfigDir === undefined) delete process.env.DOTMIND_CONFIG_DIR;
  else process.env.DOTMIND_CONFIG_DIR = previousConfigDir;
});
