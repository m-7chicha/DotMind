import test from 'node:test';
import assert from 'node:assert/strict';
import { DotMindDatabase } from '../src/server/db.ts';
import {
  analyzeCsvContent,
  convertCsvToSpreadsheetXml,
  processUploadedDocument,
  rebuildDocumentFromSheets,
} from '../src/server/fileProcessor.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildSamplePdfBuffer,
  buildSampleXlsxBuffer,
  createHeavySamplePayloads,
  extractPdfTextFromBase64,
  extractXlsxFromBase64,
  writeStandaloneSampleFiles,
} from '../src/server/documentSamples.ts';
import { sanitizeHtmlForSandbox } from '../src/server/browserSanitizer.ts';
import { seedDemoVaultIfEmpty } from '../src/server/seed.ts';
import { ensureSystemDocumentationNode } from '../src/server/systemDoc.ts';
import {
  createSafeSubdirectory,
  getVaultDiskPath,
  resolveSafeDirectory,
} from '../src/server/storageManager.ts';
import { ANATOMICAL_LOBES, getSystemDocId, isSystemDocNode } from '../src/shared/types.ts';
import {
  isSafeImageSrc,
  isSafeLinkUrl,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
} from '../src/editor/markdownBridge.ts';

test('SQLite FTS5 indexing, versioning, and version restoration', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const node = store.createNode({
    type: 'Decision',
    title: 'Use SQLite WAL Persistence',
    content: 'Initial architecture rationale for single-file vault storage.',
    tags: ['sqlite', 'wal'],
  });

  const hits = store.search('SQLite WAL', 'fulltext');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].node.id, node.id);

  store.updateNode(node.id, {
    content: 'Updated content overwriting initial rationale.',
  });
  const versions = store.getNodeVersions(node.id);
  assert.equal(versions.length, 2);

  const restored = store.restoreNodeVersion(node.id, 1);
  assert.ok(restored);
  assert.equal(restored.content, 'Initial architecture rationale for single-file vault storage.');
});

test('Nested folders, [[wikilink]] edge syncing, live backlinks, duplicate, daily note, and permanent delete', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const parentFolder = store.createFolder({ name: 'Projects' });
  const subFolder = store.createFolder({ name: 'Subtopic', parentId: parentFolder.id });
  const renamed = store.renameFolder(subFolder.id, 'Research Notes');
  assert.equal(renamed?.name, 'Research Notes');

  const targetNote = store.createNode({
    folderId: subFolder.id,
    type: 'Note',
    title: 'Memory Architecture',
    content: 'Core notes on memory.',
  });

  const sourceNote = store.createNode({
    folderId: parentFolder.id,
    type: 'Note',
    title: 'Synthesis Draft',
    content: 'See [[Memory Architecture]] for foundational benchmarks.',
  });

  const backlinks = store.getBacklinks(targetNote.id);
  assert.ok(backlinks.some((b) => b.sourceNodeId === sourceNote.id && b.kind === 'wikilink'));

  const daily = store.getOrCreateDailyNote('2026-12-03');
  assert.equal(daily.title, '2026-12-03');
  const dailyAgain = store.getOrCreateDailyNote('2026-12-03');
  assert.equal(dailyAgain.id, daily.id);

  const dup = store.duplicateNode(sourceNote.id);
  assert.ok(dup);
  assert.equal(dup.title, 'Synthesis Draft (Copy)');

  // Deleting subFolder should cleanly re-parent targetNote to parentFolder without deleting the note
  assert.equal(store.deleteFolder(subFolder.id), true);
  assert.equal(store.getNode(targetNote.id)?.folderId, parentFolder.id);

  // Permanent delete removes node cleanly
  assert.equal(store.deleteNodePermanent(dup.id), true);
  assert.equal(store.getNode(dup.id), null);
});


