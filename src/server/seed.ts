import type { DotMindDatabase } from './db.ts';
import type { BrainRegionId, MemoryDimension, NodeType, RelationshipType } from '../shared/types.ts';
import { createHeavySamplePayloads } from './documentSamples.ts';
import { processUploadedDocument } from './fileProcessor.ts';

function ensureSampleDocumentsAndBookmarks(store: DotMindDatabase): void {
  const vaultId = 'vault_local_primary';
  const folders = store.listFolders(vaultId);
  let datasetsFolder =
    folders.find((f) => f.id === 'fld_datasets') ??
    folders.find((f) => f.name.toLowerCase().includes('datasets'));
  if (!datasetsFolder) {
    datasetsFolder = store.createFolder({
      id: 'fld_datasets',
      vaultId,
      name: '04 Datasets & Files',
      isDemo: true,
    });
  }
  const folderId = datasetsFolder.id;
  const existingDocs = store.listDocuments();
  const heavy = createHeavySamplePayloads();

  // 1. Dedicated Multi-Page PDF (100-Row Telemetry Appendix)
  const pdfBase64 = heavy.pdfBuffer.toString('base64');
  const existingPdfDoc = existingDocs.find((d) => d.id === 'doc_sample_pdf');
  const existingPdfNode = store.getNode('node_doc_pdf_sample');

  if (!existingPdfNode) {
    const pdfNode = store.createNode({
      id: 'node_doc_pdf_sample',
      vaultId,
      folderId,
      type: 'Document',
      title: heavy.pdfFilename,
      content: `# ${heavy.pdfFilename}\n\nMulti-page architecture & 100-row telemetry report. Use **Split View** to read the PDF on the right while writing notes here on the left, or click **Open in Tab** for a dedicated full-screen PDF reader.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['sample', 'pdf', '100-rows', 'architecture'],
      projectIds: ['proj_dotmind_core'],
      origin: `sample:${heavy.pdfFilename}`,
      author: 'Principal Architect',
      verificationStatus: 'verified',
      isPinned: true,
      isDemo: true,
      createdAt: '2026-10-16T09:00:00.000Z',
    });
    const processedPdf = processUploadedDocument({
      filename: heavy.pdfFilename,
      mimeType: 'application/pdf',
      content: '',
      fileDataBase64: pdfBase64,
      nodeId: pdfNode.id,
    });
    processedPdf.record.id = 'doc_sample_pdf';
    store.saveDocumentRecord(processedPdf.record);

    if (store.getNode('node_proj_core')) {
      store.createRelationship({
        sourceId: pdfNode.id,
        targetId: 'node_proj_core',
        type: 'Supports',
        explanation: 'Multi-page PDF architecture & 100-row telemetry report.',
        provenance: 'demo_seed',
        confidence: 1,
        verificationStatus: 'verified',
        isDemo: true,
      });
    }
  } else if (!existingPdfDoc || existingPdfDoc.sizeBytes < 4000) {
    const processedPdf = processUploadedDocument({
      filename: heavy.pdfFilename,
      mimeType: 'application/pdf',
      content: '',
      fileDataBase64: pdfBase64,
      nodeId: existingPdfNode.id,
    });
    processedPdf.record.id = 'doc_sample_pdf';
    store.saveDocumentRecord(processedPdf.record);
    store.updateNode(existingPdfNode.id, {
      folderId,
      title: heavy.pdfFilename,
      content: `# ${heavy.pdfFilename}\n\nMulti-page architecture & 100-row telemetry report. Use **Split View** to read the PDF on the right while writing notes here on the left, or click **Open in Tab** for a dedicated full-screen PDF reader.`,
      tags: ['sample', 'pdf', '100-rows', 'architecture'],
      skipVersion: true,
    });
  }

  // 2. Dedicated Heavy 104-Row CSV Dataset
  const existingCsvDoc = existingDocs.find((d) => d.id === 'doc_sample_csv');
  const existingCsvNode = store.getNode('node_doc_csv_sample');

  if (!existingCsvNode) {
    const csvNode = store.createNode({
      id: 'node_doc_csv_sample',
      vaultId,
      folderId,
      type: 'Document',
      title: heavy.csvFilename,
      content: `# ${heavy.csvFilename}\n\n102 valid telemetry rows + 2 diagnostic malformed rows (semicolon-delimited). Inspect all rows in the spreadsheet table, verify inferred column types, or export to a multi-sheet .xls workbook.`,
      memoryDimension: 'procedural',
      region: 'occipital',
      tags: ['sample', 'csv', '100-rows', 'benchmarks'],
      projectIds: ['proj_dotmind_core'],
      origin: `sample:${heavy.csvFilename}`,
      author: 'Benchmark Pipeline',
      verificationStatus: 'verified',
      isPinned: true,
      isDemo: true,
      createdAt: '2026-10-16T09:05:00.000Z',
    });
    const processedCsv = processUploadedDocument({
      filename: heavy.csvFilename,
      mimeType: 'text/csv',
      content: heavy.csvContent,
      nodeId: csvNode.id,
    });
    processedCsv.record.id = 'doc_sample_csv';
    store.saveDocumentRecord(processedCsv.record);

    if (store.getNode('node_dec_sqlite')) {
      store.createRelationship({
        sourceId: csvNode.id,
        targetId: 'node_dec_sqlite',
        type: 'Supports',
        explanation: '100+ row empirical SQLite FTS5 & graph traversal CSV benchmark dataset.',
        provenance: 'demo_seed',
        confidence: 1,
        verificationStatus: 'verified',
        isDemo: true,
      });
    }
  } else if (!existingCsvDoc || (existingCsvDoc.rowCount ?? 0) < 50) {
    const processedCsv = processUploadedDocument({
      filename: heavy.csvFilename,
      mimeType: 'text/csv',
      content: heavy.csvContent,
      nodeId: existingCsvNode.id,
    });
    processedCsv.record.id = 'doc_sample_csv';
    store.saveDocumentRecord(processedCsv.record);
    store.updateNode(existingCsvNode.id, {
      folderId,
      title: heavy.csvFilename,
      content: `# ${heavy.csvFilename}\n\n102 valid telemetry rows + 2 diagnostic malformed rows (semicolon-delimited). Inspect all rows in the spreadsheet table, verify inferred column types, or export to a multi-sheet .xls workbook.`,
      tags: ['sample', 'csv', '100-rows', 'benchmarks'],
      skipVersion: true,
    });
  }

  // 3. Dedicated Heavy 100-Row Multi-Sheet XLSX Workbook
  const xlsxBase64 = heavy.xlsxBuffer.toString('base64');
  const existingXlsxDoc = existingDocs.find((d) => d.id === 'doc_sample_xlsx');
  const existingXlsxNode = store.getNode('node_doc_xlsx_sample');

  if (!existingXlsxNode) {
    const xlsxNode = store.createNode({
      id: 'node_doc_xlsx_sample',
      vaultId,
      folderId,
      type: 'Document',
      title: heavy.xlsxFilename,
      content: `# ${heavy.xlsxFilename}\n\nMulti-sheet Excel workbook containing 100 benchmark trials, 100 relationship audit entries, and a cortical region summary tab.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['sample', 'xlsx', '100-rows', 'spreadsheet'],
      projectIds: ['proj_dotmind_core'],
      origin: `sample:${heavy.xlsxFilename}`,
      author: 'Systems Research',
      verificationStatus: 'verified',
      isPinned: true,
      isDemo: true,
      createdAt: '2026-10-16T09:10:00.000Z',
    });
    const processedXlsx = processUploadedDocument({
      filename: heavy.xlsxFilename,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: '',
      fileDataBase64: xlsxBase64,
      nodeId: xlsxNode.id,
    });
    processedXlsx.record.id = 'doc_sample_xlsx';
    store.saveDocumentRecord(processedXlsx.record);

    if (store.getNode('node_dec_sqlite')) {
      store.createRelationship({
        sourceId: xlsxNode.id,
        targetId: 'node_dec_sqlite',
        type: 'Supports',
        explanation: '100-row multi-sheet XLSX benchmark workbook supporting SQLite WAL selection.',
        provenance: 'demo_seed',
        confidence: 1,
        verificationStatus: 'verified',
        isDemo: true,
      });
    }
  } else if (!existingXlsxDoc || (existingXlsxDoc.rowCount ?? 0) < 50) {
    const processedXlsx = processUploadedDocument({
      filename: heavy.xlsxFilename,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: '',
      fileDataBase64: xlsxBase64,
      nodeId: existingXlsxNode.id,
    });
    processedXlsx.record.id = 'doc_sample_xlsx';
    store.saveDocumentRecord(processedXlsx.record);
    store.updateNode(existingXlsxNode.id, {
      folderId,
      title: heavy.xlsxFilename,
      content: `# ${heavy.xlsxFilename}\n\nMulti-sheet Excel workbook containing 100 benchmark trials, 100 relationship audit entries, and a cortical region summary tab.`,
      tags: ['sample', 'xlsx', '100-rows', 'spreadsheet'],
      skipVersion: true,
    });
  }

  // 4. Seed Ready-to-Test Browser Bookmarks idempotently
  const existingBookmarks = store.listBookmarks();
  const desiredBookmarks: Array<{ title: string; url: string; linkedNodeId: string | null }> = [
    {
      title: 'Mouad Portfolio (Live SPA)',
      url: 'https://mouad-bouguenara-portfolio.vercel.app/',
      linkedNodeId: null,
    },
    {
      title: 'Example Domain (Static HTML)',
      url: 'https://example.com/',
      linkedNodeId: null,
    },
    {
      title: 'Wikipedia: Knowledge Graph',
      url: 'https://en.wikipedia.org/wiki/Knowledge_graph',
      linkedNodeId: null,
    },
  ];
  for (const bm of desiredBookmarks) {
    if (!existingBookmarks.some((e) => e.url === bm.url)) {
      store.addBookmark(bm.title, bm.url, bm.linkedNodeId);
    }
  }
}

