import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  VscCircuitBoard,
  VscEdit,
  VscGlobe,
  VscGraph,
  VscLayoutSidebarLeft,
  VscLayoutSidebarLeftOff,
  VscLayoutSidebarRight,
  VscLayoutSidebarRightOff,
  VscLinkExternal,
  VscOrganization,
  VscPulse,
  VscRefresh,
  VscSearch,
} from 'react-icons/vsc';
import {
  BRAIN_REGIONS,
  getSystemDocId,
  isSystemDocNode,
  type BrainRegionId,
  type BrowserBookmark,
  type CollaborationMessage,
  type DocumentRecord,
  type FolderRecord,
  type KnowledgeNode,
  type MemoryDimension,
  type NeuralHealthReport,
  type ProjectMember,
  type ProjectUniverse,
  type RelationshipEdge,
  type RelationshipType,
  type SearchHit,
  type SheetPreviewData,
  type StorageConfig,
  type VaultRecord,
} from './shared/types.ts';
import { KnowledgeExplorer } from './components/KnowledgeExplorer.tsx';
import { MarkdownEditorWorkspace } from './components/MarkdownEditorWorkspace.tsx';
import { ContextInspector } from './components/ContextInspector.tsx';
import { KnowledgeGraph2D } from './components/KnowledgeGraph2D.tsx';
import { NeuralBrainCanvas } from './components/NeuralBrainCanvas.tsx';
import { InternalBrowser } from './components/InternalBrowser.tsx';
import { FileImportModal } from './components/FileImportModal.tsx';
import { CollaborationPanel } from './components/CollaborationPanel.tsx';
import { CreateNodeModal } from './components/CreateNodeModal.tsx';
import { OpeningScreen } from './components/OpeningScreen.tsx';
import { VaultManagerModal } from './components/VaultManagerModal.tsx';
import { DotMindLogo } from './components/DotMindLogo.tsx';
import {
  DeleteConfirmModal,
  type DeleteConfirmRequest,
} from './components/DeleteConfirmModal.tsx';
import { ConflictResolverModal } from './components/ConflictResolverModal.tsx';

type AppView = 'workspace' | 'graph' | 'brain' | 'projects' | 'browser' | 'health';

