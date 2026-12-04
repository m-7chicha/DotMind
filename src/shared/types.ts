export const CORE_NODE_TYPES = [
  'Note',
  'Concept',
  'Document',
  'Thought',
  'Research',
  'Project',
  'Person',
  'Decision',
  'Task',
  'Conversation',
  'Insight',
  'Event',
  'Reference',
  'Collection',
  'Question',
  'Hypothesis',
  'Experiment',
  'Source',
] as const;

export type CoreNodeType = (typeof CORE_NODE_TYPES)[number];
export type NodeType = CoreNodeType | (string & {});

export const RELATIONSHIP_TYPES = [
  'Supports',
  'Contradicts',
  'Depends on',
  'Inspired by',
  'Belongs to',
  'Derived from',
  'References',
  'Similar to',
  'Replaces',
  'Caused by',
  'Discussed with',
  'Created from',
  'Related to',
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export type MemoryDimension =
  | 'semantic'
  | 'episodic'
  | 'procedural'
  | 'associative'
  | 'working';

export type BrainRegionId =
  | 'prefrontal'
  | 'temporal'
  | 'parietal'
  | 'occipital'
  | 'cerebellum'
  | 'limbic'
  | 'outer_universe';

export interface BrainRegionMeta {
  id: BrainRegionId;
  name: string;
  anatomicalArea: string;
  domain: string;
  color: string;
  anchor: [number, number, number];
  spread: [number, number, number];
}

export const BRAIN_REGIONS: BrainRegionMeta[] = [
  {
    id: 'prefrontal',
    name: 'Prefrontal Cortex',
    anatomicalArea: 'Anterior Frontal Lobe',
    domain: 'Projects, Decisions & Executive Strategy',
    color: '#38BDF8',
    anchor: [0, 0.32, 1.48],
    spread: [0.95, 0.58, 0.68],
  },
  {
    id: 'parietal',
    name: 'Parietal Association',
    anatomicalArea: 'Superior Dorsal Cortex',
    domain: 'Notes, Concepts, Research & Hypotheses',
    color: '#10B981',
    anchor: [0, 1.05, -0.22],
    spread: [1.05, 0.48, 0.88],
  },
  {
    id: 'temporal',
    name: 'Temporal Lobes',
    anatomicalArea: 'Lateral Ventral Cortex',
    domain: 'Episodic Memory, Conversations & Daily Notes',
    color: '#F59E0B',
    anchor: [1.18, -0.32, 0.14],
    spread: [0.48, 0.48, 0.96],
  },
  {
    id: 'occipital',
    name: 'Occipital Cortex',
    anatomicalArea: 'Posterior Pole',
    domain: 'Documents, Sources & References',
    color: '#A78BFA',
    anchor: [0, 0.12, -1.62],
    spread: [0.85, 0.52, 0.48],
  },
  {
    id: 'cerebellum',
    name: 'Cerebellum',
    anatomicalArea: 'Posterior Inferior Fossa',
    domain: 'Procedural Workflows, Tasks & Experiments',
    color: '#F43F5E',
    anchor: [0, -0.98, -1.02],
    spread: [0.88, 0.35, 0.42],
  },
  {
    id: 'limbic',
    name: 'Limbic Core',
    anatomicalArea: 'Medial Deep Structure',
    domain: 'People, Insights & Open Questions',
    color: '#EC4899',
    anchor: [0, -0.04, 0.08],
    spread: [0.58, 0.4, 0.58],
  },
];

export type VerificationStatus = 'verified' | 'ai_suggested' | 'disputed' | 'draft';

export type DasPermissionLevel = 'always' | 'conditional' | 'ask' | 'never';
export type DasScopeType = 'global' | 'vault' | 'project' | 'node';
export type DasOperation =
  | 'read'
  | 'search'
  | 'create'
  | 'edit'
  | 'connect'
  | 'import'
  | 'export'
  | 'organize'
  | 'move'
  | 'archive'
  | 'delete'
  | 'share'
  | 'browse'
  | 'automate';

export interface FolderRecord {
  id: string;
  vaultId: string;
  parentId: string | null;
  name: string;
  isDemo: boolean;
  createdAt: string;
}

export const ANATOMICAL_LOBES: BrainRegionId[] = [
  'prefrontal',
  'parietal',
  'temporal',
  'occipital',
  'cerebellum',
  'limbic',
];

export const SYSTEM_DOC_BASE_ID = 'node_system_dotmind_docs';

export function getSystemDocId(vaultId = 'vault_local_primary'): string {
  return vaultId === 'vault_local_primary'
    ? SYSTEM_DOC_BASE_ID
    : `${SYSTEM_DOC_BASE_ID}_${vaultId}`;
}

export function isSystemDocNode(node: Pick<KnowledgeNode, 'id' | 'metadata'> | null | undefined): boolean {
  if (!node) return false;
  return node.metadata?.isSystemDoc === true || node.id === SYSTEM_DOC_BASE_ID || node.id.startsWith(`${SYSTEM_DOC_BASE_ID}_`);
}

export interface KnowledgeNode {
  id: string;
  vaultId: string;
  folderId: string | null;
  type: NodeType;
  title: string;
  content: string;
  memoryDimension: MemoryDimension;
  region: BrainRegionId;
  regionAuto?: boolean;
  tags: string[];
  metadata: Record<string, unknown>;
  origin: string;
  author: string;
  verificationStatus: VerificationStatus;
  isPinned: boolean;
  isFavorite: boolean;
  isDemo: boolean;
  position: [number, number, number];
  projectIds: string[];
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface BacklinkHit {
  sourceNodeId: string;
  sourceTitle: string;
  sourceType: string;
  kind: 'wikilink' | 'relationship';
  relationshipType?: string;
  snippet: string;
}

export interface NodeVersion {
  id: string;
  nodeId: string;
  versionNum: number;
  title: string;
  content: string;
  tags: string[];
  editedBy: string;
  createdAt: string;
}

export interface RelationshipEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: RelationshipType;
  explanation: string;
  provenance: 'manual' | 'ai_suggested' | 'imported' | 'wikilink' | 'demo_seed';
  confidence: number;
  verificationStatus: 'verified' | 'suggested' | 'disputed';
  isDemo: boolean;
  createdAt: string;
}

export const PROJECT_TYPES = [
  'Engineering',
  'Research',
  'Knowledge Base',
  'Product',
  'Operations',
  'Personal',
  'Experimentation',
  'Custom',
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number] | (string & {});

export interface ProjectUniverse {
  id: string;
  vaultId: string;
  name: string;
  description: string;
  projectType: ProjectType;
  status: 'active' | 'planning' | 'archived';
  color: string;
  isDemo: boolean;
  createdAt: string;
}

export interface VaultRecord {
  id: string;
  name: string;
  description: string;
  isDemo: boolean;
  createdAt: string;
}

export interface StorageDirectoryEntry {
  name: string;
  path: string;
  itemCount: number;
}

export interface StorageConfig {
  motherDir: string;
  displayPath: string;
  baseRoot: string;
  setupCompleted: boolean;
  desktopMode: boolean;
  platform: string;
  vaultFolders: Array<{
    vaultId: string;
    name: string;
    folderPath: string;
    fileCount: number;
  }>;
}

export interface DasPolicy {
  id: string;
  agentId: string;
  provider: string;
  scopeType: DasScopeType;
  scopeId: string;
  operation: DasOperation;
  level: DasPermissionLevel;
  conditions: Record<string, unknown>;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorType: 'human' | 'ai' | 'system';
  actorId: string;
  operation: string;
  targetType: string;
  targetId: string;
  targetTitle: string;
  dataAccessed: string;
  authorizingPolicyId: string | null;
  decision: 'allowed' | 'denied' | 'ask_pending' | 'approved' | 'rejected';
  reversible: boolean;
  createdAt: string;
}

export interface CsvColumnInfo {
  name: string;
  inferredType: 'number' | 'boolean' | 'date' | 'string';
  nullCount: number;
  sampleValues: string[];
}

export interface CsvAnalysis {
  delimiter: string;
  delimiterLabel: string;
  encoding: string;
  hasBom: boolean;
  headers: string[];
  columns: CsvColumnInfo[];
  rowCount: number;
  malformedRows: Array<{ rowNumber: number; expectedCols: number; actualCols: number; raw: string }>;
  previewRows: string[][];
}

export interface SheetPreviewData {
  name: string;
  rows: string[][];
}

export interface DocumentRecord {
  id: string;
  nodeId: string;
  filename: string;
  format: string;
  mimeType: string;
  sizeBytes: number;
  encoding: string;
  delimiter: string | null;
  rowCount: number | null;
  columnSchema: CsvColumnInfo[] | null;
  malformedCount: number;
  rawPreview: string;
  extractedText: string;
  sheetPreview?: SheetPreviewData[] | null;
  hasBinaryFile?: boolean;
  fileDataBase64?: string | null;
  conversionHistory: Array<{ targetFormat: string; exportedAt: string; note: string }>;
  createdAt: string;
}

export interface NeuralHealthIssue {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category:
    | 'orphan'
    | 'contradiction'
    | 'missing_provenance'
    | 'unsupported_ai'
    | 'duplicate_candidate'
    | 'broken_reference';
  title: string;
  explanation: string;
  evidence: string;
  nodeIds: string[];
}

export interface NeuralHealthReport {
  totalNodes: number;
  totalRelationships: number;
  verifiedRatio: number;
  connectedRatio: number;
  issues: NeuralHealthIssue[];
  generatedAt: string;
}

export interface CollaborationMessage {
  id: string;
  projectId: string;
  nodeId: string | null;
  channelType: 'project_chat' | 'node_discussion' | 'ai_workspace';
  author: string;
  authorRole: string;
  message: string;
  createdAt: string;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  name: string;
  email: string;
  role: 'Owner' | 'Administrator' | 'Editor' | 'Contributor' | 'Viewer';
  joinedAt: string;
}

export interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
  linkedNodeId: string | null;
  createdAt: string;
}