test('CSV pipeline detects delimiter, infers types, flags malformed rows, and exports XML non-destructively', () => {
  const csv = 'id;metric;passed\n1;42.5;true\n2;broken;true;extra_col\n3;19.0;false';
  const analysis = analyzeCsvContent(csv);

  assert.equal(analysis.delimiter, ';');
  assert.equal(analysis.headers.length, 3);
  assert.equal(analysis.columns[0].inferredType, 'number');
  assert.equal(analysis.columns[2].inferredType, 'boolean');
  assert.equal(analysis.malformedRows.length, 1);
  assert.equal(analysis.malformedRows[0].rowNumber, 3);

  const xml = convertCsvToSpreadsheetXml('metrics.csv', analysis, csv);
  assert.ok(xml.includes('Imported Data'));
  assert.ok(xml.includes('Schema Diagnostics'));
});

test('Neural Health identifies orphans and contradictions without mutating nodes', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const n1 = store.createNode({ type: 'Research', title: 'Claim A' });
  const n2 = store.createNode({ type: 'Experiment', title: 'Result B' });
  store.createNode({ type: 'Thought', title: 'Isolated Note' });

  store.createRelationship({
    sourceId: n2.id,
    targetId: n1.id,
    type: 'Contradicts',
    explanation: 'Empirical result falsified claim A.',
  });

  const health = store.computeNeuralHealth();
  assert.equal(health.totalNodes, 3);
  assert.ok(health.issues.some((i) => i.category === 'orphan'));
  assert.ok(health.issues.some((i) => i.category === 'contradiction'));
});

test('Structured docJson metadata persists across saves and version restores', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const initialDoc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Visual Spec' }] },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ship WYSIWYG' }] }],
          },
        ],
      },
    ],
  };

  const node = store.createNode({
    type: 'Note',
    title: 'Visual Spec',
    content: '# Visual Spec\n\n- [x] Ship WYSIWYG',
    metadata: { docJson: initialDoc },
  });

  const updatedDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second revision' }] }],
  };
  const updated = store.updateNode(node.id, {
    content: 'Second revision',
    metadata: { docJson: updatedDoc },
  });
  assert.deepEqual(updated?.metadata.docJson, updatedDoc);

  const restored = store.restoreNodeVersion(node.id, 1);
  assert.ok(restored);
  assert.deepEqual(restored.metadata.docJson, initialDoc);
});

test('Markdown <-> Tiptap bridge converts headings, interactive checklists, tables, DotMind links, and blocks unsafe URLs', () => {
  const md = [
    '# Project Brief',
    '',
    'See [[Memory Architecture]] and [Docs](https://example.com) with **bold** text.',
    '',
    '- [ ] Draft outline',
    '- [x] Finalize review',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    '| Latency | 12ms |',
  ].join('\n');

  const doc = markdownToTiptapDoc(md);
  assert.equal(doc.type, 'doc');
  assert.ok(doc.content?.some((b) => b.type === 'taskList'));
  assert.ok(doc.content?.some((b) => b.type === 'table'));

  const roundtrip = tiptapDocToMarkdown(doc);
  assert.ok(roundtrip.includes('# Project Brief'));
  assert.ok(roundtrip.includes('[[Memory Architecture]]'));
  assert.ok(roundtrip.includes('- [ ] Draft outline'));
  assert.ok(roundtrip.includes('- [x] Finalize review'));
  assert.ok(roundtrip.includes('| Metric | Value |'));
  assert.ok(roundtrip.includes('| Latency | 12ms |'));

  assert.equal(isSafeLinkUrl('javascript:alert(1)'), false);
  assert.equal(isSafeLinkUrl('https://dotmind.local/docs'), true);
  assert.equal(isSafeImageSrc('javascript:alert(1)'), false);
  assert.equal(isSafeImageSrc('data:image/png;base64,iVBORw0KGgo='), true);
});

