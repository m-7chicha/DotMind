import { useMemo, useState } from 'react';
import {
  VscCalendar,
  VscChevronDown,
  VscChevronRight,
  VscCloudDownload,
  VscCloudUpload,
  VscCopy,
  VscDatabase,
  VscEdit,
  VscEllipsis,
  VscFolder,
  VscFolderOpened,
  VscHistory,
  VscLock,
  VscNewFile,
  VscNewFolder,
  VscPin,
  VscProject,
  VscSearch,
  VscSettingsGear,
  VscStarFull,
  VscSymbolNumeric,
  VscTrash,
} from 'react-icons/vsc';
import {
  isSystemDocNode,
  type FolderRecord,
  type KnowledgeNode,
  type ProjectUniverse,
  type StorageConfig,
  type VaultRecord,
} from '../shared/types.ts';
import { VscFileIcon } from './VscFileIcon.tsx';

interface KnowledgeExplorerProps {
  vaults: VaultRecord[];
  activeVaultId: string;
  folders: FolderRecord[];
  nodes: KnowledgeNode[];
  projects: ProjectUniverse[];
  selectedNodeId: string | null;
  activeProjectId: string | 'all';
  onSelectVault: (vaultId: string) => void;
  onCreateVault: (name: string) => Promise<void>;
  onSelectNode: (nodeId: string) => void;
  onCreateNote: (folderId?: string | null) => Promise<void>;
  onOpenDailyNote: () => Promise<void>;
  onOpenImportModal: (folderId?: string | null) => void;
  onCreateFolder: (name: string, parentId?: string | null) => Promise<void>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onRenameNode: (nodeId: string, newTitle: string) => Promise<void>;
  onDuplicateNode: (nodeId: string) => Promise<void>;
  onMoveNodeToFolder: (nodeId: string, folderId: string | null) => Promise<void>;
  onTogglePin: (nodeId: string, next: boolean) => Promise<void>;
  onToggleFavorite: (nodeId: string, next: boolean) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onSelectProject: (projectId: string | 'all') => void;
  onOpenProjectEditor?: (projectId: string) => void;
  onOpenVaultManager?: () => void;
  storageConfig?: StorageConfig | null;
  onExportVault: () => void;
  onPurgeDemo: () => Promise<void>;
}