export interface SearchHit {
  node: KnowledgeNode;
  score: number;
  matchDimension: 'fulltext' | 'semantic' | 'relationship' | 'temporal';
  snippet: string;
  pathExplanation?: string;
}

export interface NoteTemplate {
  id: string;
  name: string;
  type: NodeType;
  region: BrainRegionId;
  memoryDimension: MemoryDimension;
  tags: string[];
  content: string;
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'tpl_decision',
    name: 'Architecture Decision Record',
    type: 'Decision',
    region: 'prefrontal',
    memoryDimension: 'working',
    tags: ['decision', 'adr'],
    content: `# Decision Title\n\n## Context\nDescribe the architectural problem, constraints, and alternatives considered.\n\n## Decision\nState the chosen option clearly.\n\n## Evidence & Links\n- Supporting Research: [[]]\n- Related Discussion: [[]]\n\n## Consequences\n- Trade-offs and follow-up tasks:\n- [ ] Document migration path\n`,
  },
  {
    id: 'tpl_research',
    name: 'Research Synthesis Note',
    type: 'Research',
    region: 'parietal',
    memoryDimension: 'semantic',
    tags: ['research', 'synthesis'],
    content: `# Research Summary\n\n## Key Question\nWhat question does this investigation answer?\n\n## Findings\n1. Primary observation\n2. Quantitative metrics or benchmark results\n\n## Open Contradictions\n- Note any conflicting evidence.\n\n## Connected Concepts\n- [[]]\n`,
  },
  {
    id: 'tpl_meeting',
    name: 'Conversation / Meeting Capture',
    type: 'Conversation',
    region: 'temporal',
    memoryDimension: 'episodic',
    tags: ['meeting', 'episodic'],
    content: `# Meeting Notes\n\n**Participants:** \n**Date:** ${new Date().toISOString().slice(0, 10)}\n\n## Discussion Points\n- \n\n## Action Items\n- [ ] \n\n## Linked Decisions\n- [[]]\n`,
  },
  {
    id: 'tpl_experiment',
    name: 'Experiment Log',
    type: 'Experiment',
    region: 'cerebellum',
    memoryDimension: 'procedural',
    tags: ['experiment', 'log'],
    content: `# Experiment Hypothesis\n\n## Setup & Parameters\n\`\`\`\nparameter = value\n\`\`\`\n\n## Observations\n| Trial | Metric | Outcome |\n| --- | --- | --- |\n| 1 | 0ms | Pass |\n\n## Conclusion\nWas the hypothesis supported or falsified?\n`,
  },
];