test('Browser sanitizer preserves meta content attributes, extracts SPA JSON-LD/meta, and strips unsafe markup', () => {
  const spaHtml = `<!doctype html>
  <html>
    <head>
      <title>Mouad Portfolio</title>
      <meta name="description" content="Full-stack engineer portfolio with interactive 3D scenes." />
      <script type="application/ld+json">{"@type":"Person","name":"Mouad Bouguenara","jobTitle":"Software Engineer"}</script>
      <script type="module" src="/assets/index.js"></script>
    </head>
    <body onload="alert(1)">
      <div id="root"></div>
      <a href="javascript:alert(2)">Bad</a>
    </body>
  </html>`;

  const result = sanitizeHtmlForSandbox(spaHtml, 'https://mouad-bouguenara-portfolio.vercel.app/');
  assert.equal(result.isSpaShell, true);
  assert.equal(result.title, 'Mouad Portfolio');
  assert.ok(result.sanitizedHtml.includes('content="Full-stack engineer portfolio'));
  assert.ok(!result.sanitizedHtml.includes('<script'));
  assert.ok(!result.sanitizedHtml.includes('onload='));
  assert.ok(!result.sanitizedHtml.includes('javascript:'));
  assert.ok(result.plainText.includes('Mouad Bouguenara'));
  assert.ok(result.plainText.includes('Software Engineer'));
});

test('PDF and XLSX builders produce valid binary files and round-trip extraction with seeded samples', () => {
  const pdfBuf = buildSamplePdfBuffer('Test Whitepaper', [
    { heading: 'Overview', lines: ['Local-first SQLite architecture.'] },
  ]);
  assert.equal(pdfBuf.subarray(0, 8).toString('latin1'), '%PDF-1.4');
  const pdfText = extractPdfTextFromBase64(pdfBuf.toString('base64'));
  assert.ok(pdfText.includes('Test Whitepaper'));
  assert.ok(pdfText.includes('Local-first SQLite architecture.'));

  const xlsxBuf = buildSampleXlsxBuffer([
    {
      name: 'Metrics',
      rows: [
        ['Engine', 'Latency'],
        ['SQLite', '11.4'],
      ],
    },
  ]);
  assert.equal(xlsxBuf.subarray(0, 2).toString('latin1'), 'PK');
  const xlsxExtracted = extractXlsxFromBase64(xlsxBuf.toString('base64'));
  assert.equal(xlsxExtracted.sheets.length, 1);
  assert.equal(xlsxExtracted.sheets[0].name, 'Metrics');
  assert.deepEqual(xlsxExtracted.sheets[0].rows[1], ['SQLite', '11.4']);

  const processed = processUploadedDocument({
    filename: 'metrics.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    content: '',
    fileDataBase64: xlsxBuf.toString('base64'),
    nodeId: 'node_test',
  });
  assert.equal(processed.record.format, 'XLSX');
  assert.equal(processed.record.sheetPreview?.length, 1);

  const store = new DotMindDatabase(':memory:');
  seedDemoVaultIfEmpty(store);
  const docs = store.listDocuments();
  const pdfDoc = docs.find((d) => d.format === 'PDF' && d.hasBinaryFile);
  const csvDoc = docs.find((d) => d.format === 'CSV' && d.sheetPreview && d.sheetPreview.length > 0);
  const xlsxDoc = docs.find((d) => d.format === 'XLSX' && d.hasBinaryFile && d.sheetPreview?.length === 3);
  assert.ok(pdfDoc && pdfDoc.sizeBytes > 4000);
  assert.ok(csvDoc && csvDoc.rowCount === 102 && csvDoc.sheetPreview![0].rows.length >= 100);
  assert.ok(xlsxDoc && xlsxDoc.rowCount === 206 && xlsxDoc.sheetPreview![0].rows.length === 101);
  assert.ok(store.listFolders().some((f) => f.id === 'fld_datasets' && f.name === '04 Datasets & Files'));
  assert.ok(
    store.listBookmarks().some((b) => b.url === 'https://mouad-bouguenara-portfolio.vercel.app/'),
  );
});