export function seedDemoVaultIfEmpty(store: DotMindDatabase): void {
  const existingCount = store.countNodes();
  if (existingCount > 0) {
    // Backfill folder structure if upgrading an existing Turn-1 database
    if (store.listFolders().length === 0) {
      const vaultId = 'vault_local_primary';
      const fInbox = store.createFolder({ id: 'fld_inbox', vaultId, name: '00 Inbox', isDemo: true });
      const fArch = store.createFolder({ id: 'fld_arch', vaultId, name: '01 Architecture & Decisions', isDemo: true });
      const fArchAdr = store.createFolder({ id: 'fld_arch_adr', vaultId, parentId: fArch.id, name: 'Decision Records', isDemo: true });
      const fResearch = store.createFolder({ id: 'fld_research', vaultId, name: '02 Research & Memory', isDemo: true });
      const fExp = store.createFolder({ id: 'fld_exp', vaultId, name: '03 Experiments & Logs', isDemo: true });
      store.createFolder({ id: 'fld_daily', vaultId, name: 'Daily Notes', isDemo: true });

      const folderMap: Record<string, string> = {
        node_proj_core: fArch.id,
        node_proj_local: fArch.id,
        node_doc_threat_model: fArch.id,
        node_task_rust_bridge: fArch.id,
        node_ext_mcp_spec: fArch.id,
        node_dec_sqlite: fArchAdr.id,
        node_dec_webgl_first: fArchAdr.id,
        node_dec_das: fArchAdr.id,
        node_res_sqlite_bench: fResearch.id,
        node_res_webkit: fResearch.id,
        node_con_five_memory: fResearch.id,
        node_hyp_crdt: fResearch.id,
        node_con_context_recon: fResearch.id,
        node_res_local_quant: fResearch.id,
        node_src_sqlite_fts5: fResearch.id,
        node_ref_threejs_instancing: fResearch.id,
        node_person_elena: fResearch.id,
        node_ins_explainable_edges: fResearch.id,
        node_ext_crdt_paper: fResearch.id,
        node_evt_prompt_inject: fExp.id,
        node_conv_local_fail: fExp.id,
        node_exp_csv_pipeline: fExp.id,
        node_exp_local_fail: fExp.id,
      };
      for (const node of store.listNodes()) {
        if (!node.folderId) {
          store.updateNode(node.id, { folderId: folderMap[node.id] ?? fInbox.id, skipVersion: true });
        }
      }
      if (!store.getNode('node_welcome_guide')) {
        store.createNode({
          id: 'node_welcome_guide',
          vaultId,
          folderId: fInbox.id,
          type: 'Note',
          title: 'DOT MIND Workspace Guide',
          isPinned: true,
          isFavorite: true,
          content: `# DOT MIND — Your Mind. Connected.\n\nWelcome to the local DOT MIND knowledge workspace. Notes can be edited visually, linked with \`[[Note Title]]\`, and explored through backlinks, search, graph views, and the 3D Brain.\n\nMarkdown files are synchronized with the vault and can be re-indexed, while SQLite still supports some application workflows. Keep both the database and vault files backed up; Markdown-only operation is not complete.\n\n## Core Workflows\n- **Write & Link**: Use the Visual editor and type \`[[\` to link to another note.\n- **Inspect Context**: Open the Context Inspector to see backlinks, relationships, properties, and saved history.\n- **Switch Views**: Use Workspace, Graph, 3D Brain, Projects, Browser, and Health.\n\n## Data Safety\n- External Markdown edits are monitored while the app is running.\n- Concurrent changes are recorded for review instead of silently overwritten.\n- No AI provider, API key, account, or cloud service is required.`,
          memoryDimension: 'working',
          region: 'prefrontal',
          tags: ['guide', 'workspace', 'markdown'],
          projectIds: ['proj_dotmind_core'],
          verificationStatus: 'verified',
          createdAt: '2026-09-01T09:15:00.000Z',
          author: 'Principal Architect',
          origin: 'demo_seed',
          isDemo: true,
        });
      }
    }
    if (store.getSetting('manifold_positions_v2', '0') !== '1') {
      store.recomputeAllNodePositions();
      store.setSetting('manifold_positions_v2', '1');
    }
    if (
      store.getSetting('big_data_seeded', '0') !== '1' &&
      store.getSetting('demo_purged', '0') !== '1' &&
      store.getSetting('sparse_test_mode', '0') !== '1' &&
      existingCount < 100
    ) {
      seedBigBrainDataset(store, 390);
    }
    ensureSampleDocumentsAndBookmarks(store);
    return;
  }

  const vaultId = 'vault_local_primary';
  store.db
    .prepare(
      'INSERT OR IGNORE INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 1, ?)',
    )
    .run(
      vaultId,
      'Personal Knowledge Vault',
      'Local-first SQLite + FTS5 knowledge vault.',
      '2026-09-01T09:00:00.000Z',
    );

  // Nested Folder Structure
  const fInbox = store.createFolder({
    id: 'fld_inbox',
    vaultId,
    name: '00 Inbox',
    isDemo: true,
  });
  const fArch = store.createFolder({
    id: 'fld_arch',
    vaultId,
    name: '01 Architecture & Decisions',
    isDemo: true,
  });
  const fArchAdr = store.createFolder({
    id: 'fld_arch_adr',
    vaultId,
    parentId: fArch.id,
    name: 'Decision Records',
    isDemo: true,
  });
  const fResearch = store.createFolder({
    id: 'fld_research',
    vaultId,
    name: '02 Research & Memory',
    isDemo: true,
  });
  const fExp = store.createFolder({
    id: 'fld_exp',
    vaultId,
    name: '03 Experiments & Logs',
    isDemo: true,
  });
  const fDaily = store.createFolder({
    id: 'fld_daily',
    vaultId,
    name: 'Daily Notes',
    isDemo: true,
  });

  store.db
    .prepare(
      'INSERT OR IGNORE INTO projects (id, vault_id, name, description, project_type, status, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
    )
    .run(
      'proj_dotmind_core',
      vaultId,
      'DOT MIND Core Workspace',
      'Local storage, Markdown workspace, and knowledge visualization.',
      'Engineering',
      'active',
      '#38BDF8',
      '2026-09-02T10:00:00.000Z',
    );
  store.db
    .prepare(
      'INSERT OR IGNORE INTO projects (id, vault_id, name, description, project_type, status, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
    )
    .run(
      'proj_local_ai',
      vaultId,
      'Local Workflow Research',
      'Studying offline-first search, portable notes, and metadata extraction.',
      'Research',
      'active',
      '#F59E0B',
      '2026-09-04T11:30:00.000Z',
    );
  store.db
    .prepare(
      'INSERT OR IGNORE INTO projects (id, vault_id, name, description, project_type, status, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
    )
    .run(
      'proj_memory_lab',
      vaultId,
      'Cognitive Memory Lab',
      'Episodic, semantic, and associative decision-reconstruction research.',
      'Knowledge Base',
      'active',
      '#10B981',
      '2026-09-06T14:00:00.000Z',
    );

  const nodesSeed: Array<{
    id: string;
    folderId: string | null;
    type: string;
    title: string;
    content: string;
    memoryDimension: 'semantic' | 'episodic' | 'procedural' | 'associative' | 'working';
    region:
      | 'prefrontal'
      | 'temporal'
      | 'parietal'
      | 'occipital'
      | 'cerebellum'
      | 'limbic'
      | 'outer_universe';
    tags: string[];
    projectIds: string[];
    verificationStatus: 'verified' | 'ai_suggested' | 'disputed' | 'draft';
    isPinned?: boolean;
    isFavorite?: boolean;
    createdAt: string;
    author: string;
    origin: string;
  }> = [
    {
      id: 'node_welcome_guide',
      folderId: fInbox.id,
      type: 'Note',
      title: 'DOT MIND Workspace Guide',
      isPinned: true,
      isFavorite: true,
      content: `# DOT MIND — Your Mind. Connected.

Welcome to the **DOT MIND** knowledge workspace. Everything in this vault is stored locally in SQLite with full-text search (**FTS5**), version history, and explainable graph connections.

## Core Workflows
- **Write & Link**: Type \`[[\` anywhere in this Markdown editor to autocomplete and link directly to another note, such as [[Select SQLite WAL + FTS5 as Canonical Storage]] or [[Five-Dimensional Cognitive Memory Taxonomy]].
- **Inspect Backlinks**: Open the Right Context Inspector to see every note referencing this page, manage typed relationships, or run **saved note search**.
- **Switch Views**: Move seamlessly between **Workspace**, **2D Knowledge Graph**, **3D Brain**, and **Projects** without losing your notes.

## Checklist
- [x] Persistent SQLite + FTS5 local database
- [x] Nested folders, Markdown live preview, and \`[[Internal Links]]\`
- [ ] Purge this demonstration seed when ready to start a clean personal vault`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['guide', 'workspace', 'markdown'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-01T09:15:00.000Z',
      author: 'Principal Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_proj_core',
      folderId: fArch.id,
      type: 'Project',
      title: 'DotMind Core v1 Blueprint',
      isFavorite: true,
      content: `# DotMind Core v1 Blueprint

Master architectural directive establishing **DotMind** as a local-first knowledge operating system where every note, document, person, decision, and experiment is an interconnected node.

## Key Architectural Decisions
- [[Select SQLite WAL + FTS5 as Canonical Storage]]
- [[WebGL2 Primary + WebGPU Progressive Enhancement]]
- [[Protect Local API and Storage Boundaries]]

> A personal knowledge system must remain fast, searchable, and editable offline without mandatory cloud accounts.`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['architecture', 'local-first'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-02T10:15:00.000Z',
      author: 'Principal Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_dec_sqlite',
      folderId: fArchAdr.id,
      type: 'Decision',
      title: 'Select SQLite WAL + FTS5 as Canonical Storage',
      isPinned: true,
      content: `# ADR-001: SQLite WAL + FTS5

## Context
Evaluated embedded graph databases (SurrealDB, Neo4j) during [[Architecture Review: Why Not Neo4j or Embedded SurrealDB?]].

## Decision
Chose single-file **SQLite** in WAL mode with **FTS5** full-text indexing for deterministic ACID reliability, crash recovery, and zero background daemon overhead.

## Supporting Evidence
- [[SQLite FTS5 vs Embedded Graph Latency Study]]
- [[SQLite FTS5 Extension Official Specification]]`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['sqlite', 'fts5', 'adr-001', 'persistence'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-12T16:20:00.000Z',
      author: 'Systems Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_dec_webgl_first',
      folderId: fArchAdr.id,
      type: 'Decision',
      title: 'WebGL2 Primary + WebGPU Progressive Enhancement',
      content: `# ADR-002: 3D Brain Rendering Pipeline

Anchored the 3D neural brain on Three.js WebGL2 with GPU instancing so Linux WebKitGTK and Windows WebView2 render reliably. Informed by [[Linux WebKitGTK & Wayland WebGL Compatibility]].`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['threejs', 'webgl2', 'webgpu', 'rendering'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-18T11:00:00.000Z',
      author: 'Graphics Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_dec_das',
      folderId: fArchAdr.id,
      type: 'Decision',
      title: 'Protect Local API and Storage Boundaries',
      content: `# Local API and Storage Boundaries

The local kernel binds to loopback. Web-mode storage paths are constrained to the application data root, note paths reject traversal, and imported browser content is sanitized. Other processes running as the same user are not authenticated.

See [[Security Review: Untrusted Webpage Content]] for the limits of these protections.`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['security', 'local-api', 'storage'],
      projectIds: ['proj_dotmind_core', 'proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-09-24T09:40:00.000Z',
      author: 'Security Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_proj_local',
      folderId: fArch.id,
      type: 'Project',
      title: 'Portable Local Processing Research',
      content: `# Portable Local Processing Research

Research note on keeping private knowledge local and making external integrations opt-in. This is not an implemented service.`,
      memoryDimension: 'working',
      region: 'prefrontal',
      tags: ['offline-first', 'routing'],
      projectIds: ['proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-09-05T08:00:00.000Z',
      author: 'Systems Research Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_res_sqlite_bench',
      folderId: fResearch.id,
      type: 'Research',
      title: 'SQLite FTS5 vs Embedded Graph Latency Study',
      content: `# SQLite FTS5 Benchmark Notes

| Query Workload | 10k Nodes | 100k Nodes | Notes |
| --- | --- | --- | --- |
| FTS5 Prefix Match | 4.1 ms | 17.8 ms | Uses BM25 ranking |
| 1-Hop Backlinks | 0.8 ms | 2.4 ms | Indexed foreign keys |
| 4-Hop SQL CTE | 22 ms | 190 ms | Replaced by warm CSR index |

Supports [[Select SQLite WAL + FTS5 as Canonical Storage]].`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['benchmark', 'sqlite', 'csr-graph'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-09T14:10:00.000Z',
      author: 'Systems Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_res_webkit',
      folderId: fResearch.id,
      type: 'Research',
      title: 'Linux WebKitGTK & Wayland WebGL Compatibility',
      content: `# Linux WebKitGTK Rendering Notes

Tested Tauri 2 WebKitGTK on Wayland + NVIDIA: DMA-BUF issues occur when multi-pass transmission shaders saturate software fallbacks. Software GL detection keeps frame pacing responsive.`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['linux', 'tauri', 'webkitgtk', 'wayland'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-15T13:30:00.000Z',
      author: 'Graphics Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_con_five_memory',
      folderId: fResearch.id,
      type: 'Concept',
      title: 'Five-Dimensional Cognitive Memory Taxonomy',
      content: `# Five Memory Dimensions

1. **Semantic**: Facts, concepts, and structured research.
2. **Episodic**: Events, conversations, and daily timelines.
3. **Procedural**: Workflows, experiments, and repeatable routines.
4. **Associative**: Typed relationships and cross-domain insights.
5. **Working**: Active projects, open questions, and current decisions.

Shaped with [[Dr. Elena Vance — Memory Systems Advisor]].`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['cognition', 'memory', 'taxonomy'],
      projectIds: ['proj_memory_lab'],
      verificationStatus: 'verified',
      createdAt: '2026-09-07T10:00:00.000Z',
      author: 'Cognitive Researcher',
      origin: 'demo_seed',
    },
    {
      id: 'node_hyp_crdt',
      folderId: fResearch.id,
      type: 'Hypothesis',
      title: 'Automerge Binary Deltas Fit Optional Self-Hosted Sync',
      content: `# Hypothesis: Automerge CRDT Sync

Representing note prose and relationship sets as Automerge CRDT documents enables conflict-free offline merging across Linux and Windows without a mandatory cloud backend.`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['crdt', 'automerge', 'sync'],
      projectIds: ['proj_dotmind_core', 'proj_memory_lab'],
      verificationStatus: 'verified',
      createdAt: '2026-09-28T15:00:00.000Z',
      author: 'Distributed Systems',
      origin: 'demo_seed',
    },
    {
      id: 'node_con_context_recon',
      folderId: fResearch.id,
      type: 'Concept',
      title: 'Causal Context Reconstruction vs Naive RAG',
      content: `# Causal Context Reconstruction

Vector top-k search returns superficially similar snippets; causal reconstruction walks \`Decision -> Conversation -> Research -> Contradiction\` edges chronologically without fabricating missing links.`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['rag', 'provenance', 'context-reconstruction'],
      projectIds: ['proj_memory_lab', 'proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-10-02T12:00:00.000Z',
      author: 'Cognitive Researcher',
      origin: 'demo_seed',
    },
    {
      id: 'node_res_local_quant',
      folderId: fResearch.id,
      type: 'Research',
      title: 'Offline Processing Approaches',
      content: `# Offline Processing Approaches

Historical research sample only. The current application does not include or benchmark local inference models.`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['offline-first', 'local-workflow'],
      projectIds: ['proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-10-05T17:15:00.000Z',
      author: 'Systems Research Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_conv_db_review',
      folderId: fDaily.id,
      type: 'Conversation',
      title: 'Architecture Review: Why Not Neo4j or Embedded SurrealDB?',
      content: `# Sept 10 Architecture Review

Team debate comparing embedded graph engines vs SQLite:
- SurrealDB offered native graph queries, but SQLite won on zero-daemon portability, 20-year format stability, and immediate FTS5 reliability.`,
      memoryDimension: 'episodic',
      region: 'temporal',
      tags: ['review', 'database', 'tradeoffs'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-10T15:00:00.000Z',
      author: 'Architecture Team',
      origin: 'demo_seed',
    },
    {
      id: 'node_evt_prompt_inject',
      folderId: fExp.id,
      type: 'Event',
      title: 'Security Review: Untrusted Webpage Content',
      content: `# Security Drill Log

Untrusted webpage content must remain inert and be sanitized before display. The internal browser applies HTML sanitization; this sample note is not a report of a full penetration test.`,
      memoryDimension: 'episodic',
      region: 'temporal',
      tags: ['security-drill', 'prompt-injection', 'das'],
      projectIds: ['proj_dotmind_core', 'proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-09-22T18:00:00.000Z',
      author: 'Security Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_conv_local_fail',
      folderId: fExp.id,
      type: 'Conversation',
      title: 'Document Import Failure Post-Mortem',
      content: `# Post-Mortem: Unsupported Document Extraction

Reviewed how malformed or ambiguous imported content can produce incorrect metadata. Imported content should be verified before it is relied on.`,
      memoryDimension: 'episodic',
      region: 'temporal',
      tags: ['post-mortem', 'local-workflow', 'hallucination'],
      projectIds: ['proj_local_ai', 'proj_memory_lab'],
      verificationStatus: 'verified',
      createdAt: '2026-10-08T11:20:00.000Z',
      author: 'Systems Research Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_doc_threat_model',
      folderId: fArch.id,
      type: 'Document',
      title: 'DOT MIND Local Security Boundaries',
      content: `# Security Threat Model

The local kernel binds to loopback, web-mode storage paths are constrained, and browser content is sanitized. Other local processes are not authenticated.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['threat-model', 'ssrf', 'security'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-25T10:30:00.000Z',
      author: 'Security Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_src_sqlite_fts5',
      folderId: fResearch.id,
      type: 'Source',
      title: 'SQLite FTS5 Extension Official Specification',
      content: `Reference specification for BM25 ranking, prefix tokenizers, and transactional virtual table updates in SQLite.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['sqlite', 'documentation', 'reference'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-08T09:00:00.000Z',
      author: 'SQLite Consortium',
      origin: 'demo_seed',
    },
    {
      id: 'node_ref_threejs_instancing',
      folderId: fResearch.id,
      type: 'Reference',
      title: 'GPU Instancing & LOD Patterns for 100k+ Graph Nodes',
      content: `Technical reference detailing InstancedMesh matrix updates, frustum sphere culling, and distance-based cluster aggregation to sustain 60 FPS.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['instancing', 'lod', 'performance'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-16T14:45:00.000Z',
      author: 'Graphics Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_exp_csv_pipeline',
      folderId: fExp.id,
      type: 'Experiment',
      title: 'Non-Destructive CSV Delimiter & Type Inference Run',
      content: `# CSV Validation Experiment

Tested semicolon, tab, and comma CSV payloads with malformed rows. Validation flagged row mismatches while exporting SpreadsheetML without mutating the source file.`,
      memoryDimension: 'procedural',
      region: 'cerebellum',
      tags: ['csv', 'validation', 'experiment'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-10-10T10:00:00.000Z',
      author: 'Systems Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_exp_local_fail',
      folderId: fExp.id,
      type: 'Experiment',
      title: 'Experiment: Contradiction Detection Prototype',
      content: `# Failed Experiment Log

This historical prototype evaluation is not part of the current application and does not provide contradiction detection.`,
      memoryDimension: 'procedural',
      region: 'cerebellum',
      tags: ['experiment', 'failed', 'local-workflow', 'contradiction'],
      projectIds: ['proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-10-07T09:30:00.000Z',
      author: 'Systems Research Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_task_rust_bridge',
      folderId: fArch.id,
      type: 'Task',
      title: 'Port Express REST Contracts to Tauri 2 IPC Commands',
      content: `# Migration Checklist
- [x] Define typed contracts in \`src/shared/types.ts\`
- [x] Validate SQLite FTS5 + WAL persistence
- [ ] Map \`/api/*\` routes to Rust Tauri \`invoke\` commands backed by \`rusqlite\``,
      memoryDimension: 'procedural',
      region: 'cerebellum',
      tags: ['tauri', 'rust', 'roadmap'],
      projectIds: ['proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-10-14T16:00:00.000Z',
      author: 'Principal Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_person_elena',
      folderId: fResearch.id,
      type: 'Person',
      title: 'Dr. Elena Vance — Memory Systems Advisor',
      content: `Cognitive scientist advising on episodic-to-semantic consolidation and human-in-the-loop verification UX.`,
      memoryDimension: 'associative',
      region: 'limbic',
      tags: ['advisor', 'cognition', 'memory'],
      projectIds: ['proj_memory_lab'],
      verificationStatus: 'verified',
      createdAt: '2026-09-06T14:30:00.000Z',
      author: 'Principal Architect',
      origin: 'demo_seed',
    },
    {
      id: 'node_ins_explainable_edges',
      folderId: fResearch.id,
      type: 'Insight',
      title: 'Every Edge Must Explain Why It Exists',
      content: `A knowledge graph without edge explanations decays into visual noise within months. Requiring provenance and rationale makes the brain auditable years later.`,
      memoryDimension: 'associative',
      region: 'limbic',
      tags: ['insight', 'explainability', 'graph'],
      projectIds: ['proj_memory_lab', 'proj_dotmind_core'],
      verificationStatus: 'verified',
      createdAt: '2026-09-19T12:15:00.000Z',
      author: 'Dr. Elena Vance',
      origin: 'demo_seed',
    },
    {
      id: 'node_q_vector_index',
      folderId: fInbox.id,
      type: 'Question',
      title: 'Should Vector Search Live Inside SQLite or an HNSW Sidecar?',
      content: `Open architectural question: \`sqlite-vec\` keeps single-file simplicity, while \`usearch\` HNSW offers faster recall past 500k embeddings.`,
      memoryDimension: 'working',
      region: 'limbic',
      tags: ['question', 'vector-search', 'scale'],
      projectIds: ['proj_dotmind_core', 'proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-10-12T15:40:00.000Z',
      author: 'Systems Lead',
      origin: 'demo_seed',
    },
    {
      id: 'node_ai_suggested_insight',
      folderId: fInbox.id,
      type: 'Insight',
      title: 'Draft: Merge Semantic Tagging with Region Routing',
      content: `Suggested by Hybrid Observer: automatically proposing brain region assignments when new thoughts are captured offline, pending user confirmation.`,
      memoryDimension: 'associative',
      region: 'limbic',
      tags: ['workflow-draft', 'offline-workflow', 'routing'],
      projectIds: ['proj_local_ai'],
      verificationStatus: 'draft',
      createdAt: '2026-10-15T11:10:00.000Z',
      author: 'Workflow Research Draft',
      origin: 'demo_seed',
    },
    {
      id: 'node_orphan_thought',
      folderId: fInbox.id,
      type: 'Thought',
      title: 'Unconnected Note: Keyboard Chord Navigation Spec',
      content: `Exploratory note on keyboard shortcuts. Intentionally unlinked to demonstrate Neural Health orphan detection.`,
      memoryDimension: 'working',
      region: 'limbic',
      tags: ['keyboard', 'ux', 'orphan-demo'],
      projectIds: [],
      verificationStatus: 'draft',
      createdAt: '2026-10-16T08:45:00.000Z',
      author: 'Product Designer',
      origin: 'demo_seed',
    },
    {
      id: 'node_ext_mcp_spec',
      folderId: fArch.id,
      type: 'Reference',
      title: 'Model Context Protocol (MCP) Shared Memory Spec',
      content: `A historical interoperability proposal; no external agent endpoint is implemented.`,
      memoryDimension: 'semantic',
      region: 'occipital',
      tags: ['mcp', 'interoperability', 'external'],
      projectIds: ['proj_dotmind_core', 'proj_local_ai'],
      verificationStatus: 'verified',
      createdAt: '2026-10-11T13:00:00.000Z',
      author: 'External Standard',
      origin: 'demo_seed',
    },
    {
      id: 'node_ext_crdt_paper',
      folderId: fResearch.id,
      type: 'Research',
      title: 'Local-First Software: Ink & Switch Foundational Paper',
      content: `External research establishing the 7 ideals of local-first software: no spinners, multi-device optionality, offline work, and long-term data ownership.`,
      memoryDimension: 'semantic',
      region: 'parietal',
      tags: ['local-first', 'paper', 'external'],
      projectIds: ['proj_memory_lab'],
      verificationStatus: 'verified',
      createdAt: '2026-09-03T11:00:00.000Z',
      author: 'Ink & Switch',
      origin: 'demo_seed',
    },
  ];

  for (const n of nodesSeed) {
    store.createNode({
      ...n,
      vaultId,
      isDemo: true,
    });
  }

  const relsSeed: Array<{
    sourceId: string;
    targetId: string;
    type:
      | 'Supports'
      | 'Contradicts'
      | 'Depends on'
      | 'Inspired by'
      | 'Belongs to'
      | 'Derived from'
      | 'References'
      | 'Similar to'
      | 'Replaces'
      | 'Caused by'
      | 'Discussed with'
      | 'Created from'
      | 'Related to';
    explanation: string;
    provenance: 'manual' | 'ai_suggested' | 'demo_seed';
    confidence: number;
    verificationStatus: 'verified' | 'suggested' | 'disputed';
    createdAt: string;
  }> = [
    {
      sourceId: 'node_dec_sqlite',
      targetId: 'node_proj_core',
      type: 'Belongs to',
      explanation: 'Core architectural storage decision for DotMind v1.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-12T16:25:00.000Z',
    },
    {
      sourceId: 'node_res_sqlite_bench',
      targetId: 'node_dec_sqlite',
      type: 'Supports',
      explanation: 'Benchmarks confirmed <18ms FTS5 queries with zero background daemon overhead.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-12T16:26:00.000Z',
    },
    {
      sourceId: 'node_dec_sqlite',
      targetId: 'node_conv_db_review',
      type: 'Derived from',
      explanation: 'Finalized after comparing SurrealDB and Neo4j during the Sept 10 architecture review.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-12T16:30:00.000Z',
    },
    {
      sourceId: 'node_src_sqlite_fts5',
      targetId: 'node_res_sqlite_bench',
      type: 'References',
      explanation: 'BM25 ranking configuration taken from the official FTS5 specification.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-09T14:15:00.000Z',
    },
    {
      sourceId: 'node_res_webkit',
      targetId: 'node_dec_webgl_first',
      type: 'Caused by',
      explanation: 'Linux WebKitGTK DMA-BUF & WebGPU gaps motivated choosing WebGL2 as primary renderer.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-18T11:05:00.000Z',
    },
    {
      sourceId: 'node_ref_threejs_instancing',
      targetId: 'node_dec_webgl_first',
      type: 'Supports',
      explanation: 'GPU instancing enables 60 FPS anatomical rendering within WebGL2 constraints.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-18T11:10:00.000Z',
    },
    {
      sourceId: 'node_dec_webgl_first',
      targetId: 'node_proj_core',
      type: 'Belongs to',
      explanation: 'Establishes the visual engine layer of DotMind Core.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-18T11:12:00.000Z',
    },
    {
      sourceId: 'node_evt_prompt_inject',
      targetId: 'node_dec_das',
      type: 'Supports',
      explanation: 'Local API and filesystem boundaries are enforced by the server, not by renderer controls.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-24T09:45:00.000Z',
    },
    {
      sourceId: 'node_dec_das',
      targetId: 'node_doc_threat_model',
      type: 'References',
      explanation: 'Implements the kernel capability confinement boundary specified in the Threat Model.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-25T10:35:00.000Z',
    },
    {
      sourceId: 'node_dec_das',
      targetId: 'node_proj_local',
      type: 'Depends on',
      explanation: 'The current application has no provider routing or policy service.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-24T09:50:00.000Z',
    },
    {
      sourceId: 'node_exp_local_fail',
      targetId: 'node_res_local_quant',
      type: 'Contradicts',
      explanation:
        '3B quantized local models hallucinated edges during contradiction audits, contradicting optimistic local-only accuracy assumptions.',
      provenance: 'demo_seed',
      confidence: 0.96,
      verificationStatus: 'verified',
      createdAt: '2026-10-08T11:25:00.000Z',
    },
    {
      sourceId: 'node_conv_local_fail',
      targetId: 'node_exp_local_fail',
      type: 'Created from',
      explanation: 'Post-mortem conversation analyzing the failed 3B local extraction experiment.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-08T11:26:00.000Z',
    },
    {
      sourceId: 'node_conv_local_fail',
      targetId: 'node_ins_explainable_edges',
      type: 'Supports',
      explanation: 'Reinforced the requirement that suggested relationships carry confidence scores and explanations.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-08T11:30:00.000Z',
    },
    {
      sourceId: 'node_person_elena',
      targetId: 'node_con_five_memory',
      type: 'Inspired by',
      explanation: 'Cognitive memory taxonomy modeled with advisory input from Dr. Elena Vance.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-07T10:15:00.000Z',
    },
    {
      sourceId: 'node_con_context_recon',
      targetId: 'node_con_five_memory',
      type: 'Derived from',
      explanation: 'Context reconstruction traverses across episodic, semantic, and working dimensions.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-02T12:10:00.000Z',
    },
    {
      sourceId: 'node_ext_crdt_paper',
      targetId: 'node_hyp_crdt',
      type: 'Inspired by',
      explanation: 'Automerge CRDT sync architecture derives directly from local-first principles.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-09-28T15:10:00.000Z',
    },
    {
      sourceId: 'node_task_rust_bridge',
      targetId: 'node_dec_sqlite',
      type: 'Depends on',
      explanation: 'Tauri 2 IPC migration preserves the exact SQLite schema established in v1.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-14T16:10:00.000Z',
    },
    {
      sourceId: 'node_exp_csv_pipeline',
      targetId: 'node_proj_core',
      type: 'Supports',
      explanation: 'Validates non-destructive document extraction before node creation.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-10T10:10:00.000Z',
    },
    {
      sourceId: 'node_ext_mcp_spec',
      targetId: 'node_dec_das',
      type: 'Depends on',
      explanation: 'External agent access is not available in the current application.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-11T13:15:00.000Z',
    },
    {
      sourceId: 'node_q_vector_index',
      targetId: 'node_dec_sqlite',
      type: 'Related to',
      explanation: 'Evaluates adding vector ANN alongside FTS5 without losing single-file portability.',
      provenance: 'demo_seed',
      confidence: 1,
      verificationStatus: 'verified',
      createdAt: '2026-10-12T15:45:00.000Z',
    },
    {
      sourceId: 'node_ai_suggested_insight',
      targetId: 'node_proj_local',
      type: 'Similar to',
      explanation: 'Example suggested link between metadata and region routing.',
      provenance: 'demo_seed',
      confidence: 0.78,
      verificationStatus: 'suggested',
      createdAt: '2026-10-15T11:15:00.000Z',
    },
  ];

  for (const r of relsSeed) {
    store.createRelationship({ ...r, isDemo: true });
  }

  store.addProjectMember({
    projectId: 'proj_dotmind_core',
    name: 'Local Owner',
    email: 'owner@local.dotmind',
    role: 'Owner',
  });
  store.addProjectMember({
    projectId: 'proj_dotmind_core',
    name: 'Dr. Elena Vance',
    email: 'elena@cognitivememory.org',
    role: 'Editor',
  });
  store.addProjectMember({
    projectId: 'proj_local_ai',
    name: 'Marcus Chen',
    email: 'mchen@systems.dev',
    role: 'Contributor',
  });

  store.addConversationMessage({
    projectId: 'proj_dotmind_core',
    nodeId: 'node_dec_sqlite',
    channelType: 'node_discussion',
    author: 'Local Owner',
    authorRole: 'Owner',
    message:
      'Confirmed: SQLite WAL + FTS5 remains canonical so every user retains a single portable vault file.',
  });
  store.addConversationMessage({
    projectId: 'proj_dotmind_core',
    nodeId: null,
    channelType: 'project_chat',
    author: 'Dr. Elena Vance',
    authorRole: 'Editor',
    message:
      'Reviewed the 5-dimension memory mapping across brain regions. Episodic temporal links look accurate.',
  });

  store.addBookmark(
    'SQLite FTS5 Documentation',
    'https://www.sqlite.org/fts5.html',
    'node_src_sqlite_fts5',
  );
  store.addBookmark(
    'Three.js InstancedMesh Docs',
    'https://threejs.org/docs/#api/en/objects/InstancedMesh',
    'node_ref_threejs_instancing',
  );

  ensureSampleDocumentsAndBookmarks(store);
  seedBigBrainDataset(store, 390);
  store.setSetting('manifold_positions_v2', '1');

  store.appendAuditLog({
    actorType: 'system',
    actorId: 'dotmind_kernel',
    operation: 'seed_demo_vault',
    targetType: 'vault',
    targetId: vaultId,
    targetTitle: 'Personal Knowledge Vault (Demo + Big Data Corpus)',
    dataAccessed: 'Initialized folders, sample PDF/CSV/XLSX documents, 420+ knowledge nodes, and 900+ synapses',
    authorizingPolicyId: null,
    decision: 'allowed',
    reversible: true,
  });
}

export function seedBigBrainDataset(
  store: DotMindDatabase,
  targetCount = 390,
): { insertedNodes: number; insertedRelationships: number } {
  const vaultId = 'vault_local_primary';
  store.db
    .prepare(
      'INSERT OR IGNORE INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 1, ?)',
    )
    .run(
      vaultId,
      'Personal Knowledge Vault',
      'Local-first SQLite + FTS5 knowledge vault.',
      '2026-09-01T09:00:00.000Z',
    );

  // Ensure neural corpus folder exists
  let corpusFolder = store.listFolders(vaultId).find((f) => f.id === 'fld_neural_corpus');
  if (!corpusFolder) {
    corpusFolder = store.createFolder({
      id: 'fld_neural_corpus',
      vaultId,
      name: '05 Neural Corpus (Big Data)',
      isDemo: true,
    });
  }

  const existingProjectIds = new Set(store.listProjects().map((p) => p.id));
  const candidateProjects = ['proj_dotmind_core', 'proj_local_ai', 'proj_memory_lab'].filter((id) =>
    existingProjectIds.has(id),
  );

  const regionSpec: Array<{
    region: BrainRegionId;
    weight: number;
    types: NodeType[];
    memory: MemoryDimension;
    topics: string[];
    anchorId: string;
  }> = [
    {
      region: 'prefrontal',
      weight: 26,
      types: ['Decision', 'Project', 'Note'],
      memory: 'working',
      topics: [
        'Kernel Routing Policy',
        'Executive Synthesis Protocol',
        'Authority Boundary Rule',
        'Latency SLA Target',
        'Workspace UX Directive',
        'Inference Failover Gate',
      ],
      anchorId: 'node_proj_core',
    },
    {
      region: 'parietal',
      weight: 25,
      types: ['Concept', 'Research', 'Hypothesis'],
      memory: 'semantic',
      topics: [
        'FTS5 Tokenization Study',
        'Cortical Graph Topology',
        'Associative Recall Index',
        'CRDT State Convergence',
        'Semantic Clustering Metric',
        'Memory Consolidation Pattern',
      ],
      anchorId: 'node_con_five_memory',
    },
    {
      region: 'temporal',
      weight: 16,
      types: ['Conversation', 'Event'],
      memory: 'episodic',
      topics: [
        'Architecture Sync Log',
        'Design Critique Session',
        'Field Test Observation',
        'Incident Debrief Note',
        'Sprint Milestone Event',
      ],
      anchorId: 'node_conv_db_review',
    },
    {
      region: 'occipital',
      weight: 13,
      types: ['Reference', 'Source', 'Document'],
      memory: 'semantic',
      topics: [
        'SQLite WAL Spec Extract',
        'WebGL Instancing Benchmark',
        'Telemetry Schema Snapshot',
        'OOXML Binary Archive',
        'PDF Citation Appendix',
      ],
      anchorId: 'node_doc_pdf_sample',
    },
    {
      region: 'cerebellum',
      weight: 11,
      types: ['Task', 'Experiment'],
      memory: 'procedural',
      topics: [
        'CSV Delimiter Stress Trial',
        'Batch Index Throughput Run',
        'Schema Migration Checklist',
        'Quantization Sweep Trial',
        'Regression Harness Check',
      ],
      anchorId: 'node_task_rust_bridge',
    },
    {
      region: 'limbic',
      weight: 7,
      types: ['Insight', 'Question', 'Person'],
      memory: 'associative',
      topics: [
        'Causal Provenance Insight',
        'Human Verification Principle',
        'Memory Retention Question',
        'Trust Calibration Note',
      ],
      anchorId: 'node_person_elena',
    },
    {
      region: 'occipital',
      weight: 2,
      types: ['Reference', 'Research'],
      memory: 'semantic',
      topics: ['External Standard Draft', 'Interoperability Protocol Note'],
      anchorId: 'node_ext_mcp_spec',
    },
  ];

  // Expand weights into lookup wheel of length 100
  const wheel: typeof regionSpec = [];
  for (const spec of regionSpec) {
    for (let k = 0; k < spec.weight; k++) wheel.push(spec);
  }

  const batchNodes: Parameters<DotMindDatabase['insertBigDataBatch']>[0]['nodes'] = [];
  const regionalIds = new Map<BrainRegionId, string[]>();

  for (let i = 1; i <= targetCount; i++) {
    const spec = wheel[(i - 1) % wheel.length];
    const id = `node_bd_${spec.region.slice(0, 3)}_${String(i).padStart(3, '0')}`;
    const nodeType = spec.types[i % spec.types.length];
    const topic = spec.topics[i % spec.topics.length];
    const dayOffset = i % 28;
    const month = i % 3 === 0 ? '09' : i % 3 === 1 ? '10' : '11';
    const createdAt = `2026-${month}-${String(dayOffset + 1).padStart(2, '0')}T${String(
      8 + (i % 12),
    ).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00.000Z`;

    const projIds =
      candidateProjects.length > 0 ? [candidateProjects[i % candidateProjects.length]] : [];

    batchNodes.push({
      id,
      vaultId,
      folderId: corpusFolder.id,
      type: nodeType,
      title: `${topic} #${String(i).padStart(3, '0')}`,
      content: `# ${topic} #${String(i).padStart(3, '0')}\n\nSynthesized corpus record mapped to the **${spec.region}** cortex region under **${spec.memory}** memory.\n\n- Primary domain: ${topic}\n- Cross-linked across local SQLite FTS5 graph pathways.`,
      memoryDimension: spec.memory,
      region: spec.region,
      tags: ['big-data', spec.region, spec.memory, nodeType.toLowerCase()],
      projectIds: projIds,
      verificationStatus: i % 19 === 0 ? 'draft' : 'verified',
      origin: 'big_data_corpus',
      author: i % 5 === 0 ? 'Dr. Elena Vance' : 'Systems Research',
      createdAt,
      isDemo: true,
    });

    const arr = regionalIds.get(spec.region) ?? [];
    arr.push(id);
    regionalIds.set(spec.region, arr);
  }

  const relTypes: RelationshipType[] = [
    'Supports',
    'Depends on',
    'References',
    'Derived from',
    'Similar to',
    'Related to',
  ];
  const batchRels: Parameters<DotMindDatabase['insertBigDataBatch']>[0]['relationships'] = [];
  const activeAnchorSet = new Set(store.listNodes().map((n) => n.id));
  const regionOrder: BrainRegionId[] = [
    'prefrontal',
    'parietal',
    'temporal',
    'occipital',
    'cerebellum',
    'limbic',
  ];

  // Intra-region dense cortical triangulation + cross-lobe cortico-cortical fibers
  for (let i = 0; i < batchNodes.length; i++) {
    const src = batchNodes[i];
    const sameRegion = regionalIds.get(src.region) ?? [];
    const posInRegion = sameRegion.indexOf(src.id);

    // 1. Connect to next two nodes in same region
    if (sameRegion.length > 1) {
      const n1 = sameRegion[(posInRegion + 1) % sameRegion.length];
      if (n1 !== src.id) {
        batchRels.push({
          id: `rel_bd_${i}_a`,
          sourceId: src.id,
          targetId: n1,
          type: relTypes[i % relTypes.length],
          explanation: `Intra-region ${src.region} associative link between neighboring corpus records.`,
          provenance: 'demo_seed',
          confidence: 0.94,
          verificationStatus: 'verified',
          isDemo: true,
          createdAt: src.createdAt,
        });
      }
      if (sameRegion.length > 4) {
        const n2 = sameRegion[(posInRegion + 4) % sameRegion.length];
        if (n2 !== src.id && n2 !== n1) {
          batchRels.push({
            id: `rel_bd_${i}_b`,
            sourceId: src.id,
            targetId: n2,
            type: relTypes[(i + 2) % relTypes.length],
            explanation: `Secondary cluster pathway within ${src.region} memory manifold.`,
            provenance: 'demo_seed',
            confidence: 0.89,
            verificationStatus: 'verified',
            isDemo: true,
            createdAt: src.createdAt,
          });
        }
      }
    }

    // 2. Cross-region pathway (e.g. occipital -> parietal -> prefrontal -> cerebellum -> limbic)
    const nextRegion = regionOrder[(regionOrder.indexOf(src.region) + 1) % 6];
    const targetPool = regionalIds.get(nextRegion) ?? [];
    if (targetPool.length > 0 && i % 2 === 0) {
      const targetId = targetPool[i % targetPool.length];
      batchRels.push({
        id: `rel_bd_${i}_cross`,
        sourceId: src.id,
        targetId,
        type: i % 37 === 0 ? 'Contradicts' : relTypes[(i + 3) % relTypes.length],
        explanation: `Cross-cortical association pathway linking ${src.region} to ${nextRegion}.`,
        provenance: 'demo_seed',
        confidence: i % 11 === 0 ? 0.82 : 0.96,
        verificationStatus: i % 11 === 0 ? 'suggested' : 'verified',
        isDemo: true,
        createdAt: src.createdAt,
      });
    }

    // 3. Periodically anchor back to core architectural nodes if present
    const spec = regionSpec.find((r) => r.region === src.region);
    if (spec && activeAnchorSet.has(spec.anchorId) && i % 6 === 0) {
      batchRels.push({
        id: `rel_bd_${i}_anc`,
        sourceId: src.id,
        targetId: spec.anchorId,
        type: 'Supports',
        explanation: `Corpus record reinforces core node inside ${src.region}.`,
        provenance: 'demo_seed',
        confidence: 0.98,
        verificationStatus: 'verified',
        isDemo: true,
        createdAt: src.createdAt,
      });
    }
  }

  const res = store.insertBigDataBatch({
    nodes: batchNodes,
    relationships: batchRels,
  });
  store.setSetting('big_data_seeded', '1');
  store.setSetting('demo_purged', '0');
  store.setSetting('sparse_test_mode', '0');
  return res;
}
