import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronRight,
  Folder,
  GitBranch,
  History,
  Link2,
  Pin,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  BRAIN_REGIONS,
  CORE_NODE_TYPES,
  RELATIONSHIP_TYPES,
  isSystemDocNode,
  type BacklinkHit,
  type BrainRegionId,
  type FolderRecord,
  type KnowledgeNode,
  type MemoryDimension,
  type NodeVersion,
  type ProjectUniverse,
  type RelationshipEdge,
  type RelationshipType,
} from '../shared/types.ts';

interface ContextInspectorProps {
  node: KnowledgeNode | null;
  allNodes: KnowledgeNode[];
  folders: FolderRecord[];
  projects: ProjectUniverse[];
  relationships: RelationshipEdge[];
  onSelectNode: (nodeId: string) => void;
  onUpdateNode: (
    nodeId: string,
    patch: Partial<{
      title: string;
      content: string;
      type: string;
      folderId: string | null;
      region: BrainRegionId | 'auto';
      regionAuto: boolean;
      memoryDimension: MemoryDimension;
      tags: string[];
      metadata: Record<string, unknown>;
      projectIds: string[];
      isPinned: boolean;
      isFavorite: boolean;
      verificationStatus: KnowledgeNode['verificationStatus'];
      skipVersion: boolean;
    }>,
  ) => Promise<void>;
  onArchiveNode: (nodeId: string) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onCreateRelationship: (input: {
    sourceId: string;
    targetId: string;
    type: RelationshipType;
    explanation: string;
    provenance?: RelationshipEdge['provenance'];
    confidence?: number;
    verificationStatus?: RelationshipEdge['verificationStatus'];
  }) => Promise<void>;
  onVerifyRelationship: (relId: string) => Promise<void>;
  onDeleteRelationship: (relId: string) => Promise<void>;
  onClose: () => void;
}