test('Heavy standalone 100-row PDF, XLSX, and CSV payloads generate multi-page PDF and disk files', () => {
  const heavy = createHeavySamplePayloads();
  const pdfLatin = heavy.pdfBuffer.toString('latin1');
  assert.ok(pdfLatin.startsWith('%PDF-1.4'));
  const countMatch = /\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(pdfLatin);
  assert.ok(countMatch && Number(countMatch[1]) >= 3);

  const extractedPdf = extractPdfTextFromBase64(heavy.pdfBuffer.toString('base64'));
  assert.ok(extractedPdf.includes('Appendix - 100-Row Telemetry Verification Matrix'));
  assert.ok(extractedPdf.includes('#100'));

  const extractedXlsx = extractXlsxFromBase64(heavy.xlsxBuffer.toString('base64'));
  assert.equal(extractedXlsx.sheets.length, 3);
  assert.equal(extractedXlsx.sheets[0].name, 'Benchmarks (100 Rows)');
  assert.equal(extractedXlsx.sheets[0].rows.length, 101);
  assert.equal(extractedXlsx.sheets[1].name, 'Edge Audit (100 Rows)');
  assert.equal(extractedXlsx.sheets[1].rows.length, 101);

  const csvAnalysis = analyzeCsvContent(heavy.csvContent);
  assert.equal(csvAnalysis.rowCount, 102);
  assert.equal(csvAnalysis.malformedRows.length, 2);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-samples-'));
  try {
    const written = writeStandaloneSampleFiles(tmpDir);
    assert.equal(written.length, 3);
    for (const filePath of written) {
      assert.ok(fs.existsSync(filePath));
      assert.ok(fs.statSync(filePath).size > 4000);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Project CRUD supports custom projectType, status, color, update, and clean deletion', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const created = store.createProject({
    vaultId: 'vault_local_primary',
    name: 'Robotics Memory Kernel',
    description: 'Telemetry and control kinematics workspace.',
    projectType: 'Robotics',
    status: 'planning',
    color: '#A78BFA',
  });
  assert.equal(created.projectType, 'Robotics');
  assert.equal(created.status, 'planning');
  assert.equal(created.color, '#A78BFA');

  const node = store.createNode({
    type: 'Project',
    title: 'Kinematics Note',
    projectIds: [created.id],
  });
  assert.ok(store.getNode(node.id)?.projectIds.includes(created.id));

  const updated = store.updateProject(created.id, {
    name: 'Robotics Kernel v2',
    projectType: 'Product',
    status: 'active',
    color: '#10B981',
  });
  assert.equal(updated?.name, 'Robotics Kernel v2');
  assert.equal(updated?.projectType, 'Product');
  assert.equal(updated?.status, 'active');

  assert.equal(store.deleteProject(created.id), true);
  assert.equal(store.getProject(created.id), null);
  assert.equal(store.getNode(node.id)?.projectIds.includes(created.id), false);
});