export function KnowledgeExplorer({
  vaults,
  activeVaultId,
  folders,
  nodes,
  projects,
  selectedNodeId,
  activeProjectId,
  onSelectVault,
  onCreateVault,
  onSelectNode,
  onCreateNote,
  onOpenDailyNote,
  onOpenImportModal,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onRenameNode,
  onDuplicateNode,
  onMoveNodeToFolder,
  onTogglePin,
  onToggleFavorite,
  onDeleteNode,
  onSelectProject,
  onOpenProjectEditor,
  onOpenVaultManager,
  storageConfig,
  onExportVault,
  onPurgeDemo,
}: KnowledgeExplorerProps) {
  const [filterText, setFilterText] = useState('');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(['fld_inbox', 'fld_arch', 'fld_arch_adr', 'fld_research']),
  );

  const [sectionOpen, setSectionOpen] = useState({
    favorites: true,
    recent: false,
    files: true,
    tags: false,
    projects: true,
  });

  // Inline creation / rename dialogs (no window.prompt / window.alert in iframe!)
  const [showNewVault, setShowNewVault] = useState(false);
  const [newVaultName, setNewVaultName] = useState('');

  const [folderDraft, setFolderDraft] = useState<{
    mode: 'create' | 'rename';
    parentId?: string | null;
    folderId?: string;
    value: string;
  } | null>(null);

  const [nodeActionMenu, setNodeActionMenu] = useState<string | null>(null);
  const [folderActionMenu, setFolderActionMenu] = useState<string | null>(null);
  const [renamingNode, setRenamingNode] = useState<{ id: string; value: string } | null>(null);
  const [movingNode, setMovingNode] = useState<{ id: string; folderId: string | null } | null>(null);
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const vaultFolders = useMemo(
    () => folders.filter((f) => f.vaultId === activeVaultId),
    [folders, activeVaultId],
  );

  const vaultNodes = useMemo(
    () => nodes.filter((n) => n.vaultId === activeVaultId),
    [nodes, activeVaultId],
  );

  const filteredNodes = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return vaultNodes.filter((n) => {
      if (activeProjectId !== 'all' && !n.projectIds.includes(activeProjectId)) return false;
      if (activeTagFilter && !n.tags.includes(activeTagFilter)) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        n.type.toLowerCase().includes(q)
      );
    });
  }, [vaultNodes, filterText, activeProjectId, activeTagFilter]);

  const pinnedAndFavorites = useMemo(
    () =>
      vaultNodes
        .filter((n) => isSystemDocNode(n) || n.isPinned || n.isFavorite)
        .sort((a, b) => {
          const aSys = isSystemDocNode(a) ? 1 : 0;
          const bSys = isSystemDocNode(b) ? 1 : 0;
          if (aSys !== bSys) return bSys - aSys;
          return Number(b.isPinned) - Number(a.isPinned);
        }),
    [vaultNodes],
  );

  const recentNodes = useMemo(
    () =>
      [...vaultNodes]
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt))
        .slice(0, 6),
    [vaultNodes],
  );

  const allTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of vaultNodes) {
      for (const t of n.tags) {
        map.set(t, (map.get(t) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [vaultNodes]);

  const demoCount = useMemo(() => vaultNodes.filter((n) => n.isDemo).length, [vaultNodes]);

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNodeRow = (node: KnowledgeNode, depth = 0) => {
    const isSelected = node.id === selectedNodeId;
    const isMenuOpen = nodeActionMenu === node.id;
    const isGoldDoc = isSystemDocNode(node);

    if (renamingNode?.id === node.id) {
      return (
        <form
          key={node.id}
          onSubmit={async (e) => {
            e.preventDefault();
            if (renamingNode.value.trim()) {
              await onRenameNode(node.id, renamingNode.value.trim());
            }
            setRenamingNode(null);
          }}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          className="pr-2 py-1"
        >
          <input
            autoFocus
            value={renamingNode.value}
            onChange={(e) => setRenamingNode({ ...renamingNode, value: e.target.value })}
            onBlur={() => setRenamingNode(null)}
            className="w-full bg-[#080808] border border-[#F5F5F5] px-2 py-0.5 text-xs text-[#F5F5F5] focus:outline-none"
          />
        </form>
      );
    }

    return (
      <div
        key={node.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/dotmind-node-id', node.id);
          e.dataTransfer.setData('text/plain', node.id);
          e.dataTransfer.effectAllowed = 'move';
          setDraggedNodeId(node.id);
        }}
        onDragEnd={() => {
          setDraggedNodeId(null);
          setDragOverTarget(null);
        }}
        className={`group relative flex items-center justify-between pr-1.5 py-1 text-xs cursor-pointer transition-colors ${
          draggedNodeId === node.id ? 'opacity-45' : ''
        } ${
          isGoldDoc
            ? isSelected
              ? 'bg-[#2A220D] text-[#FDE68A] font-semibold border-y border-[#F5C451]/45'
              : 'bg-[#19150A] text-[#F5C451] hover:bg-[#231D0D] hover:text-[#FDE68A] font-medium border-y border-[#F5C451]/20'
            : isSelected
              ? 'bg-[#242424] text-[#FFFFFF] font-medium'
              : 'text-[#C8C8C8] hover:bg-[#1B1B1B] hover:text-[#F5F5F5]'
        }`}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        <button
          type="button"
          onClick={() => {
            onSelectNode(node.id);
            setNodeActionMenu(null);
            setFolderActionMenu(null);
          }}
          className="flex-1 min-w-0 flex items-center gap-1.5 text-left"
        >
          <VscFileIcon node={node} />
          <span className="truncate">{node.title}</span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isGoldDoc ? (
            <VscLock className="w-3 h-3 text-[#F5C451]" title="Fixed App Documentation" />
          ) : (
            node.isPinned && <VscPin className="w-3 h-3 text-[#38BDF8]" />
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFolderActionMenu(null);
              setNodeActionMenu(isMenuOpen ? null : node.id);
            }}
            className={`p-0.5 text-[#737373] hover:text-[#F5F5F5] ${
              isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
            title="Item actions"
          >
            <VscEllipsis className="w-3.5 h-3.5" />
          </button>
        </div>

        {isMenuOpen && (
          <div className="absolute right-2 top-full z-40 w-44 bg-[#181818] border border-[#343434] shadow-2xl py-1 text-[11px]">
            {!isGoldDoc && (
              <button
                type="button"
                onClick={() => {
                  setRenamingNode({ id: node.id, value: node.title });
                  setNodeActionMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
              >
                <VscEdit className="w-3.5 h-3.5" /> Rename Note
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await onDuplicateNode(node.id);
                setNodeActionMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
            >
              <VscCopy className="w-3.5 h-3.5" /> Duplicate
            </button>
            {!isGoldDoc && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await onTogglePin(node.id, !node.isPinned);
                    setNodeActionMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                >
                  <VscPin className="w-3.5 h-3.5" /> {node.isPinned ? 'Unpin Note' : 'Pin Note'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onToggleFavorite(node.id, !node.isFavorite);
                    setNodeActionMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                >
                  <VscStarFull className="w-3.5 h-3.5" /> {node.isFavorite ? 'Remove Favorite' : 'Add Favorite'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMovingNode({ id: node.id, folderId: node.folderId });
                    setNodeActionMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                >
                  <VscFolder className="w-3.5 h-3.5" /> Move to Folder...
                </button>
              </>
            )}
            <div className="my-1 border-t border-[#2A2A2A]" />
            <button
              type="button"
              onClick={async () => {
                setNodeActionMenu(null);
                await onDeleteNode(node.id);
              }}
              className="w-full px-3 py-1.5 text-left text-[#F43F5E] hover:bg-[#252525] flex items-center gap-2"
            >
              <VscTrash className="w-3.5 h-3.5" /> {isGoldDoc ? 'Protected Doc...' : 'Delete Permanently'}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderFolderBranch = (parentId: string | null, depth = 0) => {
    const childFolders = vaultFolders.filter((f) => f.parentId === parentId);
    const childNodes = filteredNodes.filter((n) => (n.folderId ?? null) === parentId);

    return (
      <>
        {childFolders.map((folder) => {
          const isOpen = expandedFolders.has(folder.id) || filterText.trim().length > 0;
          const isMenuOpen = folderActionMenu === folder.id;
          const totalInside =
            filteredNodes.filter((n) => n.folderId === folder.id).length +
            vaultFolders.filter((f) => f.parentId === folder.id).length;

          const isDropHere = dragOverTarget === folder.id;

          return (
            <div key={folder.id}>
              <div
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/dotmind-node-id') || draggedNodeId) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverTarget !== folder.id) setDragOverTarget(folder.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverTarget === folder.id) setDragOverTarget(null);
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  const nid = e.dataTransfer.getData('text/dotmind-node-id') || draggedNodeId;
                  setDragOverTarget(null);
                  setDraggedNodeId(null);
                  if (nid) {
                    setExpandedFolders((p) => new Set(p).add(folder.id));
                    await onMoveNodeToFolder(nid, folder.id);
                  }
                }}
                className={`group relative flex items-center justify-between pr-1.5 py-1 text-xs text-[#D4D4D4] hover:bg-[#1B1B1B] transition-colors ${
                  isDropHere ? 'border border-[#38BDF8] bg-[#38BDF8]/10 text-[#FFFFFF]' : ''
                }`}
                style={{ paddingLeft: `${depth * 14 + 6}px` }}
              >
                <button
                  type="button"
                  onClick={() => toggleFolder(folder.id)}
                  className="flex-1 min-w-0 flex items-center gap-1.5 text-left"
                >
                  {isOpen ? (
                    <VscChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                  ) : (
                    <VscChevronRight className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                  )}
                  {isOpen ? (
                    <VscFolderOpened className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                  ) : (
                    <VscFolder className="w-3.5 h-3.5 text-[#C8A24A] shrink-0" />
                  )}
                  <span className="truncate font-medium">{folder.name}</span>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-mono text-[10px] text-[#666666]">{totalInside}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setNodeActionMenu(null);
                      setFolderActionMenu(isMenuOpen ? null : folder.id);
                    }}
                    className={`p-0.5 text-[#737373] hover:text-[#F5F5F5] ${
                      isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <VscEllipsis className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isMenuOpen && (
                  <div className="absolute right-2 top-full z-40 w-44 bg-[#181818] border border-[#343434] shadow-2xl py-1 text-[11px]">
                    <button
                      type="button"
                      onClick={async () => {
                        setFolderActionMenu(null);
                        setExpandedFolders((p) => new Set(p).add(folder.id));
                        await onCreateNote(folder.id);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                    >
                      <VscNewFile className="w-3.5 h-3.5" /> New Note Here
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFolderActionMenu(null);
                        setExpandedFolders((p) => new Set(p).add(folder.id));
                        setFolderDraft({ mode: 'create', parentId: folder.id, value: '' });
                      }}
                      className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                    >
                      <VscNewFolder className="w-3.5 h-3.5" /> New Subfolder
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFolderActionMenu(null);
                        setFolderDraft({ mode: 'rename', folderId: folder.id, value: folder.name });
                      }}
                      className="w-full px-3 py-1.5 text-left text-[#E5E5E5] hover:bg-[#252525] flex items-center gap-2"
                    >
                      <VscEdit className="w-3.5 h-3.5" /> Rename Folder
                    </button>
                    <div className="my-1 border-t border-[#2A2A2A]" />
                    <button
                      type="button"
                      onClick={async () => {
                        setFolderActionMenu(null);
                        await onDeleteFolder(folder.id);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[#F43F5E] hover:bg-[#252525] flex items-center gap-2"
                    >
                      <VscTrash className="w-3.5 h-3.5" /> Delete Folder
                    </button>
                  </div>
                )}
              </div>

              {isOpen && renderFolderBranch(folder.id, depth + 1)}
            </div>
          );
        })}
        {childNodes.map((n) => renderNodeRow(n, depth))}
      </>
    );
  };

  return (
    <aside className="w-[272px] shrink-0 h-full border-r border-[#262626] bg-[#121212] flex flex-col overflow-hidden">
      {/* Vault Selector & Quick Actions */}
      <div className="p-3 border-b border-[#242424] space-y-2.5">
        <div className="flex items-center gap-1.5">
          <VscDatabase className="w-4 h-4 text-[#38BDF8] shrink-0" />
          <select
            value={activeVaultId}
            onChange={(e) => onSelectVault(e.target.value)}
            className="flex-1 min-w-0 bg-[#0A0A0A] border border-[#2C2C2C] px-2 py-1 text-xs font-medium text-[#F5F5F5] focus:outline-none"
          >
            {vaults.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          {onOpenVaultManager ? (
            <button
              type="button"
              onClick={onOpenVaultManager}
              title="Manage Vaults & Mother Storage Folder"
              className="p-1 border border-[#2C2C2C] bg-[#0A0A0A] text-[#BDBDBD] hover:text-[#38BDF8] hover:border-[#38BDF8]"
            >
              <VscSettingsGear className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewVault((v) => !v)}
              title="Create New Vault"
              className="p-1 border border-[#2C2C2C] bg-[#0A0A0A] text-[#BDBDBD] hover:text-[#F5F5F5]"
            >
              <VscNewFolder className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {showNewVault && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newVaultName.trim()) return;
              await onCreateVault(newVaultName.trim());
              setNewVaultName('');
              setShowNewVault(false);
            }}
            className="flex items-center gap-1"
          >
            <input
              autoFocus
              value={newVaultName}
              onChange={(e) => setNewVaultName(e.target.value)}
              placeholder="New vault name..."
              className="flex-1 bg-[#080808] border border-[#383838] px-2 py-1 text-xs text-[#F5F5F5]"
            />
            <button type="submit" className="px-2 py-1 bg-[#F5F5F5] text-[#050505] text-[11px] font-semibold">
              Add
            </button>
          </form>
        )}

        {/* VS Code-style Vault Action Buttons */}
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => onCreateNote(vaultFolders[0]?.id ?? null)}
            title="New Note"
            className="py-1.5 border border-[#282828] bg-[#181818] hover:bg-[#232323] text-[#E5E5E5] flex items-center justify-center gap-1 text-[11px]"
          >
            <VscNewFile className="w-4 h-4 text-[#38BDF8]" />
          </button>
          <button
            type="button"
            onClick={() => setFolderDraft({ mode: 'create', parentId: null, value: '' })}
            title="New Folder"
            className="py-1.5 border border-[#282828] bg-[#181818] hover:bg-[#232323] text-[#E5E5E5] flex items-center justify-center gap-1 text-[11px]"
          >
            <VscNewFolder className="w-4 h-4 text-[#F5C451]" />
          </button>
          <button
            type="button"
            onClick={onOpenDailyNote}
            title="Today's Daily Note"
            className="py-1.5 border border-[#282828] bg-[#181818] hover:bg-[#232323] text-[#E5E5E5] flex items-center justify-center gap-1 text-[11px]"
          >
            <VscCalendar className="w-4 h-4 text-[#F59E0B]" />
          </button>
          <button
            type="button"
            onClick={() => onOpenImportModal(vaultFolders[0]?.id ?? null)}
            title="Import File (PDF, CSV, XLSX, MD)"
            className="py-1.5 border border-[#282828] bg-[#181818] hover:bg-[#232323] text-[#E5E5E5] flex items-center justify-center gap-1 text-[11px]"
          >
            <VscCloudUpload className="w-4 h-4 text-[#34D399]" />
          </button>
        </div>

        {/* Explorer Filter */}
        <div className="flex items-center border border-[#282828] bg-[#090909] px-2 py-1">
          <VscSearch className="w-3.5 h-3.5 text-[#666666] mr-1.5 shrink-0" />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter notes, tags, files..."
            className="w-full bg-transparent text-xs text-[#F5F5F5] placeholder-[#666666] focus:outline-none"
          />
        </div>

        {/* Inline Folder Create/Rename Form */}
        {folderDraft && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (folderDraft.value.trim()) {
                if (folderDraft.mode === 'create') {
                  await onCreateFolder(folderDraft.value.trim(), folderDraft.parentId ?? null);
                } else if (folderDraft.folderId) {
                  await onRenameFolder(folderDraft.folderId, folderDraft.value.trim());
                }
              }
              setFolderDraft(null);
            }}
            className="p-2 border border-[#363636] bg-[#0B0B0B] space-y-1.5"
          >
            <div className="text-[10px] font-mono text-[#A3A3A3]">
              {folderDraft.mode === 'create' ? 'New Folder Name' : 'Rename Folder'}
            </div>
            <div className="flex gap-1">
              <input
                autoFocus
                value={folderDraft.value}
                onChange={(e) => setFolderDraft({ ...folderDraft, value: e.target.value })}
                placeholder="Folder name..."
                className="flex-1 bg-[#141414] border border-[#2E2E2E] px-2 py-1 text-xs text-[#F5F5F5]"
              />
              <button type="submit" className="px-2 py-1 bg-[#F5F5F5] text-[#050505] text-[11px] font-semibold">
                Save
              </button>
              <button
                type="button"
                onClick={() => setFolderDraft(null)}
                className="px-2 py-1 border border-[#333333] text-[11px] text-[#BDBDBD]"
              >
                ×
              </button>
            </div>
          </form>
        )}

        {/* Move Node Dialog */}
        {movingNode && (
          <div className="p-2 border border-[#363636] bg-[#0B0B0B] space-y-1.5 text-xs">
            <div className="text-[10px] font-mono text-[#A3A3A3]">Move Note to Folder</div>
            <select
              value={movingNode.folderId ?? ''}
              onChange={(e) => setMovingNode({ ...movingNode, folderId: e.target.value || null })}
              className="w-full bg-[#141414] border border-[#2E2E2E] px-2 py-1 text-xs text-[#F5F5F5]"
            >
              <option value="">(Vault Root)</option>
              {vaultFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setMovingNode(null)}
                className="px-2 py-0.5 border border-[#333333] text-[11px] text-[#BDBDBD]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onMoveNodeToFolder(movingNode.id, movingNode.folderId);
                  setMovingNode(null);
                }}
                className="px-2 py-0.5 bg-[#F5F5F5] text-[#050505] text-[11px] font-semibold"
              >
                Move
              </button>
            </div>
          </div>
        )}

        {(activeTagFilter || activeProjectId !== 'all') && (
          <div className="flex items-center justify-between text-[11px] text-[#38BDF8] bg-[#181818] px-2 py-1 border border-[#2A2A2A]">
            <span className="truncate">
              Filter:{' '}
              {activeTagFilter
                ? `#${activeTagFilter}`
                : projects.find((p) => p.id === activeProjectId)?.name}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveTagFilter(null);
                onSelectProject('all');
              }}
              className="text-[#F5F5F5] hover:underline ml-2"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Explorer Tree */}
      <div className="flex-1 overflow-y-auto py-1">
        {/* Pinned & Favorites */}
        {pinnedAndFavorites.length > 0 && (
          <div className="border-b border-[#202020] pb-1 mb-1">
            <button
              type="button"
              onClick={() => setSectionOpen((s) => ({ ...s, favorites: !s.favorites }))}
              className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-[#9E9E9E] hover:text-[#F5F5F5]"
            >
              <span className="flex items-center gap-1.5">
                {sectionOpen.favorites ? <VscChevronDown className="w-3.5 h-3.5" /> : <VscChevronRight className="w-3.5 h-3.5" />}
                <VscStarFull className="w-3.5 h-3.5 text-[#F5C451]" /> Pinned & Favorites
              </span>
              <span className="font-mono text-[10px]">{pinnedAndFavorites.length}</span>
            </button>
            {sectionOpen.favorites && pinnedAndFavorites.map((n) => renderNodeRow(n, 0))}
          </div>
        )}

        {/* Recent Files */}
        <div className="border-b border-[#202020] pb-1 mb-1">
          <button
            type="button"
            onClick={() => setSectionOpen((s) => ({ ...s, recent: !s.recent }))}
            className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-[#9E9E9E] hover:text-[#F5F5F5]"
          >
            <span className="flex items-center gap-1.5">
              {sectionOpen.recent ? <VscChevronDown className="w-3.5 h-3.5" /> : <VscChevronRight className="w-3.5 h-3.5" />}
              <VscHistory className="w-3.5 h-3.5 text-[#93C5FD]" /> Recent Files
            </span>
            <span className="font-mono text-[10px]">{recentNodes.length}</span>
          </button>
          {sectionOpen.recent && recentNodes.map((n) => renderNodeRow(n, 0))}
        </div>

        {/* Vault Files & Folders */}
        <div className="border-b border-[#202020] pb-1 mb-1">
          <button
            type="button"
            onClick={() => setSectionOpen((s) => ({ ...s, files: !s.files }))}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('text/dotmind-node-id') || draggedNodeId) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverTarget !== '__root__') setDragOverTarget('__root__');
              }
            }}
            onDragLeave={() => {
              if (dragOverTarget === '__root__') setDragOverTarget(null);
            }}
            onDrop={async (e) => {
              e.preventDefault();
              const nid = e.dataTransfer.getData('text/dotmind-node-id') || draggedNodeId;
              setDragOverTarget(null);
              setDraggedNodeId(null);
              if (nid) {
                setSectionOpen((s) => ({ ...s, files: true }));
                await onMoveNodeToFolder(nid, null);
              }
            }}
            className={`w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold transition-colors ${
              dragOverTarget === '__root__'
                ? 'border border-[#38BDF8] bg-[#38BDF8]/10 text-[#FFFFFF]'
                : 'text-[#9E9E9E] hover:text-[#F5F5F5]'
            }`}
            title="Drop a file here to move it to Vault Root"
          >
            <span className="flex items-center gap-1.5">
              {sectionOpen.files ? <VscChevronDown className="w-3.5 h-3.5" /> : <VscChevronRight className="w-3.5 h-3.5" />}
              <VscFolderOpened className="w-3.5 h-3.5 text-[#F5C451]" />
              Vault Files
            </span>
            <span className="font-mono text-[10px]">{filteredNodes.length}</span>
          </button>
          {sectionOpen.files && renderFolderBranch(null, 0)}
        </div>

        {/* Projects */}
        <div className="border-b border-[#202020] pb-1 mb-1">
          <button
            type="button"
            onClick={() => setSectionOpen((s) => ({ ...s, projects: !s.projects }))}
            className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-[#9E9E9E] hover:text-[#F5F5F5]"
          >
            <span className="flex items-center gap-1.5">
              {sectionOpen.projects ? <VscChevronDown className="w-3.5 h-3.5" /> : <VscChevronRight className="w-3.5 h-3.5" />}
              <VscProject className="w-3.5 h-3.5 text-[#38BDF8]" /> Projects
            </span>
            <span className="font-mono text-[10px]">{projects.length}</span>
          </button>
          {sectionOpen.projects &&
            projects.map((p) => {
              const count = vaultNodes.filter((n) => n.projectIds.includes(p.id)).length;
              return (
                <div
                  key={p.id}
                  className={`group w-full px-3 py-1 text-xs flex items-center justify-between gap-1.5 ${
                    activeProjectId === p.id
                      ? 'bg-[#222222] text-[#FFFFFF] font-medium'
                      : 'text-[#BDBDBD] hover:bg-[#1B1B1B]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(activeProjectId === p.id ? 'all' : p.id)}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left"
                  >
                    <span className="w-1.5 h-3 shrink-0" style={{ backgroundColor: p.color }} />
                    <span className="truncate">{p.name}</span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenProjectEditor && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProjectEditor(p.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-[#737373] hover:text-[#38BDF8]"
                        title="Edit Project"
                      >
                        <VscEdit className="w-3 h-3" />
                      </button>
                    )}
                    <span className="font-mono text-[10px] text-[#737373]">{count}</span>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Tags */}
        <div className="pb-2">
          <button
            type="button"
            onClick={() => setSectionOpen((s) => ({ ...s, tags: !s.tags }))}
            className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-[#9E9E9E] hover:text-[#F5F5F5]"
          >
            <span className="flex items-center gap-1.5">
              {sectionOpen.tags ? <VscChevronDown className="w-3.5 h-3.5" /> : <VscChevronRight className="w-3.5 h-3.5" />}
              <VscSymbolNumeric className="w-3.5 h-3.5 text-[#A78BFA]" /> Tags
            </span>
            <span className="font-mono text-[10px]">{allTags.length}</span>
          </button>
          {sectionOpen.tags && (
            <div className="px-3 py-1 space-y-0.5">
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTagFilter(activeTagFilter === tag ? null : tag)}
                  className={`w-full flex items-center justify-between text-[11px] py-0.5 px-1.5 ${
                    activeTagFilter === tag
                      ? 'bg-[#242424] text-[#38BDF8]'
                      : 'text-[#BDBDBD] hover:text-[#F5F5F5]'
                  }`}
                >
                  <span className="font-mono truncate">#{tag}</span>
                  <span className="font-mono text-[10px] text-[#666666]">{count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Vault Footer: Storage path, Demo Seed Disclosure + Export */}
      <div className="p-2.5 border-t border-[#242424] bg-[#0E0E0E] space-y-1.5 text-[11px]">
        {storageConfig && onOpenVaultManager && (
          <button
            type="button"
            onClick={onOpenVaultManager}
            title={storageConfig.motherDir}
            className="w-full text-left font-mono text-[10px] text-[#8A8A8A] hover:text-[#F5F5F5] flex items-center justify-between gap-1.5 px-1 py-0.5"
          >
            <span className="truncate flex items-center gap-1">
              <VscFolder className="w-3 h-3 text-[#F5C451] shrink-0" />
              {storageConfig.displayPath}
            </span>
            <span className="text-[#38BDF8] shrink-0">Vaults</span>
          </button>
        )}
        {demoCount > 0 && (
          <div className="flex items-center justify-between text-[#F59E0B] bg-[#16140E] border border-[#F59E0B]/30 px-2 py-1">
            <span>Demo seed ({demoCount})</span>
            <button
              type="button"
              onClick={onPurgeDemo}
              className="text-[#F43F5E] hover:underline font-medium"
            >
              Purge
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={onExportVault}
          className="w-full py-1 border border-[#2A2A2A] bg-[#161616] hover:bg-[#202020] text-[#BDBDBD] flex items-center justify-center gap-1.5"
        >
          <VscCloudDownload className="w-3.5 h-3.5" /> Export Vault JSON
        </button>
      </div>
    </aside>
  );
}
