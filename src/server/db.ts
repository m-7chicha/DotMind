import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ANATOMICAL_LOBES,
  BRAIN_REGIONS,
  SYSTEM_DOC_BASE_ID,
  type AuditLogEntry,
  type BacklinkHit,
  type BrainRegionId,
  type BrowserBookmark,
  type CollaborationMessage,
  type DasOperation,
  type DasPermissionLevel,
  type DasPolicy,
  type DasScopeType,
  type DocumentRecord,
  type FolderRecord,
  type KnowledgeNode,
  type MemoryDimension,
  type NeuralHealthIssue,
  type NeuralHealthReport,
  type NodeType,
  type NodeVersion,
  type ProjectMember,
  type ProjectType,
  type ProjectUniverse,
  type RelationshipEdge,
  type RelationshipType,
  type SearchHit,
  type VaultRecord,
  type VerificationStatus,
} from '../shared/types.ts';

function deterministicHashFloat(seed: string): number {
  const hash = crypto.createHash('sha256').update(seed).digest();
  const int = hash.readUInt32BE(0);
  return int / 0xffffffff;
}

export function defaultRegionForNodeType(type: NodeType): BrainRegionId {
  switch (type) {
    case 'Project':
    case 'Decision':
      return 'prefrontal';
    case 'Note':
    case 'Concept':
    case 'Research':
    case 'Hypothesis':
      return 'parietal';
    case 'Conversation':
    case 'Event':
      return 'temporal';
    case 'Document':
    case 'Reference':
    case 'Source':
    case 'Collection':
      return 'occipital';
    case 'Task':
    case 'Experiment':
      return 'cerebellum';
    case 'Person':
    case 'Insight':
    case 'Question':
    case 'Thought':
      return 'limbic';
    default:
      return 'parietal';
  }
}

export function defaultMemoryForNodeType(type: NodeType): MemoryDimension {
  switch (type) {
    case 'Conversation':
    case 'Event':
      return 'episodic';
    case 'Task':
    case 'Experiment':
      return 'procedural';
    case 'Project':
    case 'Decision':
    case 'Question':
      return 'working';
    case 'Insight':
    case 'Person':
      return 'associative';
    default:
      return 'semantic';
  }
}

export function computeAnatomicalPosition(
  id: string,
  regionId: BrainRegionId,
): [number, number, number] {
  const u = deterministicHashFloat(id + ':x');
  const v = deterministicHashFloat(id + ':y');
  const w = deterministicHashFloat(id + ':z');
  const side: -1 | 1 = deterministicHashFloat(id + ':hemi') > 0.5 ? 1 : -1;

  if (regionId === 'outer_universe') {
    // Legacy outer_universe nodes map inside the posterior occipital/parietal cortex so no nodes float outside the brain
    return computeAnatomicalPosition(id, deterministicHashFloat(id + ':reloc') > 0.5 ? 'occipital' : 'parietal');
  }

  if (regionId === 'cerebellum') {
    // Bilateral posterior-inferior fossa with quantized horizontal folia bands
    const layerIdx = Math.floor(v * 12);
    const tY = layerIdx / 11;
    const yBase = -1.26 + tY * 0.54;
    const profile = Math.sin(tY * Math.PI);
    const rx = 0.34 + profile * 0.42;
    const rz = 0.36 + profile * 0.44;
    const angle = -Math.PI * 0.88 + u * Math.PI * 1.76;
    const radial = 0.78 + w * 0.24;
    const x = side * 0.38 + Math.sin(angle) * rx * 0.58 * radial * side;
    const y = yBase + (w - 0.5) * 0.025;
    const z = -1.04 + (tY - 0.5) * 0.12 + Math.cos(angle) * rz * radial;
    return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
  }

  if (regionId === 'limbic') {
    // Splits between deep medial limbic core and tapering brainstem column
    const inBrainstem = deterministicHashFloat(id + ':stem') > 0.38;
    if (inBrainstem) {
      const t = v; // 0 top -> 1 bottom
      const angle = u * Math.PI * 2;
      const maxR = 0.28 * (1 - t * 0.56);
      const radius = maxR * (0.38 + w * 0.62);
      const x = Math.cos(angle) * radius;
      const y = -0.58 - t * 1.18;
      const z = -0.34 - t * 0.44 + Math.sin(angle) * radius * 0.92;
      return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
    }
    const angle = u * Math.PI * 2;
    const r = 0.22 + w * 0.42;
    const x = side * (0.14 + Math.abs(Math.cos(angle)) * r * 0.55);
    const y = -0.18 + (v - 0.4) * 0.52;
    const z = Math.sin(angle) * r * 1.15 - 0.08;
    return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
  }

  // Sculpted Cerebral Cortex manifold (Prefrontal, Parietal, Temporal, Occipital)
  let theta = u * Math.PI * 2;
  let phi = Math.acos(2 * v - 1) - Math.PI / 2;

  if (regionId === 'prefrontal') {
    // Anterior pole & dense prefrontal cluster (+Z)
    theta = (u - 0.5) * 1.65;
    phi = -0.25 + v * 1.15;
  } else if (regionId === 'parietal') {
    // Superior dorsal crown
    theta = Math.PI * (0.28 + u * 0.48) * (side === 1 ? 1 : -1);
    phi = 0.32 + v * 0.98;
  } else if (regionId === 'temporal') {
    // Lateral ventral bulges
    theta = (side === 1 ? 1 : -1) * (0.78 + u * 1.35);
    phi = -0.62 + v * 0.68;
  } else if (regionId === 'occipital') {
    // Posterior pole (-Z)
    theta = Math.PI + (u - 0.5) * 1.45;
    phi = -0.45 + v * 1.05;
  }

  const rScale = 0.78 + w * 0.24;
  let nx = Math.cos(phi) * Math.sin(theta);
  const ny = Math.sin(phi);
  const nz = Math.cos(phi) * Math.cos(theta);

  if (side === -1 && nx > 0) nx = -Math.abs(nx) * 0.28;
  if (side === 1 && nx < 0) nx = Math.abs(nx) * 0.28;

  let x = nx * 1.34 * rScale + side * 0.08;
  let y = ny * 1.15 * rScale + 0.12;
  let z = nz * 1.92 * rScale;

  if (z > 0.55) {
    const f = (z - 0.55) / 1.37;
    x *= 1 - f * 0.24;
    y -= f * 0.16;
  }
  if (z < -0.65) {
    const o = (-0.65 - z) / 1.27;
    x *= 1 - o * 0.28;
    y -= o * 0.2;
  }

  const tempDist = Math.hypot(nz - 0.08, ny + 0.36);
  if (tempDist < 0.74 && Math.abs(nx) > 0.28) {
    const bulge = (1 - tempDist / 0.74) * 0.34;
    x += side * bulge;
    y -= bulge * 0.52;
  }

  if (y < -0.46) {
    y = -0.46 + (y + 0.46) * 0.42;
  }

  return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
}

export function extractWikilinkTargets(content: string): string[] {
  const matches = new Set<string>();
  const regex = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(content)) !== null) {
    const target = m[1].trim();
    if (target.length > 0) matches.add(target);
  }
  return Array.from(matches);
}