test('rebuildDocumentFromSheets persists edited CSV and binary XLSX tables accurately', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Test Vault', '', new Date().toISOString());

  const csvDoc = processUploadedDocument({
    filename: 'metrics.csv',
    mimeType: 'text/csv',
    content: 'name,score\nalpha,10\nbeta,20',
    nodeId: 'node_csv',
  }).record;

  const { updated: updatedCsv } = rebuildDocumentFromSheets(csvDoc, [
    {
      name: 'metrics.csv',
      rows: [
        ['name', 'score', 'passed'],
        ['alpha', '99', 'true'],
        ['gamma', '42', 'false'],
      ],
    },
  ]);
  assert.equal(updatedCsv.rowCount, 2);
  assert.equal(updatedCsv.sheetPreview?.[0].rows[1][1], '99');
  assert.ok(updatedCsv.rawPreview.includes('gamma,42,false'));

  const xlsxBuf = buildSampleXlsxBuffer([
    {
      name: 'Summary',
      rows: [
        ['Metric', 'Value'],
        ['Throughput', '120'],
      ],
    },
  ]);
  const xlsxDoc = processUploadedDocument({
    filename: 'workbook.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    content: '',
    fileDataBase64: xlsxBuf.toString('base64'),
    nodeId: 'node_xlsx',
  }).record;

  const { updated: updatedXlsx } = rebuildDocumentFromSheets(xlsxDoc, [
    {
      name: 'Summary',
      rows: [
        ['Metric', 'Value'],
        ['Throughput', '480'],
        ['CacheHit', '98%'],
      ],
    },
    {
      name: 'Notes',
      rows: [
        ['Author', 'Comment'],
        ['Owner', 'Verified edited sheet'],
      ],
    },
  ]);
  assert.equal(updatedXlsx.sheetPreview?.length, 2);
  assert.ok(updatedXlsx.fileDataBase64);
  const reParsed = extractXlsxFromBase64(updatedXlsx.fileDataBase64!);
  assert.equal(reParsed.sheets[0].rows[1][1], '480');
  assert.equal(reParsed.sheets[1].name, 'Notes');
  assert.equal(reParsed.sheets[1].rows[1][1], 'Verified edited sheet');
});

test('Big Data brain seed creates >400 distributed anatomical nodes and sparse trim reduces cleanly', () => {
  const store = new DotMindDatabase(':memory:');
  seedDemoVaultIfEmpty(store);

  const allNodes = store.listNodes();
  const allRels = store.listRelationships();
  assert.ok(allNodes.length >= 410, `Expected >= 410 nodes, got ${allNodes.length}`);
  assert.ok(allRels.length >= 800, `Expected >= 800 relationships, got ${allRels.length}`);

  const regionsCovered = new Set(allNodes.map((n) => n.region));
  assert.ok(regionsCovered.has('prefrontal'));
  assert.ok(regionsCovered.has('cerebellum'));
  assert.ok(regionsCovered.has('limbic'));
  assert.ok(regionsCovered.has('occipital'));

  const sparse = store.trimToSparseSample();
  assert.ok(sparse.remainingNodes > 0 && sparse.remainingNodes <= 16);
  assert.ok(store.listNodes().length <= 16);

  store.purgeDemoData();
  assert.equal(store.listNodes().length, 0);
});

test('Auto-distributed brain cortex region spreads new notes across all 6 anatomical lobes and supports manual override', () => {
  const store = new DotMindDatabase(':memory:');
  store.db
    .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
    .run('vault_local_primary', 'Auto Test Vault', '', new Date().toISOString());

  const created = [];
  for (let i = 0; i < 6; i++) {
    created.push(store.createNode({ type: 'Note', title: `Balanced Note ${i + 1}`, content: 'Body' }));
  }

  const covered = new Set(created.map((n) => n.region));
  assert.equal(covered.size, ANATOMICAL_LOBES.length);
  for (const n of created) {
    assert.equal(n.regionAuto, true);
  }

  const manual = store.updateNode(created[0].id, { region: 'occipital', regionAuto: false });
  assert.equal(manual?.region, 'occipital');
  assert.equal(manual?.regionAuto, false);

  const backToAuto = store.updateNode(created[0].id, { region: 'auto', regionAuto: true });
  assert.equal(backToAuto?.regionAuto, true);
});