export function ContextInspector({
  node,
  allNodes,
  folders,
  projects,
  relationships,
  onSelectNode,
  onUpdateNode,
  onArchiveNode,
  onDeleteNode,
  onCreateRelationship,
  onVerifyRelationship,
  onDeleteRelationship,
  onClose,
}: ContextInspectorProps) {
  const [tab, setTab] = useState<'properties' | 'links' | 'versions'>('links');
  const [tagInput, setTagInput] = useState('');

  const [showAddLink, setShowAddLink] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkType, setLinkType] = useState<RelationshipType>('Related to');
  const [linkExplanation, setLinkExplanation] = useState('');

  const [backlinks, setBacklinks] = useState<BacklinkHit[]>([]);
  const [versions, setVersions] = useState<NodeVersion[]>([]);
  const [timeline, setTimeline] = useState<
    Array<{ date: string; type: string; title: string; role: string; nodeId: string }>
  >([]);

  useEffect(() => {
    if (!node) return;
    setShowAddLink(false);

    fetch(`/api/nodes/${encodeURIComponent(node.id)}/backlinks`)
      .then((r) => r.json())
      .then((d) => setBacklinks(d.backlinks ?? []))
      .catch(() => setBacklinks([]));

    fetch(`/api/nodes/${encodeURIComponent(node.id)}/versions`)
      .then((r) => r.json())
      .then((d) => setVersions(d.versions ?? []))
      .catch(() => setVersions([]));

    fetch(`/api/nodes/${encodeURIComponent(node.id)}/context`)
      .then((r) => r.json())
      .then((d) => setTimeline(d.timeline ?? []))
      .catch(() => setTimeline([]));
  }, [node?.id, node?.updatedAt, relationships.length]);

  if (!node) {
    return (
      <aside className="w-[330px] shrink-0 h-full border-l border-[#262626] bg-[#121212] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-[#242424] flex items-center justify-between">
          <span className="text-xs font-semibold text-[#F5F5F5]">Context Inspector</span>
          <button onClick={onClose} className="p-1 text-[#737373] hover:text-[#F5F5F5]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 text-xs text-[#9E9E9E] space-y-4">
          <p>Open any note or select a node to inspect properties, backlinks, and version history.</p>
        </div>
      </aside>
    );
  }

  const regionMeta = BRAIN_REGIONS.find((r) => r.id === node.region);
  const connectedRels = relationships.filter((r) => r.sourceId === node.id || r.targetId === node.id);

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tagInput.trim().replace(/^#/, '');
    if (!clean || node.tags.includes(clean)) {
      setTagInput('');
      return;
    }
    await onUpdateNode(node.id, { tags: [...node.tags, clean] });
    setTagInput('');
  };

  const handleRemoveTag = async (tag: string) => {
    await onUpdateNode(node.id, { tags: node.tags.filter((t) => t !== tag) });
  };

  const handleToggleProject = async (projId: string) => {
    const next = node.projectIds.includes(projId)
      ? node.projectIds.filter((id) => id !== projId)
      : [...node.projectIds, projId];
    await onUpdateNode(node.id, { projectIds: next });
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTargetId || !linkExplanation.trim()) return;
    await onCreateRelationship({
      sourceId: node.id,
      targetId: linkTargetId,
      type: linkType,
      explanation: linkExplanation.trim(),
      provenance: 'manual',
      confidence: 1,
      verificationStatus: 'verified',
    });
    setLinkExplanation('');
    setShowAddLink(false);
  };

  const handleRestoreVersion = async (versionNum: number) => {
    const res = await fetch(`/api/nodes/${encodeURIComponent(node.id)}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionNum }),
    });
    if (res.ok) {
      const data = await res.json();
      setVersions(data.versions ?? []);
      await onUpdateNode(node.id, {
        title: data.node.title,
        content: data.node.content,
        tags: data.node.tags,
        metadata: data.node.metadata,
        skipVersion: true,
      });
    }
  };

  return (
    <aside className="w-[340px] shrink-0 h-full border-l border-[#262626] bg-[#121212] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-[#242424] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-[#9E9E9E]">
            <span
              className="w-2 h-2 shrink-0"
              style={{
                backgroundColor: isSystemDocNode(node)
                  ? '#F5C451'
                  : (regionMeta?.color ?? '#F5F5F5'),
              }}
            />
            <span className="truncate">{node.type}</span>
            <span>·</span>
            <span className="capitalize truncate">{node.memoryDimension}</span>
            {isSystemDocNode(node) && <span className="text-[#F5C451]">· Built-in Docs</span>}
            {node.isDemo && <span className="text-[#F59E0B]">· Demo</span>}
          </div>
          <div
            className={`text-xs font-semibold truncate mt-0.5 ${
              isSystemDocNode(node) ? 'text-[#F5C451]' : 'text-[#F5F5F5]'
            }`}
          >
            {node.title}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateNode(node.id, { isPinned: !node.isPinned })}
            title={node.isPinned ? 'Unpin' : 'Pin Note'}
            className={`p-1 ${node.isPinned ? 'text-[#38BDF8]' : 'text-[#737373] hover:text-[#F5F5F5]'}`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onUpdateNode(node.id, { isFavorite: !node.isFavorite })}
            title={node.isFavorite ? 'Remove Favorite' : 'Favorite Note'}
            className={`p-1 ${node.isFavorite ? 'text-[#F59E0B]' : 'text-[#737373] hover:text-[#F5F5F5]'}`}
          >
            <Star className="w-3.5 h-3.5" />
          </button>
          <button onClick={onClose} className="p-1 text-[#737373] hover:text-[#F5F5F5]" title="Close Inspector">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex border-b border-[#242424] bg-[#0D0D0D] text-[11px]">
        {(
          [
            { id: 'links', label: `Links (${backlinks.length + connectedRels.length})` },
            { id: 'properties', label: 'Properties' },
            { id: 'versions', label: `History (${versions.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex-1 py-2 px-1.5 text-center whitespace-nowrap border-b-2 transition-colors ${
              tab === t.id
                ? 'border-[#F5F5F5] text-[#FFFFFF] font-medium'
                : 'border-transparent text-[#8A8A8A] hover:text-[#D4D4D4]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {tab === 'links' && (
          <>
            {/* Backlinks */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#F5F5F5] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#38BDF8]" /> Backlinks ({backlinks.length})
                </span>
              </div>
              {backlinks.length === 0 ? (
                <p className="text-[11px] text-[#737373]">
                  No incoming [[links]] or references yet. Mention [[{node.title}]] in another note to build a backlink.
                </p>
              ) : (
                <div className="space-y-2">
                  {backlinks.map((bl, idx) => (
                    <button
                      key={`${bl.sourceNodeId}-${idx}`}
                      type="button"
                      onClick={() => onSelectNode(bl.sourceNodeId)}
                      className="w-full text-left border border-[#242424] bg-[#0D0D0D] hover:border-[#3A3A3A] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#38BDF8] truncate">{bl.sourceTitle}</span>
                        <span className="font-mono text-[10px] text-[#737373] shrink-0">
                          {bl.kind === 'wikilink' ? '[[link]]' : bl.relationshipType}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9E9E9E] line-clamp-2">{bl.snippet}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Typed Graph Relationships */}
            <div className="border-t border-[#242424] pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F5F5F5] flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-[#BDBDBD]" /> Graph Edges ({connectedRels.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddLink((v) => !v)}
                  className="text-[11px] text-[#BDBDBD] hover:text-[#F5F5F5] flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Connect
                </button>
              </div>

              {showAddLink && (
                <form onSubmit={handleCreateLink} className="p-3 border border-[#2F2F2F] bg-[#0B0B0B] space-y-2">
                  <select
                    value={linkType}
                    onChange={(e) => setLinkType(e.target.value as RelationshipType)}
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1.5 text-xs text-[#F5F5F5]"
                  >
                    {RELATIONSHIP_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                  <select
                    value={linkTargetId}
                    onChange={(e) => setLinkTargetId(e.target.value)}
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1.5 text-xs text-[#F5F5F5]"
                  >
                    <option value="">Select target note/node...</option>
                    {allNodes
                      .filter((n) => n.id !== node.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          [{n.type}] {n.title}
                        </option>
                      ))}
                  </select>
                  <input
                    placeholder="Why does this relationship exist?"
                    value={linkExplanation}
                    onChange={(e) => setLinkExplanation(e.target.value)}
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
                  />
                  <button type="submit" className="w-full py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold">
                    Create Relationship
                  </button>
                </form>
              )}

              {connectedRels.length === 0 ? (
                <p className="text-[11px] text-[#737373]">No typed edges connected yet.</p>
              ) : (
                connectedRels.map((rel) => {
                  const isOutgoing = rel.sourceId === node.id;
                  const otherId = isOutgoing ? rel.targetId : rel.sourceId;
                  const otherNode = allNodes.find((n) => n.id === otherId);
                  if (!otherNode) return null;
                  return (
                    <div key={rel.id} className="border border-[#242424] bg-[#0D0D0D] p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={
                            rel.type === 'Contradicts'
                              ? 'text-[#F43F5E] font-medium'
                              : rel.verificationStatus === 'suggested'
                                ? 'text-[#F59E0B] font-medium'
                                : 'text-[#BDBDBD] font-medium'
                          }
                        >
                          {isOutgoing ? `→ ${rel.type}` : `← ${rel.type}`}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-[#737373]">
                            {rel.verificationStatus === 'suggested'
                              ? `Suggested ${Math.round(rel.confidence * 100)}%`
                              : rel.provenance === 'wikilink'
                                ? 'wikilink'
                                : 'verified'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteRelationship(rel.id)}
                            title="Delete Edge"
                            className="text-[#666666] hover:text-[#F43F5E]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectNode(otherNode.id)}
                        className="w-full text-left text-xs font-medium text-[#F5F5F5] hover:underline flex items-center justify-between"
                      >
                        <span className="truncate">{otherNode.title}</span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#737373]" />
                      </button>
                      <p className="text-[11px] text-[#9E9E9E] leading-snug">{rel.explanation}</p>
                      {rel.verificationStatus === 'suggested' && (
                        <button
                          type="button"
                          onClick={() => onVerifyRelationship(rel.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#10B981] hover:underline"
                        >
                          <Check className="w-3 h-3" /> Verify Edge
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Chronological Context Chain */}
            {timeline.length > 1 && (
              <div className="border-t border-[#242424] pt-4 space-y-2">
                <div className="text-xs font-semibold text-[#F5F5F5]">Causal Memory Timeline</div>
                <div className="border-l border-[#2E2E2E] pl-3 ml-1 space-y-2">
                  {timeline.map((item) => (
                    <div key={item.nodeId} className="space-y-0.5">
                      <div className="text-[10px] font-mono text-[#737373]">
                        {item.date.slice(0, 10)} · {item.type}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectNode(item.nodeId)}
                        className={`text-left text-xs hover:underline ${
                          item.nodeId === node.id ? 'text-[#38BDF8] font-semibold' : 'text-[#E5E5E5]'
                        }`}
                      >
                        {item.title}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'properties' && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#9E9E9E]">
                Verification:{' '}
                <strong
                  className={
                    node.verificationStatus === 'verified'
                      ? 'text-[#10B981]'
                      : node.verificationStatus === 'ai_suggested'
                        ? 'text-[#F59E0B]'
                        : 'text-[#D4D4D4]'
                  }
                >
                  {node.verificationStatus === 'ai_suggested'
                    ? 'Suggested'
                    : node.verificationStatus}
                </strong>
              </span>
              {node.verificationStatus !== 'verified' && (
                <button
                  type="button"
                  onClick={() => onUpdateNode(node.id, { verificationStatus: 'verified' })}
                  className="px-2 py-1 border border-[#10B981]/50 text-[#10B981] text-[11px]"
                >
                  Verify Note
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8A8A8A] mb-1">Type</label>
                <select
                  value={node.type}
                  onChange={(e) => onUpdateNode(node.id, { type: e.target.value })}
                  className="w-full bg-[#090909] border border-[#2C2C2C] px-2 py-1.5 text-xs text-[#F5F5F5]"
                >
                  {CORE_NODE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#8A8A8A] mb-1">Memory Dimension</label>
                <select
                  value={node.memoryDimension}
                  onChange={(e) =>
                    onUpdateNode(node.id, { memoryDimension: e.target.value as MemoryDimension })
                  }
                  className="w-full bg-[#090909] border border-[#2C2C2C] px-2 py-1.5 text-xs text-[#F5F5F5]"
                >
                  <option value="semantic">Semantic</option>
                  <option value="episodic">Episodic</option>
                  <option value="procedural">Procedural</option>
                  <option value="associative">Associative</option>
                  <option value="working">Working</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Brain Cortex Region</label>
              <select
                value={node.regionAuto !== false ? 'auto' : node.region}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'auto') {
                    onUpdateNode(node.id, { region: 'auto', regionAuto: true });
                  } else {
                    onUpdateNode(node.id, {
                      region: val as BrainRegionId,
                      regionAuto: false,
                    });
                  }
                }}
                className="w-full bg-[#090909] border border-[#2C2C2C] px-2 py-1.5 text-xs text-[#F5F5F5]"
              >
                <option value="auto">Automatic (Distributed across brain)</option>
                {BRAIN_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    Manual · {r.name}
                  </option>
                ))}
              </select>
              <div className="mt-1 font-mono text-[10px] text-[#737373]">
                {node.regionAuto !== false
                  ? `Auto-mapped to ${regionMeta?.name ?? node.region}`
                  : `Pinned manually to ${regionMeta?.name ?? node.region}`}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1 flex items-center gap-1">
                <Folder className="w-3 h-3" /> Folder Location
              </label>
              <select
                value={node.folderId ?? ''}
                onChange={(e) => onUpdateNode(node.id, { folderId: e.target.value || null })}
                className="w-full bg-[#090909] border border-[#2C2C2C] px-2 py-1.5 text-xs text-[#F5F5F5]"
              >
                <option value="">(Vault Root)</option>
                {folders
                  .filter((f) => f.vaultId === node.vaultId)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>

            {/* Interactive Tags Editor */}
            <div className="border-t border-[#242424] pt-3 space-y-2">
              <div className="text-[11px] text-[#8A8A8A]">Tags</div>
              <div className="flex flex-wrap gap-1.5">
                {node.tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleRemoveTag(t)}
                    title="Click to remove tag"
                    className="px-2 py-0.5 border border-[#2D2D2D] bg-[#181818] hover:border-[#F43F5E] text-[11px] font-mono text-[#D4D4D4] flex items-center gap-1"
                  >
                    #{t} <X className="w-2.5 h-2.5 text-[#737373]" />
                  </button>
                ))}
              </div>
              <form onSubmit={handleAddTag} className="flex gap-1.5">
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Add tag..."
                  className="flex-1 bg-[#090909] border border-[#2C2C2C] px-2 py-1 text-xs text-[#F5F5F5]"
                />
                <button type="submit" className="px-2.5 py-1 border border-[#333333] text-xs text-[#F5F5F5]">
                  Add
                </button>
              </form>
            </div>

            {/* Project Membership */}
            <div className="border-t border-[#242424] pt-3 space-y-1.5">
              <div className="text-[11px] text-[#8A8A8A]">Project Membership</div>
              {projects.map((p) => {
                const checked = node.projectIds.includes(p.id);
                return (
                  <label key={p.id} className="flex items-center gap-2 text-xs text-[#D4D4D4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleProject(p.id)}
                      className="accent-[#F5F5F5]"
                    />
                    <span className="w-1.5 h-2.5" style={{ backgroundColor: p.color }} />
                    <span className="truncate">{p.name}</span>
                  </label>
                );
              })}
            </div>

            {/* Source & Timestamps */}
            <div className="border-t border-[#242424] pt-3 space-y-1 text-[11px] text-[#8A8A8A]">
              <div>
                Author: <span className="text-[#D4D4D4]">{node.author}</span>
              </div>
              <div>
                Origin: <span className="text-[#D4D4D4] font-mono">{node.origin}</span>
              </div>
              <div className="font-mono text-[#666666]">
                Created {node.createdAt.slice(0, 10)} · Updated {node.updatedAt.slice(0, 10)}
              </div>
            </div>

            {/* Archive / Permanent Delete */}
            <div className="border-t border-[#242424] pt-3 flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={() => onArchiveNode(node.id)}
                className="inline-flex items-center gap-1 text-[#9E9E9E] hover:text-[#F59E0B]"
              >
                <Archive className="w-3.5 h-3.5" /> Archive
              </button>
              <button
                type="button"
                onClick={() => onDeleteNode(node.id)}
                className="inline-flex items-center gap-1 text-[#9E9E9E] hover:text-[#F43F5E]"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Forever
              </button>
            </div>
          </div>
        )}

        {tab === 'versions' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#8A8A8A]">
              SQLite version history. Restoring creates a new forward revision cleanly.
            </p>
            {versions.map((ver) => (
              <div key={ver.id} className="border border-[#242424] bg-[#0D0D0D] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-[#F5F5F5] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#8A8A8A]" /> v{ver.versionNum}
                  </span>
                  <span className="font-mono text-[10px] text-[#737373]">
                    {ver.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                <div className="text-xs text-[#D4D4D4] font-medium truncate">{ver.title}</div>
                <div className="text-[11px] text-[#8A8A8A] line-clamp-2">{ver.content}</div>
                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-[#666666]">{ver.editedBy}</span>
                  <button
                    type="button"
                    onClick={() => handleRestoreVersion(ver.versionNum)}
                    className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" /> Restore
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}


      </div>
    </aside>
  );
}