export class DotMindDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    let instance = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      try {
        const check = instance.prepare('PRAGMA quick_check;').get() as { quick_check?: string } | undefined;
        if (check?.quick_check !== 'ok') {
          throw new Error(`SQLite quick_check failed: ${check?.quick_check ?? 'unknown'}`);
        }
      } catch {
        try {
          instance.close();
        } catch {
          // ignore close errors on corrupted handle
        }
        const stamp = Date.now();
        for (const suffix of ['', '-wal', '-shm']) {
          const target = `${dbPath}${suffix}`;
          if (fs.existsSync(target)) {
            fs.renameSync(target, `${target}.corrupt-${stamp}`);
          }
        }
        instance = new DatabaseSync(dbPath);
      }
    }

    this.db = instance;
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.runMigrations();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS vaults (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        project_type TEXT NOT NULL DEFAULT 'Engineering',
        status TEXT NOT NULL DEFAULT 'active',
        color TEXT NOT NULL DEFAULT '#38BDF8',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
        folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        memory_dimension TEXT NOT NULL,
        region TEXT NOT NULL,
        region_auto INTEGER NOT NULL DEFAULT 1,
        tags_json TEXT NOT NULL DEFAULT '[]',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        origin TEXT NOT NULL DEFAULT 'manual',
        author TEXT NOT NULL DEFAULT 'Local User',
        verification_status TEXT NOT NULL DEFAULT 'verified',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0,
        pos_x REAL NOT NULL DEFAULT 0,
        pos_y REAL NOT NULL DEFAULT 0,
        pos_z REAL NOT NULL DEFAULT 0,
        last_opened_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );

      CREATE TABLE IF NOT EXISTS node_versions (
        id TEXT PRIMARY KEY,
        node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        version_num INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        edited_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS node_projects (
        node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        PRIMARY KEY (node_id, project_id)
      );

      CREATE TABLE IF NOT EXISTS relationships (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        explanation TEXT NOT NULL,
        provenance TEXT NOT NULL DEFAULT 'manual',
        confidence REAL NOT NULL DEFAULT 1.0,
        verification_status TEXT NOT NULL DEFAULT 'verified',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(
        node_id UNINDEXED,
        title,
        content,
        tags
      );

      CREATE TABLE IF NOT EXISTS das_policies (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        scope_type TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        level TEXT NOT NULL,
        conditions_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_title TEXT NOT NULL,
        data_accessed TEXT NOT NULL,
        authorizing_policy_id TEXT,
        decision TEXT NOT NULL,
        reversible INTEGER NOT NULL DEFAULT 0,
        undo_payload_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        format TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        encoding TEXT NOT NULL,
        delimiter TEXT,
        row_count INTEGER,
        column_schema_json TEXT,
        malformed_count INTEGER NOT NULL DEFAULT 0,
        raw_preview TEXT NOT NULL,
        extracted_text TEXT NOT NULL,
        sheet_preview_json TEXT,
        file_data_base64 TEXT,
        conversion_history_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_members (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        joined_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        node_id TEXT,
        channel_type TEXT NOT NULL,
        author TEXT NOT NULL,
        author_role TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS browser_bookmarks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        linked_node_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  private runMigrations(): void {
    const cols = this.db.prepare('PRAGMA table_info(nodes);').all() as Array<{ name: string }>;
    const existing = new Set(cols.map((c) => c.name));
    if (!existing.has('folder_id')) {
      this.db.exec('ALTER TABLE nodes ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;');
    }
    if (!existing.has('is_pinned')) {
      this.db.exec('ALTER TABLE nodes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;');
    }
    if (!existing.has('is_favorite')) {
      this.db.exec('ALTER TABLE nodes ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;');
    }
    if (!existing.has('last_opened_at')) {
      this.db.exec('ALTER TABLE nodes ADD COLUMN last_opened_at TEXT;');
    }
    if (!existing.has('region_auto')) {
      this.db.exec('ALTER TABLE nodes ADD COLUMN region_auto INTEGER NOT NULL DEFAULT 1;');
    }
    const verCols = this.db.prepare('PRAGMA table_info(node_versions);').all() as Array<{ name: string }>;
    const existingVer = new Set(verCols.map((c) => c.name));
    if (!existingVer.has('metadata_json')) {
      this.db.exec("ALTER TABLE node_versions ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';");
    }
    const docCols = this.db.prepare('PRAGMA table_info(documents);').all() as Array<{ name: string }>;
    const existingDoc = new Set(docCols.map((c) => c.name));
    if (!existingDoc.has('sheet_preview_json')) {
      this.db.exec('ALTER TABLE documents ADD COLUMN sheet_preview_json TEXT;');
    }
    if (!existingDoc.has('file_data_base64')) {
      this.db.exec('ALTER TABLE documents ADD COLUMN file_data_base64 TEXT;');
    }
    const projCols = this.db.prepare('PRAGMA table_info(projects);').all() as Array<{ name: string }>;
    const existingProj = new Set(projCols.map((c) => c.name));
    if (!existingProj.has('project_type')) {
      this.db.exec("ALTER TABLE projects ADD COLUMN project_type TEXT NOT NULL DEFAULT 'Engineering';");
    }
    if (!existingProj.has('status')) {
      this.db.exec("ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'active';");
    }
  }

  public getIntegrityStatus(): { ok: boolean; detail: string } {
    const row = this.db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
    return { ok: row.integrity_check === 'ok', detail: row.integrity_check };
  }

  public getSetting(key: string, fallback: string): string {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : fallback;
  }

  public setSetting(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  public countNodes(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM nodes WHERE archived_at IS NULL').get() as {
      cnt: number;
    };
    return row.cnt;
  }

  public listVaults(): VaultRecord[] {
    const rows = this.db.prepare('SELECT * FROM vaults ORDER BY created_at ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    }));
  }

  public createVault(name: string, description = ''): VaultRecord {
    const id = 'vault_' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO vaults (id, name, description, is_demo, created_at) VALUES (?, ?, ?, 0, ?)')
      .run(id, name, description, createdAt);
    return { id, name, description, isDemo: false, createdAt };
  }

  public clearVault(vaultId: string): { removedNodes: number; removedFolders: number } {
    const nonSystemNodes = this.db
      .prepare(
        `SELECT id FROM nodes
         WHERE vault_id = ?
           AND id != ?
           AND id NOT LIKE ?
           AND COALESCE(json_extract(metadata_json, '$.isSystemDoc'), 0) != 1`,
      )
      .all(vaultId, SYSTEM_DOC_BASE_ID, `${SYSTEM_DOC_BASE_ID}_%`) as Array<{ id: string }>;

    const folderCountRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM folders WHERE vault_id = ?')
      .get(vaultId) as { cnt: number };

    this.db.exec('BEGIN');
    try {
      const delFts = this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?');
      const delNode = this.db.prepare('DELETE FROM nodes WHERE id = ?');
      for (const n of nonSystemNodes) {
        delFts.run(n.id);
        delNode.run(n.id);
      }
      this.db.prepare('DELETE FROM folders WHERE vault_id = ?').run(vaultId);
      this.db.prepare('DELETE FROM projects WHERE vault_id = ?').run(vaultId);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }

    if (vaultId === 'vault_local_primary') {
      this.setSetting('demo_purged', '1');
      this.setSetting('big_data_seeded', '0');
    }
    return { removedNodes: nonSystemNodes.length, removedFolders: folderCountRow.cnt };
  }

  public deleteVault(vaultId: string): boolean {
    const allVaults = this.listVaults();
    if (allVaults.length <= 1) return false;
    if (!allVaults.some((v) => v.id === vaultId)) return false;

    const nodesInVault = this.db
      .prepare('SELECT id FROM nodes WHERE vault_id = ?')
      .all(vaultId) as Array<{ id: string }>;

    this.db.exec('BEGIN');
    try {
      const delFts = this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?');
      for (const n of nodesInVault) {
        delFts.run(n.id);
      }
      const res = this.db.prepare('DELETE FROM vaults WHERE id = ?').run(vaultId);
      this.db.exec('COMMIT');
      return res.changes > 0;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * Automatically picks the least-populated anatomical brain lobe in the vault
   * (with deterministic hash tie-breaking) so nodes naturally distribute across
   * the entire 3D brain silhouette unless the user pins a region manually.
   */
  public autoDistributeRegion(nodeId: string, vaultId = 'vault_local_primary'): BrainRegionId {
    const counts = new Map<BrainRegionId, number>();
    for (const lobe of ANATOMICAL_LOBES) {
      counts.set(lobe, 0);
    }
    const rows = this.db
      .prepare('SELECT region, COUNT(*) as cnt FROM nodes WHERE vault_id = ? AND archived_at IS NULL GROUP BY region')
      .all(vaultId) as Array<{ region: string; cnt: number }>;
    for (const r of rows) {
      const key = r.region as BrainRegionId;
      if (counts.has(key)) counts.set(key, Number(r.cnt));
    }

    let minCount = Infinity;
    for (const c of counts.values()) {
      if (c < minCount) minCount = c;
    }
    const candidates = ANATOMICAL_LOBES.filter((lobe) => (counts.get(lobe) ?? 0) === minCount);
    const pickIdx = Math.floor(deterministicHashFloat(`${nodeId}:auto-lobe`) * candidates.length);
    return candidates[Math.min(candidates.length - 1, Math.max(0, pickIdx))] ?? 'parietal';
  }

  /**
   * Relocates any legacy `outer_universe` nodes into the 6 anatomical lobes so every node
   * and relationship stays strictly inside the 3D brain silhouette.
   */
  public relocateOuterUniverseNodes(): number {
    const rows = this.db
      .prepare("SELECT id, vault_id FROM nodes WHERE region = 'outer_universe' OR ABS(pos_x) > 2.05 OR pos_y > 1.75 OR pos_y < -2.15 OR ABS(pos_z) > 2.35")
      .all() as Array<{ id: string; vault_id: string }>;
    if (rows.length === 0) return 0;
    const stmt = this.db.prepare(
      'UPDATE nodes SET region = ?, pos_x = ?, pos_y = ?, pos_z = ? WHERE id = ?',
    );
    for (const row of rows) {
      const nextRegion = this.autoDistributeRegion(row.id, row.vault_id || 'vault_local_primary');
      const [px, py, pz] = computeAnatomicalPosition(row.id, nextRegion);
      stmt.run(nextRegion, px, py, pz, row.id);
    }
    return rows.length;
  }

  // Folder Operations
  public listFolders(vaultId?: string): FolderRecord[] {
    const rows = vaultId
      ? (this.db
          .prepare('SELECT * FROM folders WHERE vault_id = ? ORDER BY name COLLATE NOCASE ASC')
          .all(vaultId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM folders ORDER BY name COLLATE NOCASE ASC')
          .all() as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      vaultId: String(r.vault_id),
      parentId: r.parent_id ? String(r.parent_id) : null,
      name: String(r.name),
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    }));
  }

  public createFolder(input: {
    id?: string;
    vaultId?: string;
    parentId?: string | null;
    name: string;
    isDemo?: boolean;
  }): FolderRecord {
    const id = input.id ?? 'fld_' + crypto.randomUUID().slice(0, 8);
    const vaultId = input.vaultId ?? 'vault_local_primary';
    const parentId = input.parentId ?? null;
    const createdAt = new Date().toISOString();
    const isDemo = input.isDemo ? 1 : 0;
    this.db
      .prepare(
        'INSERT INTO folders (id, vault_id, parent_id, name, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, vaultId, parentId, input.name.trim(), isDemo, createdAt);
    return {
      id,
      vaultId,
      parentId,
      name: input.name.trim(),
      isDemo: Boolean(isDemo),
      createdAt,
    };
  }

  public renameFolder(folderId: string, name: string): FolderRecord | null {
    const res = this.db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(name.trim(), folderId);
    if (res.changes === 0) return null;
    const r = this.db.prepare('SELECT * FROM folders WHERE id = ?').get(folderId) as Record<
      string,
      unknown
    >;
    return {
      id: String(r.id),
      vaultId: String(r.vault_id),
      parentId: r.parent_id ? String(r.parent_id) : null,
      name: String(r.name),
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    };
  }

  public deleteFolder(folderId: string): boolean {
    const folder = this.db.prepare('SELECT parent_id FROM folders WHERE id = ?').get(folderId) as
      | { parent_id: string | null }
      | undefined;
    if (!folder) return false;
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('UPDATE nodes SET folder_id = ? WHERE folder_id = ?')
        .run(folder.parent_id, folderId);
      this.db
        .prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?')
        .run(folder.parent_id, folderId);
      this.db.prepare('DELETE FROM folders WHERE id = ?').run(folderId);
      this.db.exec('COMMIT');
      return true;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private mapProjectRow(r: Record<string, unknown>): ProjectUniverse {
    return {
      id: String(r.id),
      vaultId: String(r.vault_id),
      name: String(r.name),
      description: String(r.description),
      projectType: (r.project_type ? String(r.project_type) : 'Engineering') as ProjectType,
      status: ((r.status ? String(r.status) : 'active') as ProjectUniverse['status']),
      color: String(r.color),
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    };
  }

  public listProjects(): ProjectUniverse[] {
    const rows = this.db.prepare('SELECT * FROM projects ORDER BY created_at ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.mapProjectRow(r));
  }

  public getProject(id: string): ProjectUniverse | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapProjectRow(row) : null;
  }

  public createProject(input: {
    vaultId: string;
    name: string;
    description?: string;
    projectType?: ProjectType;
    status?: ProjectUniverse['status'];
    color?: string;
    isDemo?: boolean;
  }): ProjectUniverse {
    const id = 'proj_' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    const color = input.color ?? '#38BDF8';
    const description = input.description ?? '';
    const projectType = input.projectType?.trim() || 'Engineering';
    const status = input.status ?? 'active';
    const isDemo = input.isDemo ? 1 : 0;
    this.db
      .prepare(
        'INSERT INTO projects (id, vault_id, name, description, project_type, status, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.vaultId, input.name, description, projectType, status, color, isDemo, createdAt);
    return {
      id,
      vaultId: input.vaultId,
      name: input.name,
      description,
      projectType,
      status,
      color,
      isDemo: Boolean(isDemo),
      createdAt,
    };
  }

  public updateProject(
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      projectType: ProjectType;
      status: ProjectUniverse['status'];
      color: string;
    }>,
  ): ProjectUniverse | null {
    const existing = this.getProject(id);
    if (!existing) return null;
    const name = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
    const description = patch.description !== undefined ? patch.description : existing.description;
    const projectType =
      patch.projectType !== undefined ? patch.projectType.trim() || existing.projectType : existing.projectType;
    const status = patch.status !== undefined ? patch.status : existing.status;
    const color = patch.color !== undefined ? patch.color : existing.color;
    this.db
      .prepare(
        'UPDATE projects SET name = ?, description = ?, project_type = ?, status = ?, color = ? WHERE id = ?',
      )
      .run(name, description, projectType, status, color, id);
    return this.getProject(id);
  }

  public deleteProject(id: string): boolean {
    const res = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    return res.changes > 0;
  }

  private mapNodeRow(r: Record<string, unknown>): KnowledgeNode {
    const projRows = this.db
      .prepare('SELECT project_id FROM node_projects WHERE node_id = ?')
      .all(String(r.id)) as Array<{ project_id: string }>;
    return {
      id: String(r.id),
      vaultId: String(r.vault_id),
      folderId: r.folder_id ? String(r.folder_id) : null,
      type: String(r.type),
      title: String(r.title),
      content: String(r.content),
      memoryDimension: String(r.memory_dimension) as MemoryDimension,
      region: String(r.region) as BrainRegionId,
      regionAuto: r.region_auto === undefined || r.region_auto === null ? true : Number(r.region_auto) === 1,
      tags: JSON.parse(String(r.tags_json || '[]')),
      metadata: JSON.parse(String(r.metadata_json || '{}')),
      origin: String(r.origin),
      author: String(r.author),
      verificationStatus: String(r.verification_status) as VerificationStatus,
      isPinned: Number(r.is_pinned ?? 0) === 1,
      isFavorite: Number(r.is_favorite ?? 0) === 1,
      isDemo: Number(r.is_demo) === 1,
      position: [Number(r.pos_x), Number(r.pos_y), Number(r.pos_z)],
      projectIds: projRows.map((p) => p.project_id),
      lastOpenedAt: r.last_opened_at ? String(r.last_opened_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      archivedAt: r.archived_at ? String(r.archived_at) : null,
    };
  }

  private syncFts(nodeId: string, title: string, content: string, tags: string[]): void {
    this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?').run(nodeId);
    this.db
      .prepare('INSERT INTO nodes_fts (node_id, title, content, tags) VALUES (?, ?, ?, ?)')
      .run(nodeId, title, content, tags.join(' '));
  }

  private syncWikilinkEdges(sourceNodeId: string, content: string, isDemo = false): void {
    const targetTitles = extractWikilinkTargets(content);
    const allNodes = this.listNodes();

    // Remove previous auto-synced wikilink edges from this source that are no longer referenced
    const existingWikiEdges = this.db
      .prepare("SELECT id, target_id FROM relationships WHERE source_id = ? AND provenance = 'wikilink'")
      .all(sourceNodeId) as Array<{ id: string; target_id: string }>;

    const matchedTargetIds = new Set<string>();
    for (const title of targetTitles) {
      const target = allNodes.find(
        (n) => n.id !== sourceNodeId && n.title.toLowerCase() === title.toLowerCase(),
      );
      if (target) matchedTargetIds.add(target.id);
    }

    for (const ex of existingWikiEdges) {
      if (!matchedTargetIds.has(ex.target_id)) {
        this.db.prepare('DELETE FROM relationships WHERE id = ?').run(ex.id);
      }
    }

    for (const targetId of matchedTargetIds) {
      const alreadyExists = this.db
        .prepare('SELECT id FROM relationships WHERE source_id = ? AND target_id = ?')
        .get(sourceNodeId, targetId);
      if (!alreadyExists) {
        this.createRelationship({
          sourceId: sourceNodeId,
          targetId,
          type: 'References',
          explanation: 'Linked via [[Internal Link]] inside Markdown note content.',
          provenance: 'wikilink',
          confidence: 1,
          verificationStatus: 'verified',
          isDemo,
        });
      }
    }
  }

  public listNodes(includeArchived = false): KnowledgeNode[] {
    const sql = includeArchived
      ? 'SELECT * FROM nodes ORDER BY updated_at DESC'
      : 'SELECT * FROM nodes WHERE archived_at IS NULL ORDER BY updated_at DESC';
    const rows = this.db.prepare(sql).all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapNodeRow(r));
  }

  public getNode(id: string): KnowledgeNode | null {
    const row = this.db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapNodeRow(row) : null;
  }

  public getNodeByTitle(title: string): KnowledgeNode | null {
    const row = this.db
      .prepare('SELECT * FROM nodes WHERE LOWER(title) = LOWER(?) AND archived_at IS NULL LIMIT 1')
      .get(title.trim()) as Record<string, unknown> | undefined;
    return row ? this.mapNodeRow(row) : null;
  }

  public createNode(input: {
    id?: string;
    vaultId?: string;
    folderId?: string | null;
    type: NodeType;
    title: string;
    content?: string;
    memoryDimension?: MemoryDimension;
    region?: BrainRegionId | 'auto';
    regionAuto?: boolean;
    tags?: string[];
    metadata?: Record<string, unknown>;
    origin?: string;
    author?: string;
    verificationStatus?: VerificationStatus;
    isPinned?: boolean;
    isFavorite?: boolean;
    isDemo?: boolean;
    projectIds?: string[];
    createdAt?: string;
  }): KnowledgeNode {
    const id = input.id ?? 'node_' + crypto.randomUUID().slice(0, 8);
    const vaultId = input.vaultId ?? 'vault_local_primary';
    const folderId = input.folderId ?? null;
    const useAuto =
      input.region === undefined || input.region === 'auto' || input.regionAuto === true;
    const region: BrainRegionId =
      input.region && input.region !== 'auto'
        ? input.region
        : this.autoDistributeRegion(id, vaultId);
    const regionAutoInt = useAuto && input.regionAuto !== false ? 1 : 0;
    const memoryDimension = input.memoryDimension ?? defaultMemoryForNodeType(input.type);
    const tags = input.tags ?? [];
    const metadata = input.metadata ?? {};
    const content = input.content ?? '';
    const origin = input.origin ?? 'manual';
    const author = input.author ?? 'Local User';
    const verificationStatus = input.verificationStatus ?? 'verified';
    const isPinned = input.isPinned ? 1 : 0;
    const isFavorite = input.isFavorite ? 1 : 0;
    const isDemo = input.isDemo ? 1 : 0;
    const now = input.createdAt ?? new Date().toISOString();
    const [px, py, pz] = computeAnatomicalPosition(id, region);

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO nodes (
            id, vault_id, folder_id, type, title, content, memory_dimension, region, region_auto,
            tags_json, metadata_json, origin, author, verification_status,
            is_pinned, is_favorite, is_demo, pos_x, pos_y, pos_z,
            last_opened_at, created_at, updated_at, archived_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          id,
          vaultId,
          folderId,
          input.type,
          input.title,
          content,
          memoryDimension,
          region,
          regionAutoInt,
          JSON.stringify(tags),
          JSON.stringify(metadata),
          origin,
          author,
          verificationStatus,
          isPinned,
          isFavorite,
          isDemo,
          px,
          py,
          pz,
          now,
          now,
          now,
        );

      for (const projId of input.projectIds ?? []) {
        this.db
          .prepare('INSERT OR IGNORE INTO node_projects (node_id, project_id) VALUES (?, ?)')
          .run(id, projId);
      }

      this.db
        .prepare(
          `INSERT INTO node_versions (id, node_id, version_num, title, content, tags_json, metadata_json, edited_by, created_at)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'ver_' + crypto.randomUUID().slice(0, 8),
          id,
          input.title,
          content,
          JSON.stringify(tags),
          JSON.stringify(metadata),
          author,
          now,
        );

      this.syncFts(id, input.title, content, tags);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (content.includes('[[')) {
      this.syncWikilinkEdges(id, content, Boolean(isDemo));
    }

    return this.getNode(id)!;
  }

  public updateNode(
    id: string,
    patch: {
      title?: string;
      content?: string;
      type?: NodeType;
      folderId?: string | null;
      region?: BrainRegionId | 'auto';
      regionAuto?: boolean;
      memoryDimension?: MemoryDimension;
      tags?: string[];
      metadata?: Record<string, unknown>;
      verificationStatus?: VerificationStatus;
      isPinned?: boolean;
      isFavorite?: boolean;
      projectIds?: string[];
      lastOpenedAt?: string;
      editedBy?: string;
      skipVersion?: boolean;
    },
  ): KnowledgeNode | null {
    const existing = this.getNode(id);
    if (!existing) return null;

    const title = patch.title !== undefined ? patch.title : existing.title;
    const content = patch.content !== undefined ? patch.content : existing.content;
    const type = patch.type !== undefined ? patch.type : existing.type;
    const folderId = patch.folderId !== undefined ? patch.folderId : existing.folderId;

    let region: BrainRegionId = existing.region;
    let regionAuto: boolean = existing.regionAuto ?? true;
    if (patch.region === 'auto' || patch.regionAuto === true) {
      region = this.autoDistributeRegion(id, existing.vaultId);
      regionAuto = true;
    } else if (patch.region !== undefined) {
      region = patch.region;
      regionAuto = false;
    } else if (patch.regionAuto === false) {
      regionAuto = false;
    }

    const memoryDimension =
      patch.memoryDimension !== undefined ? patch.memoryDimension : existing.memoryDimension;
    const tags = patch.tags !== undefined ? patch.tags : existing.tags;
    const metadata =
      patch.metadata !== undefined
        ? { ...existing.metadata, ...patch.metadata }
        : existing.metadata;
    const verificationStatus =
      patch.verificationStatus !== undefined
        ? patch.verificationStatus
        : existing.verificationStatus;
    const isPinned = patch.isPinned !== undefined ? (patch.isPinned ? 1 : 0) : existing.isPinned ? 1 : 0;
    const isFavorite =
      patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : existing.isFavorite ? 1 : 0;
    const lastOpenedAt =
      patch.lastOpenedAt !== undefined ? patch.lastOpenedAt : existing.lastOpenedAt;
    const editedBy = patch.editedBy ?? 'Local User';
    const now = new Date().toISOString();
    const [px, py, pz] =
      region !== existing.region ? computeAnatomicalPosition(id, region) : existing.position;

    const verRow = this.db
      .prepare('SELECT COALESCE(MAX(version_num), 0) as max_ver FROM node_versions WHERE node_id = ?')
      .get(id) as { max_ver: number };
    const nextVer = verRow.max_ver + 1;

    const contentChanged =
      title !== existing.title ||
      content !== existing.content ||
      JSON.stringify(tags) !== JSON.stringify(existing.tags) ||
      JSON.stringify(metadata) !== JSON.stringify(existing.metadata);

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `UPDATE nodes SET
            title = ?, content = ?, type = ?, folder_id = ?, region = ?, region_auto = ?, memory_dimension = ?,
            tags_json = ?, metadata_json = ?, verification_status = ?, is_pinned = ?, is_favorite = ?,
            pos_x = ?, pos_y = ?, pos_z = ?, last_opened_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          title,
          content,
          type,
          folderId,
          region,
          regionAuto ? 1 : 0,
          memoryDimension,
          JSON.stringify(tags),
          JSON.stringify(metadata),
          verificationStatus,
          isPinned,
          isFavorite,
          px,
          py,
          pz,
          lastOpenedAt,
          patch.skipVersion && !contentChanged ? existing.updatedAt : now,
          id,
        );

      if (patch.projectIds) {
        this.db.prepare('DELETE FROM node_projects WHERE node_id = ?').run(id);
        for (const pid of patch.projectIds) {
          this.db
            .prepare('INSERT OR IGNORE INTO node_projects (node_id, project_id) VALUES (?, ?)')
            .run(id, pid);
        }
      }

      if (!patch.skipVersion && contentChanged) {
        this.db
          .prepare(
            `INSERT INTO node_versions (id, node_id, version_num, title, content, tags_json, metadata_json, edited_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            'ver_' + crypto.randomUUID().slice(0, 8),
            id,
            nextVer,
            title,
            content,
            JSON.stringify(tags),
            JSON.stringify(metadata),
            editedBy,
            now,
          );
      }

      this.syncFts(id, title, content, tags);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (patch.content !== undefined) {
      this.syncWikilinkEdges(id, content, existing.isDemo);
    }

    return this.getNode(id);
  }

  public duplicateNode(nodeId: string): KnowledgeNode | null {
    const orig = this.getNode(nodeId);
    if (!orig) return null;
    return this.createNode({
      vaultId: orig.vaultId,
      folderId: orig.folderId,
      type: orig.type,
      title: `${orig.title} (Copy)`,
      content: orig.content,
      memoryDimension: orig.memoryDimension,
      region: orig.region,
      tags: [...orig.tags],
      metadata: structuredClone(orig.metadata),
      projectIds: [...orig.projectIds],
      origin: `duplicated:${orig.id}`,
      author: 'Local User',
      verificationStatus: 'draft',
      isDemo: false,
    });
  }

  public deleteNodePermanent(nodeId: string): boolean {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?').run(nodeId);
      const res = this.db.prepare('DELETE FROM nodes WHERE id = ?').run(nodeId);
      this.db.exec('COMMIT');
      return res.changes > 0;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  public getBacklinks(nodeId: string): BacklinkHit[] {
    const target = this.getNode(nodeId);
    if (!target) return [];
    const allNodes = this.listNodes();
    const allRels = this.listRelationships();
    const hits: BacklinkHit[] = [];
    const seenIds = new Set<string>();

    // 1. Direct incoming relationships
    for (const rel of allRels) {
      if (rel.targetId === nodeId) {
        const src = allNodes.find((n) => n.id === rel.sourceId);
        if (src) {
          seenIds.add(`${src.id}:${rel.type}`);
          hits.push({
            sourceNodeId: src.id,
            sourceTitle: src.title,
            sourceType: src.type,
            kind: rel.provenance === 'wikilink' ? 'wikilink' : 'relationship',
            relationshipType: rel.type,
            snippet: rel.explanation,
          });
        }
      }
    }

    // 2. Live [[wikilink]] content mentions (even if not yet edge-synced)
    const lowerTitle = target.title.toLowerCase();
    for (const other of allNodes) {
      if (other.id === nodeId) continue;
      const targets = extractWikilinkTargets(other.content);
      if (targets.some((t) => t.toLowerCase() === lowerTitle)) {
        const alreadyListed = hits.some((h) => h.sourceNodeId === other.id && h.kind === 'wikilink');
        if (!alreadyListed) {
          const line =
            other.content
              .split('\n')
              .find((l) => l.toLowerCase().includes(`[[${lowerTitle}`)) ??
            other.content.slice(0, 140);
          hits.push({
            sourceNodeId: other.id,
            sourceTitle: other.title,
            sourceType: other.type,
            kind: 'wikilink',
            relationshipType: 'References',
            snippet: line.trim(),
          });
        }
      }
    }

    return hits;
  }

  public getOrCreateDailyNote(dateStr?: string, vaultId = 'vault_local_primary'): KnowledgeNode {
    const today = dateStr || new Date().toISOString().slice(0, 10);
    const existing = this.listNodes().find(
      (n) => n.vaultId === vaultId && n.title.toLowerCase() === today.toLowerCase(),
    );
    if (existing) return existing;

    let dailyFolder = this.listFolders(vaultId).find((f) => f.name.toLowerCase() === 'daily notes');
    if (!dailyFolder) {
      dailyFolder = this.createFolder({
        vaultId,
        name: 'Daily Notes',
        isDemo: false,
      });
    }

    return this.createNode({
      vaultId,
      folderId: dailyFolder.id,
      type: 'Note',
      title: today,
      content: `# Daily Note — ${today}\n\n## Focus & Priorities\n- [ ] \n\n## Captured Observations\n- \n\n## Connected Notes\n- \n`,
      memoryDimension: 'episodic',
      region: 'auto',
      regionAuto: true,
      tags: ['daily-note'],
      origin: 'daily_note',
      author: 'Local User',
      verificationStatus: 'verified',
      isDemo: false,
    });
  }

  public getNodeVersions(nodeId: string): NodeVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM node_versions WHERE node_id = ? ORDER BY version_num DESC')
      .all(nodeId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      nodeId: String(r.node_id),
      versionNum: Number(r.version_num),
      title: String(r.title),
      content: String(r.content),
      tags: JSON.parse(String(r.tags_json || '[]')),
      editedBy: String(r.edited_by),
      createdAt: String(r.created_at),
    }));
  }

  public restoreNodeVersion(nodeId: string, versionNum: number, actor = 'Local User'): KnowledgeNode | null {
    const ver = this.db
      .prepare('SELECT * FROM node_versions WHERE node_id = ? AND version_num = ?')
      .get(nodeId, versionNum) as Record<string, unknown> | undefined;
    if (!ver) return null;
    return this.updateNode(nodeId, {
      title: String(ver.title),
      content: String(ver.content),
      tags: JSON.parse(String(ver.tags_json || '[]')),
      metadata: ver.metadata_json ? JSON.parse(String(ver.metadata_json)) : {},
      editedBy: `${actor} (restored v${versionNum})`,
    });
  }

  public archiveNode(nodeId: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare('UPDATE nodes SET archived_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, nodeId);
    return res.changes > 0;
  }

  public listRelationships(): RelationshipEdge[] {
    const rows = this.db
      .prepare(
        `SELECT r.* FROM relationships r
         JOIN nodes s ON s.id = r.source_id AND s.archived_at IS NULL
         JOIN nodes t ON t.id = r.target_id AND t.archived_at IS NULL
         ORDER BY r.created_at ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      sourceId: String(r.source_id),
      targetId: String(r.target_id),
      type: String(r.type) as RelationshipType,
      explanation: String(r.explanation),
      provenance: String(r.provenance) as RelationshipEdge['provenance'],
      confidence: Number(r.confidence),
      verificationStatus: String(r.verification_status) as RelationshipEdge['verificationStatus'],
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    }));
  }

  public createRelationship(input: {
    id?: string;
    sourceId: string;
    targetId: string;
    type: RelationshipType;
    explanation: string;
    provenance?: RelationshipEdge['provenance'];
    confidence?: number;
    verificationStatus?: RelationshipEdge['verificationStatus'];
    isDemo?: boolean;
    createdAt?: string;
  }): RelationshipEdge {
    const id = input.id ?? 'rel_' + crypto.randomUUID().slice(0, 8);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const provenance = input.provenance ?? 'manual';
    const confidence = input.confidence ?? 1.0;
    const verificationStatus = input.verificationStatus ?? 'verified';
    const isDemo = input.isDemo ? 1 : 0;

    this.db
      .prepare(
        `INSERT INTO relationships (
          id, source_id, target_id, type, explanation, provenance, confidence, verification_status, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sourceId,
        input.targetId,
        input.type,
        input.explanation,
        provenance,
        confidence,
        verificationStatus,
        isDemo,
        createdAt,
      );

    return {
      id,
      sourceId: input.sourceId,
      targetId: input.targetId,
      type: input.type,
      explanation: input.explanation,
      provenance,
      confidence,
      verificationStatus,
      isDemo: Boolean(isDemo),
      createdAt,
    };
  }

  public deleteRelationship(relId: string): boolean {
    const res = this.db.prepare('DELETE FROM relationships WHERE id = ?').run(relId);
    return res.changes > 0;
  }

  public verifyRelationship(relId: string): RelationshipEdge | null {
    this.db
      .prepare("UPDATE relationships SET verification_status = 'verified', confidence = 1.0 WHERE id = ?")
      .run(relId);
    const r = this.db.prepare('SELECT * FROM relationships WHERE id = ?').get(relId) as
      | Record<string, unknown>
      | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      sourceId: String(r.source_id),
      targetId: String(r.target_id),
      type: String(r.type) as RelationshipType,
      explanation: String(r.explanation),
      provenance: String(r.provenance) as RelationshipEdge['provenance'],
      confidence: Number(r.confidence),
      verificationStatus: String(r.verification_status) as RelationshipEdge['verificationStatus'],
      isDemo: Number(r.is_demo) === 1,
      createdAt: String(r.created_at),
    };
  }

  public search(
    query: string,
    dimension: 'all' | 'fulltext' | 'semantic' | 'relationship' | 'temporal' = 'all',
    filters?: { projectId?: string; type?: string; region?: string },
  ): SearchHit[] {
    const clean = query.trim();
    const allNodes = this.listNodes();
    const allRels = this.listRelationships();

    const matchesFilter = (n: KnowledgeNode) => {
      if (filters?.projectId && !n.projectIds.includes(filters.projectId)) return false;
      if (filters?.type && n.type !== filters.type) return false;
      if (filters?.region && n.region !== filters.region) return false;
      return true;
    };

    const hits: Map<string, SearchHit> = new Map();

    if ((dimension === 'all' || dimension === 'fulltext') && clean.length > 0) {
      const ftsTokens = clean
        .replace(/[^\w\s-]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => `"${t}"*`)
        .join(' OR ');
      if (ftsTokens) {
        try {
          const rows = this.db
            .prepare(
              `SELECT node_id, bm25(nodes_fts) as rank FROM nodes_fts WHERE nodes_fts MATCH ? ORDER BY rank LIMIT 30`,
            )
            .all(ftsTokens) as Array<{ node_id: string; rank: number }>;
          for (const row of rows) {
            const node = allNodes.find((n) => n.id === row.node_id);
            if (node && matchesFilter(node)) {
              hits.set(node.id, {
                node,
                score: Math.max(0.5, 1 - Math.abs(row.rank) * 0.05),
                matchDimension: 'fulltext',
                snippet: node.content.slice(0, 140) || node.title,
              });
            }
          }
        } catch {
          // Fallback if FTS5 syntax fails
        }
      }
    }

    if ((dimension === 'all' || dimension === 'semantic') && clean.length > 0) {
      const terms = clean.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
      for (const node of allNodes) {
        if (!matchesFilter(node)) continue;
        const hay = `${node.title} ${node.content} ${node.tags.join(' ')} ${node.type} ${node.memoryDimension}`.toLowerCase();
        let matched = 0;
        for (const term of terms) {
          if (hay.includes(term)) matched++;
        }
        if (matched > 0) {
          const score = matched / Math.max(terms.length, 1);
          const existing = hits.get(node.id);
          if (!existing || score > existing.score) {
            hits.set(node.id, {
              node,
              score: Number((0.4 + score * 0.55).toFixed(2)),
              matchDimension: existing?.matchDimension ?? 'semantic',
              snippet: node.content.slice(0, 140) || node.title,
            });
          }
        }
      }
    }

    if ((dimension === 'all' || dimension === 'relationship') && clean.length > 0) {
      const lower = clean.toLowerCase();
      for (const rel of allRels) {
        if (rel.explanation.toLowerCase().includes(lower) || rel.type.toLowerCase().includes(lower)) {
          const target = allNodes.find((n) => n.id === rel.targetId);
          const source = allNodes.find((n) => n.id === rel.sourceId);
          for (const candidate of [source, target]) {
            if (candidate && matchesFilter(candidate) && !hits.has(candidate.id)) {
              hits.set(candidate.id, {
                node: candidate,
                score: 0.68,
                matchDimension: 'relationship',
                snippet: `${rel.type}: ${rel.explanation}`,
                pathExplanation: `Matched via ${rel.type} edge`,
              });
            }
          }
        }
      }

      const seedIds = Array.from(hits.keys()).slice(0, 5);
      for (const sid of seedIds) {
        for (const rel of allRels) {
          const neighborId =
            rel.sourceId === sid ? rel.targetId : rel.targetId === sid ? rel.sourceId : null;
          if (!neighborId || hits.has(neighborId)) continue;
          const neighbor = allNodes.find((n) => n.id === neighborId);
          const seedNode = allNodes.find((n) => n.id === sid);
          if (neighbor && seedNode && matchesFilter(neighbor)) {
            hits.set(neighbor.id, {
              node: neighbor,
              score: 0.52,
              matchDimension: 'relationship',
              snippet: neighbor.content.slice(0, 120),
              pathExplanation: `${rel.type} "${seedNode.title}": ${rel.explanation}`,
            });
          }
        }
      }
    }

    if (dimension === 'temporal' || clean.length === 0) {
      const sorted = [...allNodes]
        .filter(matchesFilter)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const node of sorted.slice(0, 25)) {
        if (
          clean.length === 0 ||
          node.createdAt.includes(clean) ||
          node.title.toLowerCase().includes(clean.toLowerCase())
        ) {
          hits.set(node.id, {
            node,
            score: 0.6,
            matchDimension: 'temporal',
            snippet: `${node.createdAt.slice(0, 10)} · ${node.content.slice(0, 110)}`,
          });
        }
      }
    }

    return Array.from(hits.values()).sort((a, b) => b.score - a.score);
  }

  public reconstructDecisionContext(nodeId: string): {
    focusNode: KnowledgeNode | null;
    connectedNodes: KnowledgeNode[];
    edges: RelationshipEdge[];
    timeline: Array<{ date: string; type: string; title: string; role: string; nodeId: string }>;
  } {
    const focusNode = this.getNode(nodeId);
    if (!focusNode) {
      return { focusNode: null, connectedNodes: [], edges: [], timeline: [] };
    }
    const allRels = this.listRelationships();
    const hop1Edges = allRels.filter((r) => r.sourceId === nodeId || r.targetId === nodeId);
    const hop1Ids = new Set<string>([nodeId]);
    for (const e of hop1Edges) {
      hop1Ids.add(e.sourceId);
      hop1Ids.add(e.targetId);
    }
    const hop2Edges = allRels.filter(
      (r) =>
        (hop1Ids.has(r.sourceId) || hop1Ids.has(r.targetId)) &&
        !hop1Edges.some((h) => h.id === r.id),
    );
    const allIds = new Set<string>(hop1Ids);
    for (const e of hop2Edges) {
      allIds.add(e.sourceId);
      allIds.add(e.targetId);
    }

    const nodes = Array.from(allIds)
      .map((id) => this.getNode(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    const timeline = nodes
      .map((n) => ({
        date: n.createdAt,
        type: n.type,
        title: n.title,
        role: n.id === nodeId ? 'Focal Node' : `${n.memoryDimension} memory`,
        nodeId: n.id,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      focusNode,
      connectedNodes: nodes.filter((n) => n.id !== nodeId),
      edges: [...hop1Edges, ...hop2Edges],
      timeline,
    };
  }

  public computeNeuralHealth(): NeuralHealthReport {
    const nodes = this.listNodes();
    const rels = this.listRelationships();
    const issues: NeuralHealthIssue[] = [];

    const degreeMap = new Map<string, number>();
    for (const n of nodes) degreeMap.set(n.id, 0);
    for (const r of rels) {
      degreeMap.set(r.sourceId, (degreeMap.get(r.sourceId) ?? 0) + 1);
      degreeMap.set(r.targetId, (degreeMap.get(r.targetId) ?? 0) + 1);
    }

    for (const n of nodes) {
      if ((degreeMap.get(n.id) ?? 0) === 0) {
        issues.push({
          id: `orphan_${n.id}`,
          severity: 'warning',
          category: 'orphan',
          title: `Orphaned node: ${n.title}`,
          explanation: 'This item has zero recorded relationships or [[links]] in the knowledge graph.',
          evidence: `Type: ${n.type} · Region: ${n.region} · 0 edges`,
          nodeIds: [n.id],
        });
      }
    }

    for (const r of rels) {
      if (r.type === 'Contradicts') {
        const src = nodes.find((n) => n.id === r.sourceId);
        const tgt = nodes.find((n) => n.id === r.targetId);
        issues.push({
          id: `contra_${r.id}`,
          severity: 'critical',
          category: 'contradiction',
          title: `Contradiction: ${src?.title ?? r.sourceId} vs ${tgt?.title ?? r.targetId}`,
          explanation: r.explanation,
          evidence: `Edge ${r.id} (${r.provenance}, confidence ${(r.confidence * 100).toFixed(0)}%)`,
          nodeIds: [r.sourceId, r.targetId],
        });
      }
    }

    for (const n of nodes) {
      if (n.verificationStatus === 'ai_suggested') {
        issues.push({
          id: `ai_${n.id}`,
          severity: 'info',
          category: 'unsupported_ai',
          title: `Unverified AI node: ${n.title}`,
          explanation: 'Generated by an AI provider and awaiting human verification.',
          evidence: `Origin: ${n.origin} · Status: ai_suggested`,
          nodeIds: [n.id],
        });
      }
    }

    const seenTitles = new Map<string, KnowledgeNode>();
    for (const n of nodes) {
      const norm = n.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (norm.length > 4 && seenTitles.has(norm)) {
        const prev = seenTitles.get(norm)!;
        issues.push({
          id: `dup_${prev.id}_${n.id}`,
          severity: 'warning',
          category: 'duplicate_candidate',
          title: `Possible duplicate title: "${n.title}"`,
          explanation: 'Two active nodes normalize to the same title string.',
          evidence: `${prev.id} and ${n.id} share normalized key "${norm}"`,
          nodeIds: [prev.id, n.id],
        });
      } else if (norm.length > 4) {
        seenTitles.set(norm, n);
      }
    }

    const verifiedCount = nodes.filter((n) => n.verificationStatus === 'verified').length;
    const connectedCount = nodes.filter((n) => (degreeMap.get(n.id) ?? 0) > 0).length;

    return {
      totalNodes: nodes.length,
      totalRelationships: rels.length,
      verifiedRatio: nodes.length ? Number((verifiedCount / nodes.length).toFixed(3)) : 1,
      connectedRatio: nodes.length ? Number((connectedCount / nodes.length).toFixed(3)) : 1,
      issues,
      generatedAt: new Date().toISOString(),
    };
  }

  public listDasPolicies(): DasPolicy[] {
    const rows = this.db.prepare('SELECT * FROM das_policies ORDER BY scope_type, operation').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      id: String(r.id),
      agentId: String(r.agent_id),
      provider: String(r.provider),
      scopeType: String(r.scope_type) as DasScopeType,
      scopeId: String(r.scope_id),
      operation: String(r.operation) as DasOperation,
      level: String(r.level) as DasPermissionLevel,
      conditions: JSON.parse(String(r.conditions_json || '{}')),
      updatedAt: String(r.updated_at),
    }));
  }

  public appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'createdAt'> & { undoPayload?: unknown }): AuditLogEntry {
    const id = 'aud_' + crypto.randomUUID().slice(0, 10);
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_log (
          id, actor_type, actor_id, operation, target_type, target_id, target_title,
          data_accessed, authorizing_policy_id, decision, reversible, undo_payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.actorType,
        entry.actorId,
        entry.operation,
        entry.targetType,
        entry.targetId,
        entry.targetTitle,
        entry.dataAccessed,
        entry.authorizingPolicyId,
        entry.decision,
        entry.reversible ? 1 : 0,
        entry.undoPayload ? JSON.stringify(entry.undoPayload) : null,
        createdAt,
      );
    return { ...entry, id, createdAt };
  }

  public listAuditLog(limit = 60): AuditLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorType: String(r.actor_type) as AuditLogEntry['actorType'],
      actorId: String(r.actor_id),
      operation: String(r.operation),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      targetTitle: String(r.target_title),
      dataAccessed: String(r.data_accessed),
      authorizingPolicyId: r.authorizing_policy_id ? String(r.authorizing_policy_id) : null,
      decision: String(r.decision) as AuditLogEntry['decision'],
      reversible: Number(r.reversible) === 1,
      createdAt: String(r.created_at),
    }));
  }

  public saveDocumentRecord(doc: DocumentRecord): void {
    this.db
      .prepare(
        `INSERT INTO documents (
          id, node_id, filename, format, mime_type, size_bytes, encoding, delimiter,
          row_count, column_schema_json, malformed_count, raw_preview, extracted_text,
          sheet_preview_json, file_data_base64, conversion_history_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          filename = excluded.filename,
          format = excluded.format,
          mime_type = excluded.mime_type,
          size_bytes = excluded.size_bytes,
          encoding = excluded.encoding,
          delimiter = excluded.delimiter,
          row_count = excluded.row_count,
          column_schema_json = excluded.column_schema_json,
          malformed_count = excluded.malformed_count,
          raw_preview = excluded.raw_preview,
          extracted_text = excluded.extracted_text,
          sheet_preview_json = excluded.sheet_preview_json,
          file_data_base64 = excluded.file_data_base64`,
      )
      .run(
        doc.id,
        doc.nodeId,
        doc.filename,
        doc.format,
        doc.mimeType,
        doc.sizeBytes,
        doc.encoding,
        doc.delimiter,
        doc.rowCount,
        doc.columnSchema ? JSON.stringify(doc.columnSchema) : null,
        doc.malformedCount,
        doc.rawPreview,
        doc.extractedText,
        doc.sheetPreview ? JSON.stringify(doc.sheetPreview) : null,
        doc.fileDataBase64 ?? null,
        JSON.stringify(doc.conversionHistory),
        doc.createdAt,
      );
  }

  public listDocuments(): DocumentRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, node_id, filename, format, mime_type, size_bytes, encoding, delimiter,
                row_count, column_schema_json, malformed_count, raw_preview, extracted_text,
                sheet_preview_json, (file_data_base64 IS NOT NULL) as has_binary_file,
                conversion_history_json, created_at
         FROM documents ORDER BY created_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      nodeId: String(r.node_id),
      filename: String(r.filename),
      format: String(r.format),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      encoding: String(r.encoding),
      delimiter: r.delimiter ? String(r.delimiter) : null,
      rowCount: r.row_count !== null ? Number(r.row_count) : null,
      columnSchema: r.column_schema_json ? JSON.parse(String(r.column_schema_json)) : null,
      malformedCount: Number(r.malformed_count),
      rawPreview: String(r.raw_preview),
      extractedText: String(r.extracted_text),
      sheetPreview: r.sheet_preview_json ? JSON.parse(String(r.sheet_preview_json)) : null,
      hasBinaryFile: Number(r.has_binary_file) === 1,
      conversionHistory: JSON.parse(String(r.conversion_history_json || '[]')),
      createdAt: String(r.created_at),
    }));
  }

  public getDocumentById(id: string): DocumentRecord | null {
    const r = this.db
      .prepare(
        `SELECT id, node_id, filename, format, mime_type, size_bytes, encoding, delimiter,
                row_count, column_schema_json, malformed_count, raw_preview, extracted_text,
                sheet_preview_json, (file_data_base64 IS NOT NULL) as has_binary_file,
                file_data_base64, conversion_history_json, created_at
         FROM documents WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      nodeId: String(r.node_id),
      filename: String(r.filename),
      format: String(r.format),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      encoding: String(r.encoding),
      delimiter: r.delimiter ? String(r.delimiter) : null,
      rowCount: r.row_count !== null ? Number(r.row_count) : null,
      columnSchema: r.column_schema_json ? JSON.parse(String(r.column_schema_json)) : null,
      malformedCount: Number(r.malformed_count),
      rawPreview: String(r.raw_preview),
      extractedText: String(r.extracted_text),
      sheetPreview: r.sheet_preview_json ? JSON.parse(String(r.sheet_preview_json)) : null,
      hasBinaryFile: Number(r.has_binary_file) === 1,
      fileDataBase64: r.file_data_base64 ? String(r.file_data_base64) : null,
      conversionHistory: JSON.parse(String(r.conversion_history_json || '[]')),
      createdAt: String(r.created_at),
    };
  }

  public getDocumentBinary(id: string): {
    id: string;
    filename: string;
    mimeType: string;
    format: string;
    fileDataBase64: string | null;
    rawPreview: string;
  } | null {
    const row = this.db
      .prepare(
        'SELECT id, filename, mime_type, format, file_data_base64, raw_preview FROM documents WHERE id = ?',
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      filename: String(row.filename),
      mimeType: String(row.mime_type),
      format: String(row.format),
      fileDataBase64: row.file_data_base64 ? String(row.file_data_base64) : null,
      rawPreview: String(row.raw_preview),
    };
  }

  public listProjectMembers(projectId?: string): ProjectMember[] {
    const rows = projectId
      ? (this.db.prepare('SELECT * FROM project_members WHERE project_id = ?').all(projectId) as Array<
          Record<string, unknown>
        >)
      : (this.db.prepare('SELECT * FROM project_members').all() as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      name: String(r.name),
      email: String(r.email),
      role: String(r.role) as ProjectMember['role'],
      joinedAt: String(r.joined_at),
    }));
  }

  public addProjectMember(input: {
    projectId: string;
    name: string;
    email: string;
    role: ProjectMember['role'];
  }): ProjectMember {
    const id = 'mem_' + crypto.randomUUID().slice(0, 8);
    const joinedAt = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO project_members (id, project_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.projectId, input.name, input.email, input.role, joinedAt);
    return { id, ...input, joinedAt };
  }

  public listConversations(projectId?: string): CollaborationMessage[] {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM conversations WHERE project_id = ? ORDER BY created_at ASC')
          .all(projectId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM conversations ORDER BY created_at ASC').all() as Array<
          Record<string, unknown>
        >);
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      nodeId: r.node_id ? String(r.node_id) : null,
      channelType: String(r.channel_type) as CollaborationMessage['channelType'],
      author: String(r.author),
      authorRole: String(r.author_role),
      message: String(r.message),
      createdAt: String(r.created_at),
    }));
  }

  public addConversationMessage(input: {
    projectId: string;
    nodeId?: string | null;
    channelType: CollaborationMessage['channelType'];
    author: string;
    authorRole: string;
    message: string;
  }): CollaborationMessage {
    const id = 'msg_' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO conversations (id, project_id, node_id, channel_type, author, author_role, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.nodeId ?? null,
        input.channelType,
        input.author,
        input.authorRole,
        input.message,
        createdAt,
      );
    return {
      id,
      projectId: input.projectId,
      nodeId: input.nodeId ?? null,
      channelType: input.channelType,
      author: input.author,
      authorRole: input.authorRole,
      message: input.message,
      createdAt,
    };
  }

  public listBookmarks(): BrowserBookmark[] {
    const rows = this.db
      .prepare('SELECT * FROM browser_bookmarks ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      url: String(r.url),
      linkedNodeId: r.linked_node_id ? String(r.linked_node_id) : null,
      createdAt: String(r.created_at),
    }));
  }

  public addBookmark(title: string, url: string, linkedNodeId: string | null = null): BrowserBookmark {
    const id = 'bm_' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO browser_bookmarks (id, title, url, linked_node_id, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, title, url, linkedNodeId, createdAt);
    return { id, title, url, linkedNodeId, createdAt };
  }

  public recomputeAllNodePositions(): number {
    const rows = this.db.prepare('SELECT id, region FROM nodes').all() as Array<{
      id: string;
      region: BrainRegionId;
    }>;
    const stmt = this.db.prepare('UPDATE nodes SET pos_x = ?, pos_y = ?, pos_z = ? WHERE id = ?');
    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        const [px, py, pz] = computeAnatomicalPosition(row.id, row.region);
        stmt.run(px, py, pz, row.id);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return rows.length;
  }

  public insertBigDataBatch(input: {
    nodes: Array<{
      id: string;
      vaultId: string;
      folderId: string | null;
      type: NodeType;
      title: string;
      content: string;
      memoryDimension: MemoryDimension;
      region: BrainRegionId;
      tags: string[];
      projectIds: string[];
      verificationStatus: VerificationStatus;
      origin: string;
      author: string;
      createdAt: string;
      isDemo: boolean;
    }>;
    relationships: Array<{
      id: string;
      sourceId: string;
      targetId: string;
      type: RelationshipType;
      explanation: string;
      provenance: RelationshipEdge['provenance'];
      confidence: number;
      verificationStatus: RelationshipEdge['verificationStatus'];
      isDemo: boolean;
      createdAt: string;
    }>;
  }): { insertedNodes: number; insertedRelationships: number } {
    const insertNodeStmt = this.db.prepare(
      `INSERT OR IGNORE INTO nodes (
        id, vault_id, folder_id, type, title, content, memory_dimension, region,
        tags_json, metadata_json, origin, author, verification_status,
        is_pinned, is_favorite, is_demo, pos_x, pos_y, pos_z,
        last_opened_at, created_at, updated_at, archived_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    const insertProjStmt = this.db.prepare(
      'INSERT OR IGNORE INTO node_projects (node_id, project_id) VALUES (?, ?)',
    );
    const insertVerStmt = this.db.prepare(
      `INSERT OR IGNORE INTO node_versions (id, node_id, version_num, title, content, tags_json, metadata_json, edited_by, created_at)
       VALUES (?, ?, 1, ?, ?, ?, '{}', ?, ?)`,
    );
    const deleteFtsStmt = this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?');
    const insertFtsStmt = this.db.prepare(
      'INSERT INTO nodes_fts (node_id, title, content, tags) VALUES (?, ?, ?, ?)',
    );
    const insertRelStmt = this.db.prepare(
      `INSERT OR IGNORE INTO relationships (
        id, source_id, target_id, type, explanation, provenance, confidence, verification_status, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    let insertedNodes = 0;
    let insertedRelationships = 0;

    this.db.exec('BEGIN');
    try {
      for (const n of input.nodes) {
        const [px, py, pz] = computeAnatomicalPosition(n.id, n.region);
        const res = insertNodeStmt.run(
          n.id,
          n.vaultId,
          n.folderId,
          n.type,
          n.title,
          n.content,
          n.memoryDimension,
          n.region,
          JSON.stringify(n.tags),
          n.origin,
          n.author,
          n.verificationStatus,
          n.isDemo ? 1 : 0,
          px,
          py,
          pz,
          n.createdAt,
          n.createdAt,
          n.createdAt,
        );
        if (res.changes > 0) {
          insertedNodes++;
          for (const pid of n.projectIds) {
            insertProjStmt.run(n.id, pid);
          }
          insertVerStmt.run(
            'ver_' + n.id,
            n.id,
            n.title,
            n.content,
            JSON.stringify(n.tags),
            n.author,
            n.createdAt,
          );
          deleteFtsStmt.run(n.id);
          insertFtsStmt.run(n.id, n.title, n.content, n.tags.join(' '));
        }
      }

      for (const r of input.relationships) {
        const res = insertRelStmt.run(
          r.id,
          r.sourceId,
          r.targetId,
          r.type,
          r.explanation,
          r.provenance,
          r.confidence,
          r.verificationStatus,
          r.isDemo ? 1 : 0,
          r.createdAt,
        );
        if (res.changes > 0) insertedRelationships++;
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { insertedNodes, insertedRelationships };
  }

  public trimToSparseSample(): { removedNodes: number; remainingNodes: number } {
    // Keep user-created non-demo nodes + up to 14 diverse anchor demo nodes so users can observe sparse 3D brain topology
    const keepIds = new Set([
      'node_welcome_guide',
      'node_proj_core',
      'node_dec_sqlite',
      'node_dec_webgl_first',
      'node_dec_das',
      'node_res_sqlite_bench',
      'node_con_five_memory',
      'node_conv_db_review',
      'node_doc_pdf_sample',
      'node_doc_csv_sample',
      'node_doc_xlsx_sample',
      'node_task_rust_bridge',
      'node_person_elena',
      'node_ext_mcp_spec',
    ]);
    const toRemove = (
      this.db
        .prepare('SELECT id FROM nodes WHERE is_demo = 1 AND archived_at IS NULL')
        .all() as Array<{ id: string }>
    ).filter((r) => !keepIds.has(r.id));

    this.db.exec('BEGIN');
    try {
      const delFts = this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?');
      const delNode = this.db.prepare('DELETE FROM nodes WHERE id = ?');
      for (const item of toRemove) {
        delFts.run(item.id);
        delNode.run(item.id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    this.setSetting('big_data_seeded', '0');
    return { removedNodes: toRemove.length, remainingNodes: this.countNodes() };
  }

  public purgeDemoData(): { removedNodes: number } {
    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM nodes WHERE is_demo = 1')
      .get() as { cnt: number };
    this.db.exec('BEGIN');
    try {
      const demoNodes = this.db.prepare('SELECT id FROM nodes WHERE is_demo = 1').all() as Array<{
        id: string;
      }>;
      for (const dn of demoNodes) {
        this.db.prepare('DELETE FROM nodes_fts WHERE node_id = ?').run(dn.id);
      }
      this.db.prepare('DELETE FROM relationships WHERE is_demo = 1').run();
      this.db.prepare('DELETE FROM nodes WHERE is_demo = 1').run();
      this.db.prepare('DELETE FROM folders WHERE is_demo = 1').run();
      this.db.prepare('DELETE FROM projects WHERE is_demo = 1').run();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    this.setSetting('demo_purged', '1');
    this.setSetting('big_data_seeded', '0');
    return { removedNodes: countRow.cnt };
  }

  public exportVaultJson(): Record<string, unknown> {
    return {
      schemaVersion: '1.1.0',
      exportedAt: new Date().toISOString(),
      vaults: this.listVaults(),
      folders: this.listFolders(),
      projects: this.listProjects(),
      nodes: this.listNodes(true),
      relationships: this.listRelationships(),
      dasPolicies: this.listDasPolicies(),
      auditLog: this.listAuditLog(200),
    };
  }
}