test('Fixed gold DOT MIND Documentation survives purgeDemoData, trimToSparseSample, and clearVault', () => {
  const store = new DotMindDatabase(':memory:');
  seedDemoVaultIfEmpty(store);
  ensureSystemDocumentationNode(store, 'vault_local_primary');

  const docId = getSystemDocId('vault_local_primary');
  const doc = store.getNode(docId);
  assert.ok(doc);
  assert.equal(isSystemDocNode(doc), true);
  assert.equal(doc.isDemo, false);
  assert.equal(doc.isPinned, true);
  assert.equal(doc.isFavorite, true);
  assert.equal(doc.metadata.accentColor, 'gold');

  const legacyContent = 'Preserve the previous built-in guide as version history.';
  store.updateNode(docId, {
    content: legacyContent,
    metadata: { ...doc.metadata, builtInVersion: '2.0.0' },
    editedBy: 'Local User',
  });
  ensureSystemDocumentationNode(store, 'vault_local_primary');
  assert.ok(store.getNodeVersions(docId).some((version) => version.content === legacyContent));

  store.trimToSparseSample();
  assert.ok(store.getNode(docId));

  store.purgeDemoData();
  assert.ok(store.getNode(docId));

  store.createNode({ type: 'Note', title: 'User Note To Clear', content: 'Temporary' });
  const cleared = store.clearVault('vault_local_primary');
  assert.equal(cleared.removedNodes, 1);
  assert.ok(store.getNode(docId));
});

test('resolveSafeDirectory blocks path traversal escapes outside the allowed data root in web mode', () => {
  const prevDesktop = process.env.DOTMIND_DESKTOP;
  delete process.env.DOTMIND_DESKTOP;
  try {
    assert.throws(() => resolveSafeDirectory('../../etc'));
    assert.throws(() => resolveSafeDirectory('/etc/passwd'));
    assert.throws(() => resolveSafeDirectory('vaults\0bad'));
    const valid = resolveSafeDirectory('vaults/custom-test');
    assert.ok(valid.endsWith(path.join('data', 'vaults', 'custom-test')));
  } finally {
    if (prevDesktop !== undefined) process.env.DOTMIND_DESKTOP = prevDesktop;
  }
});

test('resolveSafeDirectory blocks symlink escapes outside the allowed data root', (t) => {
  const previousDesktop = process.env.DOTMIND_DESKTOP;
  const previousDataDir = process.env.DOTMIND_DATA_DIR;
  const previousConfigDir = process.env.DOTMIND_CONFIG_DIR;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-path-boundary-'));
  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dotmind-path-outside-'));
  delete process.env.DOTMIND_DESKTOP;
  process.env.DOTMIND_DATA_DIR = dataRoot;
  process.env.DOTMIND_CONFIG_DIR = dataRoot;

  try {
    try {
      fs.symlinkSync(outsideRoot, path.join(dataRoot, 'outside-link'), 'dir');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') {
        t.skip('Symlink creation is not permitted in this environment.');
        return;
      }
      throw error;
    }
    assert.throws(
      () => resolveSafeDirectory(path.join(dataRoot, 'outside-link', 'notes')),
      /must stay inside/,
    );
    assert.throws(
      () => createSafeSubdirectory(dataRoot, 'outside-link'),
      /must stay inside|escapes its selected parent/,
    );
    assert.equal(
      resolveSafeDirectory(path.join(dataRoot, 'safe', 'notes')),
      path.join(dataRoot, 'safe', 'notes'),
    );

    const vaultRoot = path.join(dataRoot, 'vaults');
    fs.mkdirSync(vaultRoot);
    const expectedVaultDir = getVaultDiskPath('Linked Vault', 'vault_test');
    fs.symlinkSync(outsideRoot, expectedVaultDir, 'dir');
    assert.throws(() => getVaultDiskPath('Linked Vault', 'vault_test'));
  } finally {
    if (previousDesktop !== undefined) process.env.DOTMIND_DESKTOP = previousDesktop;
    else delete process.env.DOTMIND_DESKTOP;
    if (previousDataDir !== undefined) process.env.DOTMIND_DATA_DIR = previousDataDir;
    else delete process.env.DOTMIND_DATA_DIR;
    if (previousConfigDir !== undefined) process.env.DOTMIND_CONFIG_DIR = previousConfigDir;
    else delete process.env.DOTMIND_CONFIG_DIR;
  }
});