export default function App() {
  const [loading, setLoading] = useState(true);
  const vaultRevisionRef = useRef(new Map<string, number>());
  const [vaults, setVaults] = useState<VaultRecord[]>([]);
  const [activeVaultId, setActiveVaultId] = useState('vault_local_primary');
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [projects, setProjects] = useState<ProjectUniverse[]>([]);
  const [nodes, setNodes] = useState<KnowledgeNode[]>([]);
  const [relationships, setRelationships] = useState<RelationshipEdge[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [conversations, setConversations] = useState<CollaborationMessage[]>([]);
  const [bookmarks, setBookmarks] = useState<BrowserBookmark[]>([]);
  const [neuralHealth, setNeuralHealth] = useState<NeuralHealthReport | null>(null);

  // Workspace-First UI State (default = 'workspace')
  const [view, setView] = useState<AppView>('workspace');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | 'all'>('all');
  const [projectEditSignal, setProjectEditSignal] = useState(0);

  // 3D Brain view controls (Region Tint & Guide Contour always ON by default)
  const [activeRegion, setActiveRegion] = useState<BrainRegionId | 'all'>('all');
  const [activeMemory, setActiveMemory] = useState<MemoryDimension | 'all'>('all');
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [replayIndex, setReplayIndex] = useState<number>(100);
  const [colorByRegion, setColorByRegion] = useState(true);
  const [showGuideContour, setShowGuideContour] = useState(true);
  const [brainActionLoading, setBrainActionLoading] = useState<
    'sparse' | 'bigdata' | 'purge' | null
  >(null);
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<{
    node: KnowledgeNode;
    x: number;
    y: number;
  } | null>(null);

  // Storage config & animated opening screen
  const [storageConfig, setStorageConfig] = useState<StorageConfig | null>(null);
  const [showOpening, setShowOpening] = useState(true);

  // Universal 4D Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDimension, setSearchDimension] = useState<
    'all' | 'fulltext' | 'semantic' | 'relationship' | 'temporal'
  >('all');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [importTargetFolderId, setImportTargetFolderId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showVaultManager, setShowVaultManager] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmRequest | null>(null);
  const [showConflictResolver, setShowConflictResolver] = useState(false);
  const [externalChangeSignal, setExternalChangeSignal] = useState(0);

  const fetchWorkspace = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace');
      const data = await res.json();
      if (data.vaultRevisions && typeof data.vaultRevisions === 'object') {
        for (const [vaultId, revision] of Object.entries(data.vaultRevisions)) {
          if (typeof revision === 'number') vaultRevisionRef.current.set(vaultId, revision);
        }
      }
      const loadedVaults: VaultRecord[] = data.vaults ?? [];
      setVaults(loadedVaults);
      setActiveVaultId((current) =>
        loadedVaults.some((vault) => vault.id === current)
          ? current
          : loadedVaults[0]?.id ?? current,
      );
      setFolders(data.folders ?? []);
      setProjects(data.projects ?? []);
      const loadedNodes: KnowledgeNode[] = data.nodes ?? [];
      setNodes(loadedNodes);
      setRelationships(data.relationships ?? []);
      setDocuments(data.documents ?? []);
      setMembers(data.members ?? []);
      setConversations(data.conversations ?? []);
      setBookmarks(data.bookmarks ?? []);
      setNeuralHealth(data.neuralHealth ?? null);
      if (data.storageConfig) setStorageConfig(data.storageConfig);

      setSelectedNodeId((prev) => {
        if (prev && loadedNodes.some((n) => n.id === prev)) return prev;
        const guide =
          loadedNodes.find((n) => n.id === getSystemDocId('vault_local_primary')) ??
          loadedNodes.find((n) => n.id === 'node_welcome_guide') ??
          loadedNodes[0] ??
          null;
        if (guide) {
          setOpenTabIds((tabs) => (tabs.includes(guide.id) ? tabs : [...tabs, guide.id]));
          return guide.id;
        }
        return null;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWorkspace();
  }, [fetchWorkspace]);

  useEffect(() => {
    let stopped = false;
    let checking = false;
    const checkVaultRevision = async () => {
      if (!vaults.some((vault) => vault.id === activeVaultId)) return;
      if (checking) return;
      checking = true;
      try {
        const res = await fetch(`/api/vaults/${encodeURIComponent(activeVaultId)}/revision`);
        if (!res.ok) throw new Error(`Revision check failed with HTTP ${res.status}.`);
        const data = await res.json();
        if (stopped || typeof data.revision !== 'number') return;
        const previous = vaultRevisionRef.current.get(activeVaultId);
        vaultRevisionRef.current.set(activeVaultId, data.revision);
        if (previous !== undefined && previous !== data.revision) {
          await fetchWorkspace();
        }
      } catch (error) {
        console.error('Unable to check for external vault changes:', error);
      } finally {
        checking = false;
      }
    };
    void checkVaultRevision();
    const timer = window.setInterval(checkVaultRevision, 1500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [activeVaultId, fetchWorkspace, vaults]);

  useEffect(() => {
    let stopped = false;
    const checkConflicts = async () => {
      try {
        const res = await fetch('/api/conflicts');
        if (!res.ok) return;
        const data = await res.json();
        if (!stopped && (data.conflicts ?? []).length > 0) setShowConflictResolver(true);
      } catch {}
    };
    checkConflicts();
    const timer = window.setInterval(checkConflicts, 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd+K Search, Escape dismiss)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setShowCreateModal(false);
        setShowImportModal(false);
        setShowVaultManager(false);
        setDeleteConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 4D Search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({
        q: searchQuery.trim(),
        dimension: searchDimension,
      });
      if (activeProjectId !== 'all') params.set('projectId', activeProjectId);
      const res = await fetch(`/api/search?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setSearchHits(data.hits ?? []);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [searchQuery, searchDimension, activeProjectId]);

  const highlightedNodeIds = useMemo(
    () => new Set(searchHits.map((h) => h.node.id)),
    [searchHits],
  );

  const openNodeInWorkspace = useCallback(
    (nodeId: string, switchToWorkspace = true) => {
      setSelectedNodeId(nodeId);
      setOpenTabIds((prev) => (prev.includes(nodeId) ? prev : [...prev, nodeId]));
      if (switchToWorkspace) setView('workspace');
      fetch(`/api/nodes/${encodeURIComponent(nodeId)}/open`, { method: 'POST' }).catch(() => {});
    },
    [],
  );

  const activeVaultNodes = useMemo(
    () => nodes.filter((n) => n.vaultId === activeVaultId),
    [nodes, activeVaultId],
  );

  const activeVaultNodeIds = useMemo(
    () => new Set(activeVaultNodes.map((n) => n.id)),
    [activeVaultNodes],
  );

  const activeVaultRelationships = useMemo(
    () =>
      relationships.filter(
        (r) => activeVaultNodeIds.has(r.sourceId) && activeVaultNodeIds.has(r.targetId),
      ),
    [relationships, activeVaultNodeIds],
  );

  const activeVaultProjects = useMemo(
    () => projects.filter((p) => p.vaultId === activeVaultId),
    [projects, activeVaultId],
  );

  const openTabs = useMemo(
    () =>
      openTabIds
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is KnowledgeNode => n !== undefined && n.vaultId === activeVaultId),
    [openTabIds, nodes, activeVaultId],
  );

  const selectedNode = useMemo(
    () => activeVaultNodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeVaultNodes, selectedNodeId],
  );

  const sortedDates = useMemo(
    () => [...activeVaultNodes].map((n) => n.createdAt).sort((a, b) => a.localeCompare(b)),
    [activeVaultNodes],
  );
  const replayCutoffIso = useMemo(() => {
    if (replayIndex >= 100 || sortedDates.length === 0) return null;
    const idx = Math.max(
      0,
      Math.min(sortedDates.length - 1, Math.floor((replayIndex / 100) * sortedDates.length)),
    );
    return sortedDates[idx];
  }, [replayIndex, sortedDates]);

  const handleSelectVault = useCallback(
    (vaultId: string) => {
      setActiveVaultId(vaultId);
      setActiveProjectId('all');
      const vNodes = nodes.filter((n) => n.vaultId === vaultId);
      const doc = vNodes.find((n) => isSystemDocNode(n)) ?? vNodes[0] ?? null;
      if (doc) {
        setSelectedNodeId(doc.id);
        setOpenTabIds([doc.id]);
      } else {
        setSelectedNodeId(null);
        setOpenTabIds([]);
      }
    },
    [nodes],
  );

  const handleCloseTab = (nodeId: string) => {
    setOpenTabIds((prev) => {
      const next = prev.filter((id) => id !== nodeId);
      if (selectedNodeId === nodeId) {
        setSelectedNodeId(next[next.length - 1] ?? null);
      }
      return next;
    });
  };

  const handleCreateQuickNote = async (folderId?: string | null, projectId?: string) => {
    const existingUnt = nodes.filter((n) => n.title.startsWith('Untitled Note')).length;
    const title = existingUnt === 0 ? 'Untitled Note' : `Untitled Note ${existingUnt + 1}`;
    const res = await fetch('/api/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vaultId: activeVaultId,
        folderId: folderId ?? null,
        type: 'Note',
        title,
        content: `# ${title}\n\n`,
        projectIds: projectId ? [projectId] : activeProjectId !== 'all' ? [activeProjectId] : [],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      await fetchWorkspace();
      openNodeInWorkspace(data.node.id, true);
    }
  };

  const handleOpenDailyNote = async () => {
    const res = await fetch('/api/nodes/daily', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultId: activeVaultId }),
    });
    if (res.ok) {
      const data = await res.json();
      await fetchWorkspace();
      openNodeInWorkspace(data.node.id, true);
    }
  };

  const handleOpenWikilink = async (targetTitle: string) => {
    const existing = nodes.find(
      (n) => n.title.toLowerCase() === targetTitle.trim().toLowerCase(),
    );
    if (existing) {
      openNodeInWorkspace(existing.id, true);
      return;
    }
    // Create the linked note immediately inside the vault (Obsidian behavior)
    const res = await fetch('/api/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vaultId: activeVaultId,
        folderId: selectedNode?.folderId ?? null,
        type: 'Note',
        title: targetTitle.trim(),
        content: `# ${targetTitle.trim()}\n\n`,
        projectIds: activeProjectId !== 'all' ? [activeProjectId] : [],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      await fetchWorkspace();
      openNodeInWorkspace(data.node.id, true);
    }
  };

  const handleUpdateNode = async (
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
    expectedUpdatedAt?: string,
  ) => {
    const res = await fetch(`/api/nodes/${encodeURIComponent(nodeId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, expectedUpdatedAt }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `Save failed with HTTP ${res.status}.`);
    await fetchWorkspace();
  };

  const handleConflictResolved = async (result: {
    resolution: 'keep-dotmind' | 'keep-external' | 'keep-both';
    nodeId?: string;
  }) => {
    await fetchWorkspace();
    setExternalChangeSignal((signal) => signal + 1);
    if (result.resolution === 'keep-both' && result.nodeId) {
      openNodeInWorkspace(result.nodeId, true);
    }
  };

  const requestDeleteNode = async (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId);
    if (!target) return;
    setDeleteConfirm({
      kind: 'file',
      targetId: target.id,
      targetName: target.title,
      isProtectedSystemDoc: isSystemDocNode(target),
      description:
        'Deleting this file permanently removes the note, its version history, and connected edges from your local vault.',
      onConfirm: async () => {
        const res = await fetch(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to delete file.');
        }
        handleCloseTab(nodeId);
        await fetchWorkspace();
      },
    });
  };

  const requestDeleteFolder = async (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    setDeleteConfirm({
      kind: 'folder',
      targetId: target.id,
      targetName: target.name,
      description:
        'Deleting this folder removes the folder entry and moves any notes or subfolders inside it up to the parent level.',
      onConfirm: async () => {
        const res = await fetch(`/api/folders/${encodeURIComponent(folderId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to delete folder.');
        }
        await fetchWorkspace();
      },
    });
  };

  const requestClearVault = (vault: VaultRecord) => {
    setDeleteConfirm({
      kind: 'vault-clear',
      targetId: vault.id,
      targetName: vault.name,
      description:
        'Clearing this vault removes all notes, folders, and projects inside it. The built-in gold DOT MIND Documentation file is always preserved.',
      onConfirm: async () => {
        const res = await fetch(`/api/vaults/${encodeURIComponent(vault.id)}/clear`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmName: vault.name }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? 'Failed to clear vault.');
        }
        if (vault.id === activeVaultId) {
          setOpenTabIds([]);
          setSelectedNodeId(null);
        }
        await fetchWorkspace();
      },
    });
  };

  const requestDeleteVault = (vault: VaultRecord) => {
    setDeleteConfirm({
      kind: 'vault-delete',
      targetId: vault.id,
      targetName: vault.name,
      description:
        'Deleting this vault permanently removes the vault and all files stored inside it.',
      onConfirm: async () => {
        const res = await fetch(`/api/vaults/${encodeURIComponent(vault.id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmName: vault.name }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? 'Failed to delete vault.');
        }
        if (vault.id === activeVaultId) {
          const fallback = vaults.find((v) => v.id !== vault.id);
          if (fallback) setActiveVaultId(fallback.id);
          setOpenTabIds([]);
          setSelectedNodeId(null);
        }
        await fetchWorkspace();
      },
    });
  };

  const handleUpdateStorageConfig = async (
    motherDir: string,
    setupCompleted?: boolean,
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch('/api/storage/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ motherDir, setupCompleted }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error ?? 'Could not update storage folder.' };
    }
    if (data.storageConfig) setStorageConfig(data.storageConfig);
    return { ok: true };
  };

  const handleArchiveNode = async (nodeId: string) => {
    const res = await fetch(`/api/nodes/${encodeURIComponent(nodeId)}/archive`, {
      method: 'POST',
    });
    if (res.ok) {
      handleCloseTab(nodeId);
      await fetchWorkspace();
    }
  };

  const handleDuplicateNode = async (nodeId: string) => {
    const res = await fetch(`/api/nodes/${encodeURIComponent(nodeId)}/duplicate`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = await res.json();
      await fetchWorkspace();
      openNodeInWorkspace(data.node.id, true);
    }
  };

  const handleCreateNode = async (input: {
    type: string;
    title: string;
    content: string;
    memoryDimension: MemoryDimension;
    region: BrainRegionId;
    tags: string[];
    projectIds: string[];
  }) => {
    const res = await fetch('/api/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, vaultId: activeVaultId }),
    });
    if (res.ok) {
      const data = await res.json();
      await fetchWorkspace();
      openNodeInWorkspace(data.node.id, true);
    }
  };

  const handleCreateRelationship = async (input: {
    sourceId: string;
    targetId: string;
    type: RelationshipType;
    explanation: string;
    provenance?: RelationshipEdge['provenance'];
    confidence?: number;
    verificationStatus?: RelationshipEdge['verificationStatus'];
  }) => {
    const res = await fetch('/api/relationships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (res.ok) {
      await fetchWorkspace();
    }
  };

  const handleVerifyRelationship = async (relId: string) => {
    const res = await fetch(`/api/relationships/${encodeURIComponent(relId)}/verify`, {
      method: 'POST',
    });
    if (res.ok) {
      await fetchWorkspace();
    }
  };

  const handleDeleteRelationship = async (relId: string) => {
    const res = await fetch(`/api/relationships/${encodeURIComponent(relId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await fetchWorkspace();
    }
  };

  const handleExportVault = async () => {
    const res = await fetch('/api/vault/export');
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dotmind-vault-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdateDocumentSheets = async (
    docId: string,
    sheets: SheetPreviewData[],
  ): Promise<DocumentRecord | null> => {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/sheets`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheets }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    await fetchWorkspace();
    return data.document ?? null;
  };

  const handlePurgeDemo = async () => {
    setBrainActionLoading('purge');
    try {
      const res = await fetch('/api/vault/purge-demo', { method: 'POST' });
      if (res.ok) {
        setOpenTabIds([]);
        setSelectedNodeId(null);
        await fetchWorkspace();
      }
    } finally {
      setBrainActionLoading(null);
    }
  };

  const handleTestSparse = async () => {
    setBrainActionLoading('sparse');
    try {
      const res = await fetch('/api/vault/test-sparse', { method: 'POST' });
      if (res.ok) {
        setOpenTabIds([]);
        setSelectedNodeId(null);
        await fetchWorkspace();
      }
    } finally {
      setBrainActionLoading(null);
    }
  };

  const handleSeedBigData = async () => {
    setBrainActionLoading('bigdata');
    try {
      const res = await fetch('/api/vault/seed-big-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 390 }),
      });
      if (res.ok) {
        await fetchWorkspace();
      }
    } finally {
      setBrainActionLoading(null);
    }
  };

  const complexityLabel = useMemo(() => {
    if (activeVaultNodes.length === 0) return 'Empty Void';
    if (activeVaultNodes.length < 25) return 'Sparse Constellation';
    if (activeVaultNodes.length < 80) return 'Emerging Cortex';
    if (activeVaultNodes.length < 220) return 'Formed Cortex';
    return 'Dense Neural Cortex';
  }, [activeVaultNodes.length]);

  return (
    <div className="w-screen h-screen bg-[#050505] text-[#F5F5F5] flex flex-col overflow-hidden select-none">
      {/* TOP INSTRUMENT BAR */}
      <header className="h-11 shrink-0 border-b border-[#242424] bg-[#0F0F0F] px-3 flex items-center justify-between gap-3 z-30">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className="p-1.5 text-[#8A8A8A] hover:text-[#F5F5F5]"
            title="Toggle Knowledge Explorer"
          >
            {leftOpen ? (
              <VscLayoutSidebarLeft className="w-4 h-4" />
            ) : (
              <VscLayoutSidebarLeftOff className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setView('workspace')}
            className="flex items-center gap-2 text-left whitespace-nowrap shrink-0"
          >
            <DotMindLogo className="w-6 h-6 shrink-0" />
            <span className="font-display text-sm font-bold tracking-tight text-[#F5F5F5]">
              DOT MIND
            </span>
          </button>
        </div>

        {/* Universal 4-Dimension Search */}
        <div className="relative flex-1 max-w-lg">
          <div className="flex items-center border border-[#282828] bg-[#070707] focus-within:border-[#F5F5F5]">
            <VscSearch className="w-3.5 h-3.5 text-[#737373] ml-2.5 shrink-0" />
            <input
              ref={searchInputRef}
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Search notes, [[links]], graphs, timelines (Ctrl+K)..."
              className="w-full bg-transparent px-2.5 py-1 text-xs text-[#F5F5F5] placeholder-[#666666] focus:outline-none"
            />
            <select
              value={searchDimension}
              onChange={(e) =>
                setSearchDimension(
                  e.target.value as 'all' | 'fulltext' | 'semantic' | 'relationship' | 'temporal',
                )
              }
              className="bg-[#141414] border-l border-[#242424] px-2 py-1 text-[11px] font-mono text-[#BDBDBD] focus:outline-none"
            >
              <option value="all">4D All</option>
              <option value="fulltext">FTS5 Exact</option>
              <option value="semantic">Semantic</option>
              <option value="relationship">Graph Hop</option>
              <option value="temporal">Temporal</option>
            </select>
          </div>

          {searchOpen && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-[#141414] border border-[#333333] max-h-80 overflow-y-auto z-50 shadow-2xl">
              <div className="px-3 py-1.5 border-b border-[#242424] flex items-center justify-between text-[11px] font-mono text-[#8A8A8A]">
                <span>{searchHits.length} match(es)</span>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="text-[#BDBDBD] hover:text-[#F5F5F5]"
                >
                  Close
                </button>
              </div>
              {searchHits.length === 0 ? (
                <div className="p-4 text-xs text-[#737373]">No matching items in vault.</div>
              ) : (
                searchHits.map((hit) => (
                  <button
                    key={hit.node.id}
                    type="button"
                    onClick={() => {
                      openNodeInWorkspace(hit.node.id, true);
                      setSearchOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 border-b border-[#202020] hover:bg-[#1E1E1E] space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#F5F5F5]">{hit.node.title}</span>
                      <span className="font-mono text-[10px] text-[#38BDF8]">
                        {hit.matchDimension} · {hit.node.type}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8A8A8A] truncate">
                      {hit.pathExplanation ?? hit.snippet}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* View Switcher & Operating Mode */}
        <div className="flex items-center gap-2 shrink-0">
          <nav className="hidden md:flex items-center border border-[#262626] bg-[#080808] text-xs">
            {(
              [
                { id: 'workspace', label: 'Workspace', icon: VscEdit },
                { id: 'graph', label: 'Graph', icon: VscGraph },
                { id: 'brain', label: '3D Brain', icon: VscCircuitBoard },
                { id: 'projects', label: 'Projects', icon: VscOrganization },
                { id: 'browser', label: 'Browser', icon: VscGlobe },
                { id: 'health', label: 'Health', icon: VscPulse },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`px-2.5 py-1 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    view === item.id
                      ? 'bg-[#F5F5F5] text-[#050505] font-semibold'
                      : 'text-[#BDBDBD] hover:text-[#F5F5F5]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="p-1.5 text-[#8A8A8A] hover:text-[#F5F5F5]"
            title="Toggle Context Inspector"
          >
            {rightOpen ? (
              <VscLayoutSidebarRight className="w-4 h-4" />
            ) : (
              <VscLayoutSidebarRightOff className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE LAYOUT: Left Explorer + Center Stage + Right Inspector */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {leftOpen && (
          <KnowledgeExplorer
            vaults={vaults}
            activeVaultId={activeVaultId}
            folders={folders}
            nodes={nodes}
            projects={activeVaultProjects}
            selectedNodeId={selectedNodeId}
            activeProjectId={activeProjectId}
            storageConfig={storageConfig}
            onSelectVault={handleSelectVault}
            onOpenVaultManager={() => setShowVaultManager(true)}
            onCreateVault={async (name) => {
              const res = await fetch('/api/vaults', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name }),
              });
              if (res.ok) {
                const data = await res.json();
                await fetchWorkspace();
                setActiveVaultId(data.vault.id);
              }
            }}
            onSelectNode={(nid) => openNodeInWorkspace(nid, view !== 'graph' && view !== 'brain')}
            onCreateNote={(folderId) => handleCreateQuickNote(folderId)}
            onOpenDailyNote={handleOpenDailyNote}
            onOpenImportModal={(folderId) => {
              setImportTargetFolderId(folderId ?? null);
              setShowImportModal(true);
            }}
            onCreateFolder={async (name, parentId) => {
              await fetch('/api/folders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ vaultId: activeVaultId, parentId: parentId ?? null, name }),
              });
              await fetchWorkspace();
            }}
            onRenameFolder={async (folderId, name) => {
              await fetch(`/api/folders/${encodeURIComponent(folderId)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name }),
              });
              await fetchWorkspace();
            }}
            onDeleteFolder={requestDeleteFolder}
            onRenameNode={async (nodeId, title) => {
              await handleUpdateNode(nodeId, { title });
            }}
            onDuplicateNode={handleDuplicateNode}
            onMoveNodeToFolder={async (nodeId, folderId) => {
              await handleUpdateNode(nodeId, { folderId, skipVersion: true });
            }}
            onTogglePin={async (nodeId, next) => {
              await handleUpdateNode(nodeId, { isPinned: next, skipVersion: true });
            }}
            onToggleFavorite={async (nodeId, next) => {
              await handleUpdateNode(nodeId, { isFavorite: next, skipVersion: true });
            }}
            onDeleteNode={requestDeleteNode}
            onSelectProject={(pid) => setActiveProjectId(pid)}
            onOpenProjectEditor={(pid) => {
              setActiveProjectId(pid);
              setView('projects');
              setProjectEditSignal((s) => s + 1);
            }}
            onExportVault={handleExportVault}
            onPurgeDemo={handlePurgeDemo}
          />
        )}

        {/* CENTER WORKSPACE STAGE */}
        <main className="flex-1 min-w-0 h-full relative bg-[#090909] overflow-hidden">
          {view === 'workspace' && (
            <MarkdownEditorWorkspace
              externalChangeSignal={externalChangeSignal}
              openTabs={openTabs}
              activeNode={selectedNode}
              allNodes={nodes}
              folders={folders}
              documents={documents}
              onSelectTab={(nid) => openNodeInWorkspace(nid, false)}
              onCloseTab={handleCloseTab}
              onSaveNode={handleUpdateNode}
              onOpenWikilink={handleOpenWikilink}
              onCreateNewNote={() => handleCreateQuickNote(selectedNode?.folderId ?? null)}
              onOpenDailyNote={handleOpenDailyNote}
              onOpenImportModal={() => {
                setImportTargetFolderId(selectedNode?.folderId ?? null);
                setShowImportModal(true);
              }}
              onUpdateDocumentSheets={handleUpdateDocumentSheets}
            />
          )}

          {view === 'graph' && (
            <KnowledgeGraph2D
              nodes={activeVaultNodes}
              relationships={activeVaultRelationships}
              projects={activeVaultProjects}
              selectedNodeId={selectedNodeId}
              activeProjectId={activeProjectId}
              onSelectNode={(nid) => {
                setSelectedNodeId(nid);
                setRightOpen(true);
              }}
              onOpenInEditor={(nid) => openNodeInWorkspace(nid, true)}
            />
          )}

          {/* Persistent 3D Brain Canvas (Powers both Opening Splash Backdrop and Dedicated 3D Brain View) */}
          <div
            className={
              showOpening
                ? 'fixed inset-0 z-40 block'
                : `w-full h-full relative ${view === 'brain' ? 'block' : 'hidden'}`
            }
          >
            <NeuralBrainCanvas
              nodes={activeVaultNodes}
              relationships={activeVaultRelationships}
              selectedNodeId={showOpening ? null : selectedNodeId}
              activeRegion={showOpening ? 'all' : activeRegion}
              activeProjectId={showOpening ? 'all' : activeProjectId}
              activeMemory={showOpening ? 'all' : activeMemory}
              highlightedNodeIds={showOpening ? new Set() : highlightedNodeIds}
              explodeFactor={showOpening ? 0 : explodeFactor}
              replayCutoffIso={showOpening ? null : replayCutoffIso}
              colorByRegion={colorByRegion}
              showGuideContour={showGuideContour}
              ambientMode={showOpening}
              cameraResetSignal={cameraResetSignal}
              onSelectNode={(id) => {
                if (showOpening) return;
                setSelectedNodeId(id);
                if (id) setRightOpen(true);
              }}
              onHoverNode={(node, pos) => {
                if (showOpening) return;
                if (node && pos) setHoverInfo({ node, x: pos.x, y: pos.y });
                else setHoverInfo(null);
              }}
            />

            {!showOpening && (
              <>
                {/* Top-left 3D Brain HUD */}
                <div className="pointer-events-none absolute top-3 left-3 bg-[#0A0A0A]/90 border border-[#262626] px-3 py-2 text-[11px] space-y-0.5">
                  <div className="font-medium text-[#F5F5F5] flex items-center gap-2">
                    <span>
                      Neural Topology ·{' '}
                      {activeRegion === 'all'
                        ? 'Whole Brain'
                        : BRAIN_REGIONS.find((r) => r.id === activeRegion)?.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#38BDF8]">· {complexityLabel}</span>
                  </div>
                  <div className="font-mono text-[#8A8A8A]">
                    {activeVaultNodes.length} real knowledge nodes · {activeVaultRelationships.length} pathways
                  </div>
                  <div className="font-mono text-[10px] text-[#737373]">
                    Left-drag: Move · Right-drag: Rotate · Scroll: Zoom · Click node: Inspect
                  </div>
                </div>

                {/* Selected Node Open-in-Editor Action */}
                {selectedNode && (
                  <div className="absolute top-3 right-3 bg-[#0E0E0E] border border-[#2E2E2E] px-3 py-2 flex items-center gap-3 text-xs">
                    <span className="truncate max-w-[200px] font-medium text-[#F5F5F5]">
                      {selectedNode.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => openNodeInWorkspace(selectedNode.id, true)}
                      className="px-2 py-1 bg-[#F5F5F5] text-[#050505] font-semibold text-[11px] flex items-center gap-1"
                    >
                      <VscLinkExternal className="w-3 h-3" /> Open Note
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Hover Tooltip */}
            {!showOpening && hoverInfo && (
              <div
                style={{ left: hoverInfo.x + 14, top: hoverInfo.y + 14 }}
                className="pointer-events-none fixed z-40 bg-[#141414] border border-[#383838] px-2.5 py-1.5 text-xs max-w-[240px]"
              >
                <div className="text-[10px] font-mono text-[#38BDF8]">
                  {hoverInfo.node.type} · {hoverInfo.node.region}
                </div>
                <div className="font-medium text-[#F5F5F5] truncate">{hoverInfo.node.title}</div>
              </div>
            )}

            {/* Bottom 3D Filter & Data Complexity Bar */}
            {!showOpening && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-[#0E0E0E] border border-[#282828] px-3 py-1.5 flex flex-wrap items-center gap-2.5 text-[11px] max-w-[96%]">
              <select
                value={activeRegion}
                onChange={(e) => setActiveRegion(e.target.value as BrainRegionId | 'all')}
                className="bg-[#161616] border border-[#2C2C2C] px-2 py-1 text-[11px] text-[#F5F5F5]"
              >
                <option value="all">All Brain Regions</option>
                {BRAIN_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>

              <select
                value={activeMemory}
                onChange={(e) => setActiveMemory(e.target.value as MemoryDimension | 'all')}
                className="bg-[#161616] border border-[#2C2C2C] px-2 py-1 text-[11px] text-[#F5F5F5]"
              >
                <option value="all">All Memory Types</option>
                <option value="semantic">Semantic</option>
                <option value="episodic">Episodic</option>
                <option value="procedural">Procedural</option>
                <option value="associative">Associative</option>
                <option value="working">Working</option>
              </select>

              <label className="flex items-center gap-1.5 text-[#BDBDBD] cursor-pointer">
                <input
                  type="checkbox"
                  checked={colorByRegion}
                  onChange={(e) => setColorByRegion(e.target.checked)}
                  className="accent-[#F5F5F5]"
                />
                Region Tint
              </label>

              <label className="flex items-center gap-1.5 text-[#BDBDBD] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGuideContour}
                  onChange={(e) => setShowGuideContour(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                Guide Contour
              </label>

              <label className="flex items-center gap-1.5 font-mono text-[#BDBDBD]">
                <span>Expand</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(explodeFactor * 100)}
                  onChange={(e) => setExplodeFactor(Number(e.target.value) / 100)}
                  className="w-14 accent-[#F5F5F5]"
                />
              </label>

              <label className="flex items-center gap-1.5 font-mono text-[#BDBDBD]">
                <span>Replay</span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={replayIndex}
                  onChange={(e) => setReplayIndex(Number(e.target.value))}
                  className="w-14 accent-[#38BDF8]"
                />
              </label>

              <div className="flex items-center gap-1 pl-2 border-l border-[#282828] font-mono">
                <button
                  type="button"
                  disabled={brainActionLoading !== null}
                  onClick={handleTestSparse}
                  title="Switch vault to ~14 diverse anchor nodes to inspect sparse brain topology"
                  className="px-2 py-0.5 border border-[#2F2F2F] bg-[#161616] hover:border-[#F59E0B] text-[#E5E5E5] text-[10px] disabled:opacity-40"
                >
                  {brainActionLoading === 'sparse' ? '...' : 'Sparse (14)'}
                </button>
                <button
                  type="button"
                  disabled={brainActionLoading !== null}
                  onClick={handleSeedBigData}
                  title="Seed ~420 interconnected knowledge nodes across all brain lobes"
                  className="px-2 py-0.5 border border-[#38BDF8]/50 bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 text-[#38BDF8] text-[10px] disabled:opacity-40"
                >
                  {brainActionLoading === 'bigdata' ? '...' : 'Big Data (+420)'}
                </button>
                <button
                  type="button"
                  disabled={brainActionLoading !== null}
                  onClick={handlePurgeDemo}
                  title="Purge demo dataset to test empty/user-only brain state"
                  className="px-2 py-0.5 border border-[#F43F5E]/40 text-[#F43F5E] hover:bg-[#F43F5E]/10 text-[10px] disabled:opacity-40"
                >
                  {brainActionLoading === 'purge' ? '...' : 'Purge'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveRegion('all');
                  setActiveMemory('all');
                  setExplodeFactor(0);
                  setReplayIndex(100);
                  setCameraResetSignal((s) => s + 1);
                }}
                className="p-1 border border-[#2C2C2C] text-[#BDBDBD] hover:text-[#F5F5F5]"
                title="Reset Camera & Filters"
              >
                <VscRefresh className="w-3.5 h-3.5" />
              </button>
            </div>
            )}
          </div>

          {view === 'browser' && (
            <InternalBrowser
              bookmarks={bookmarks}
              activeNode={selectedNode}
              onCaptureSelectionAsNode={async ({ title, content, sourceUrl, linkToNodeId }) => {
                const res = await fetch('/api/nodes', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    vaultId: activeVaultId,
                    folderId: selectedNode?.folderId ?? null,
                    type: 'Reference',
                    title,
                    content,
                    region: 'occipital',
                    memoryDimension: 'semantic',
                    tags: ['web-capture'],
                    origin: sourceUrl,
                    projectIds: activeProjectId !== 'all' ? [activeProjectId] : [],
                  }),
                });
                if (res.ok) {
                  const data = await res.json();
                  if (linkToNodeId) {
                    await handleCreateRelationship({
                      sourceId: data.node.id,
                      targetId: linkToNodeId,
                      type: 'References',
                      explanation: `Captured from ${sourceUrl} inside DOT MIND Internal Browser.`,
                      provenance: 'manual',
                    });
                  }
                  await fetchWorkspace();
                  openNodeInWorkspace(data.node.id, true);
                }
              }}
              onAddBookmark={async (title, url, linkedNodeId) => {
                await fetch('/api/browser/bookmarks', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ title, url, linkedNodeId }),
                });
                await fetchWorkspace();
              }}
              onClose={() => setView('workspace')}
            />
          )}

          {(view === 'projects' || view === 'health') && (
            <CollaborationPanel
              key={view}
              initialTab={view === 'health' ? 'health' : 'collaboration'}
              projects={activeVaultProjects}
              nodes={activeVaultNodes}
              activeProjectId={activeProjectId}
              members={members}
              conversations={conversations}
              neuralHealth={neuralHealth}
              editRequestSignal={projectEditSignal}
              onSelectProject={(pid) => setActiveProjectId(pid)}
              onCreateProject={async (input) => {
                const res = await fetch('/api/projects', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...input, vaultId: activeVaultId }),
                });
                if (res.ok) {
                  const data = await res.json();
                  await fetchWorkspace();
                  setActiveProjectId(data.project.id);
                }
              }}
              onUpdateProject={async (projectId, patch) => {
                const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(patch),
                });
                if (res.ok) {
                  await fetchWorkspace();
                }
              }}
              onDeleteProject={async (projectId) => {
                const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
                  method: 'DELETE',
                });
                if (res.ok) {
                  if (activeProjectId === projectId) setActiveProjectId('all');
                  await fetchWorkspace();
                }
              }}
              onCreateProjectNote={(pid) => handleCreateQuickNote(null, pid)}
              onOpenNodeInEditor={(nid) => openNodeInWorkspace(nid, true)}
              onSendMessage={async ({ projectId, channelType, message }) => {
                await fetch(`/api/projects/${encodeURIComponent(projectId)}/messages`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    projectId,
                    channelType,
                    message,
                    author: 'Local Owner',
                    authorRole: 'Owner',
                  }),
                });
                await fetchWorkspace();
              }}
              onInviteMember={async ({ projectId, name, email, role }) => {
                await fetch(`/api/projects/${encodeURIComponent(projectId)}/members`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ name, email, role }),
                });
                await fetchWorkspace();
              }}
              onClose={() => setView('workspace')}
            />
          )}
        </main>

        {/* RIGHT CONTEXT INSPECTOR */}
        {rightOpen && (
          <ContextInspector
            node={selectedNode}
            allNodes={activeVaultNodes}
            folders={folders}
            projects={activeVaultProjects}
            relationships={activeVaultRelationships}
            onSelectNode={(nid) => openNodeInWorkspace(nid, view !== 'graph' && view !== 'brain')}
            onUpdateNode={handleUpdateNode}
            onArchiveNode={handleArchiveNode}
            onDeleteNode={requestDeleteNode}
            onCreateRelationship={handleCreateRelationship}
            onVerifyRelationship={handleVerifyRelationship}
            onDeleteRelationship={handleDeleteRelationship}
            onClose={() => setRightOpen(false)}
          />
        )}
      </div>

      <AnimatePresence>
        {showOpening && (
          <OpeningScreen
            loading={loading}
            nodeCount={activeVaultNodes.length}
            relationshipCount={activeVaultRelationships.length}
            vaults={vaults}
            activeVaultId={activeVaultId}
            storageConfig={storageConfig}
            onSelectVault={handleSelectVault}
            onCompleteSetup={(dir) => handleUpdateStorageConfig(dir, true)}
            onEnter={() => setShowOpening(false)}
          />
        )}
      </AnimatePresence>

      {showCreateModal && (
        <CreateNodeModal
          projects={activeVaultProjects}
          defaultProjectId={activeProjectId}
          onCreate={handleCreateNode}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {showImportModal && (
        <FileImportModal
          activeProjectId={activeProjectId}
          defaultFolderId={importTargetFolderId}
          activeVaultId={activeVaultId}
          onImportComplete={async (nodeId) => {
            await fetchWorkspace();
            openNodeInWorkspace(nodeId, true);
          }}
          onClose={() => setShowImportModal(false)}
        />
      )}

      {showVaultManager && (
        <VaultManagerModal
          vaults={vaults}
          activeVaultId={activeVaultId}
          nodes={nodes}
          storageConfig={storageConfig}
          onSelectVault={handleSelectVault}
          onCreateVault={async (name, description) => {
            const res = await fetch('/api/vaults', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name, description }),
            });
            if (res.ok) {
              const data = await res.json();
              await fetchWorkspace();
              setActiveVaultId(data.vault.id);
            }
          }}
          onRequestClearVault={requestClearVault}
          onRequestDeleteVault={requestDeleteVault}
          onUpdateMotherDir={(dir) => handleUpdateStorageConfig(dir, true)}
          onExportVaultJson={handleExportVault}
          onClose={() => setShowVaultManager(false)}
        />
      )}

      {showConflictResolver && (
        <ConflictResolverModal
          onClose={() => setShowConflictResolver(false)}
          onResolved={handleConflictResolved}
        />
      )}

      <DeleteConfirmModal
        request={deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
