import { useEffect, useState } from 'react';
import {
  VscArrowUp,
  VscCheck,
  VscClearAll,
  VscClose,
  VscCloudDownload,
  VscDatabase,
  VscFolder,
  VscFolderOpened,
  VscNewFolder,
  VscTrash,
} from 'react-icons/vsc';
import type {
  KnowledgeNode,
  StorageConfig,
  StorageDirectoryEntry,
  VaultRecord,
} from '../shared/types.ts';

interface VaultManagerModalProps {
  vaults: VaultRecord[];
  activeVaultId: string;
  nodes: KnowledgeNode[];
  storageConfig: StorageConfig | null;
  onSelectVault: (vaultId: string) => void;
  onCreateVault: (name: string, description?: string) => Promise<void>;
  onRequestClearVault: (vault: VaultRecord) => void;
  onRequestDeleteVault: (vault: VaultRecord) => void;
  onUpdateMotherDir: (motherDir: string) => Promise<{ ok: boolean; error?: string }>;
  onExportVaultJson: () => void;
  onClose: () => void;
}

export function VaultManagerModal({
  vaults,
  activeVaultId,
  nodes,
  storageConfig,
  onSelectVault,
  onCreateVault,
  onRequestClearVault,
  onRequestDeleteVault,
  onUpdateMotherDir,
  onExportVaultJson,
  onClose,
}: VaultManagerModalProps) {
  const [newVaultName, setNewVaultName] = useState('');
  const [newVaultDesc, setNewVaultDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const [showBrowser, setShowBrowser] = useState(false);
  const [browsePath, setBrowsePath] = useState(storageConfig?.motherDir ?? '');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<StorageDirectoryEntry[]>([]);
  const [manualDirInput, setManualDirInput] = useState(storageConfig?.motherDir ?? '');
  const [newSubfolder, setNewSubfolder] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [migrationPreview, setMigrationPreview] = useState<any | null>(null);
  const [migrationResult, setMigrationResult] = useState<any | null>(null);

  const previewMigration = async (vaultId: string) => {
    setErrorMsg(null);
    setMigrationResult(null);
    const res = await fetch(`/api/vaults/${encodeURIComponent(vaultId)}/migration-preview`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Unable to preview migration.');
      return;
    }
    setMigrationPreview(data);
  };

  const executeMigration = async (vaultId: string) => {
    setErrorMsg(null);
    const res = await fetch(`/api/vaults/${encodeURIComponent(vaultId)}/migrate-markdown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Migration failed.');
      setMigrationPreview(data.preview ?? migrationPreview);
      return;
    }
    setMigrationResult(data);
    setStatusMsg(`Migration verified: ${data.writtenFiles} Markdown files and ${data.copiedAttachments} attachments.`);
  };

  const loadDirectory = async (dir?: string) => {
    setErrorMsg(null);
    const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
    const res = await fetch(`/api/storage/browse${qs}`);
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Unable to browse folder.');
      return;
    }
    setBrowsePath(data.currentPath);
    setManualDirInput(data.currentPath);
    setParentPath(data.parentPath ?? null);
    setEntries(data.entries ?? []);
  };

  useEffect(() => {
    if (storageConfig?.motherDir) {
      setManualDirInput(storageConfig.motherDir);
      setBrowsePath(storageConfig.motherDir);
    }
  }, [storageConfig?.motherDir]);

  useEffect(() => {
    if (showBrowser) {
      loadDirectory(browsePath || undefined);
    }
  }, [showBrowser]);

  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubfolder.trim()) return;
    setErrorMsg(null);
    const res = await fetch('/api/storage/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parentDir: browsePath, name: newSubfolder.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Unable to create subfolder.');
      return;
    }
    setNewSubfolder('');
    if (data.listing) {
      setEntries(data.listing.entries ?? []);
    }
    setStatusMsg(`Created folder: ${data.createdPath}`);
  };

  const handleApplyMotherDir = async (targetPath: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const result = await onUpdateMotherDir(targetPath);
    if (!result.ok) {
      setErrorMsg(result.error ?? 'Could not save mother storage directory.');
      return;
    }
    setStatusMsg('Mother storage directory updated.');
    setShowBrowser(false);
  };

  const handleBrowserExportFolder = async (vault: VaultRecord) => {
    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> })
      .showDirectoryPicker;
    if (!picker) {
      onExportVaultJson();
      setStatusMsg('Browser direct folder API unavailable here — downloaded portable vault JSON instead.');
      return;
    }
    try {
      const rootHandle = await picker();
      const folderHandle = await rootHandle.getDirectoryHandle(
        vault.name.replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || 'DotMindVault',
        { create: true },
      );
      const vaultNodes = nodes.filter((n) => n.vaultId === vault.id);
      let count = 0;
      for (const n of vaultNodes) {
        const safe = (n.title.replace(/[^a-zA-Z0-9._ -]/g, ' ').trim() || 'Untitled').slice(0, 80);
        const fileHandle = await folderHandle.getFileHandle(`${safe}.md`, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(`---\ntitle: ${JSON.stringify(n.title)}\ntype: ${JSON.stringify(n.type)}\nregion: ${JSON.stringify(n.region)}\n---\n\n${n.content}\n`);
        await writable.close();
        count++;
      }
      setStatusMsg(`Exported ${count} Markdown files directly to your selected device folder.`);
    } catch {
      // User dismissed picker
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] bg-[#111111] border border-[#303030] shadow-2xl flex flex-col overflow-hidden text-[#F5F5F5]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#242424] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <VscDatabase className="w-4 h-4 text-[#38BDF8]" />
            <div>
              <h2 className="text-sm font-semibold">Vaults &amp; Mother Storage Directory</h2>
              <p className="text-[11px] text-[#8A8A8A]">
                Choose where DOT MIND saves your vault files, switch vaults, sync Markdown to disk, or clear vaults safely.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8A8A8A] hover:text-[#F5F5F5]"
            aria-label="Close vault manager"
          >
            <VscClose className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Mother Storage Directory */}
          <section className="border border-[#262626] bg-[#0B0B0B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#F5F5F5]">
                <VscFolderOpened className="w-4 h-4 text-[#F5C451]" />
                <span>Mother Storage Folder</span>
              </div>
              <span className="font-mono text-[10px] text-[#8A8A8A]">
                {storageConfig?.desktopMode ? `Desktop · ${storageConfig.platform}` : 'Local Server Root'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                value={manualDirInput}
                onChange={(e) => setManualDirInput(e.target.value)}
                className="flex-1 bg-[#141414] border border-[#2C2C2C] px-2.5 py-1.5 font-mono text-[11px] text-[#E5E5E5] select-text focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                onClick={() => setShowBrowser((v) => !v)}
                className="px-2.5 py-1.5 border border-[#323232] bg-[#181818] hover:bg-[#222222] text-[#E5E5E5]"
              >
                {showBrowser ? 'Hide Browser' : 'Browse'}
              </button>
              <button
                type="button"
                onClick={() => handleApplyMotherDir(manualDirInput)}
                className="px-3 py-1.5 bg-[#F5F5F5] text-[#050505] font-semibold"
              >
                Set Folder
              </button>
            </div>

            {showBrowser && (
              <div className="border border-[#2A2A2A] bg-[#070707] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#9E9E9E]">
                  <span className="truncate">{browsePath}</span>
                  {parentPath && (
                    <button
                      type="button"
                      onClick={() => loadDirectory(parentPath)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#2E2E2E] text-[#D4D4D4] hover:text-[#FFFFFF] shrink-0"
                    >
                      <VscArrowUp className="w-3 h-3" /> Up
                    </button>
                  )}
                </div>

                <div className="max-h-36 overflow-y-auto divide-y divide-[#1A1A1A] border border-[#1E1E1E]">
                  {entries.length === 0 ? (
                    <div className="px-3 py-2 text-[11px] text-[#666666]">No subfolders here yet.</div>
                  ) : (
                    entries.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => loadDirectory(entry.path)}
                        className="w-full px-3 py-1.5 text-left hover:bg-[#161616] flex items-center justify-between text-[11px]"
                      >
                        <span className="flex items-center gap-2 text-[#E5E5E5] truncate">
                          <VscFolder className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                          <span className="truncate">{entry.name}</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#666666]">{entry.itemCount} items</span>
                      </button>
                    ))
                  )}
                </div>

                <form onSubmit={handleCreateSubfolder} className="flex items-center gap-1.5">
                  <input
                    value={newSubfolder}
                    onChange={(e) => setNewSubfolder(e.target.value)}
                    placeholder="Create subfolder inside current path..."
                    className="flex-1 bg-[#121212] border border-[#2C2C2C] px-2.5 py-1 text-[11px] text-[#F5F5F5]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 border border-[#323232] bg-[#1A1A1A] hover:bg-[#242424] text-[#F5F5F5] inline-flex items-center gap-1 text-[11px]"
                  >
                    <VscNewFolder className="w-3.5 h-3.5" /> New Folder
                  </button>
                </form>
              </div>
            )}
          </section>

          {statusMsg && (
            <div className="border border-[#10B981]/40 bg-[#0E1915] px-3 py-2 text-[11px] text-[#6EE7B7] flex items-center gap-2">
              <VscCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="border border-[#F43F5E]/40 bg-[#1B0E11] px-3 py-2 text-[11px] text-[#FDA4AF]">
              {errorMsg}
            </div>
          )}

          {/* Create New Vault */}
          <section className="border border-[#262626] bg-[#0B0B0B] p-4 space-y-2.5">
            <div className="font-semibold text-[#F5F5F5]">Create New Vault Inside Mother Folder</div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newVaultName.trim() || creating) return;
                setCreating(true);
                setErrorMsg(null);
                try {
                  await onCreateVault(newVaultName.trim(), newVaultDesc.trim());
                  setStatusMsg(`Created vault "${newVaultName.trim()}" with built-in documentation.`);
                  setNewVaultName('');
                  setNewVaultDesc('');
                } finally {
                  setCreating(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2"
            >
              <input
                value={newVaultName}
                onChange={(e) => setNewVaultName(e.target.value)}
                placeholder="Vault name (e.g. Research 2026)"
                className="bg-[#141414] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              <input
                value={newVaultDesc}
                onChange={(e) => setNewVaultDesc(e.target.value)}
                placeholder="Short description (optional)"
                className="bg-[#141414] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              <button
                type="submit"
                disabled={!newVaultName.trim() || creating}
                className="px-3.5 py-1.5 bg-[#38BDF8] text-[#050505] font-semibold disabled:opacity-40"
              >
                {creating ? 'Creating...' : 'Create Vault'}
              </button>
            </form>
          </section>

          {/* Existing Vaults */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#F5F5F5]">Available Vaults ({vaults.length})</span>
              <button
                type="button"
                onClick={onExportVaultJson}
                className="text-[11px] text-[#BDBDBD] hover:text-[#F5F5F5] inline-flex items-center gap-1"
              >
                <VscCloudDownload className="w-3.5 h-3.5" /> Export Full JSON
              </button>
            </div>

            <div className="space-y-2">
              {vaults.map((vault) => {
                const isActive = vault.id === activeVaultId;
                const count = nodes.filter((n) => n.vaultId === vault.id).length;
                const folderMeta = storageConfig?.vaultFolders.find((vf) => vf.vaultId === vault.id);

                return (
                  <div
                    key={vault.id}
                    className={`border p-3.5 space-y-2 ${
                      isActive ? 'border-[#38BDF8] bg-[#0F1418]' : 'border-[#262626] bg-[#0B0B0B]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#FFFFFF] truncate">{vault.name}</span>
                          {isActive && (
                            <span className="font-mono text-[10px] text-[#38BDF8]">· Active</span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[#8A8A8A] mt-0.5 truncate">
                          {count} notes · {folderMeta?.fileCount ?? 0} synced files
                          {folderMeta?.folderPath ? ` · ${folderMeta.folderPath}` : ''}
                        </div>
                      </div>

                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectVault(vault.id);
                            onClose();
                          }}
                          className="px-2.5 py-1 bg-[#F5F5F5] text-[#050505] font-semibold text-[11px] shrink-0"
                        >
                          Open
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#202020] text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleBrowserExportFolder(vault)}
                        className="px-2 py-1 border border-[#2E2E2E] bg-[#161616] hover:bg-[#222222] text-[#D4D4D4] inline-flex items-center gap-1"
                      >
                        <VscFolderOpened className="w-3.5 h-3.5" /> Save Copy to Device Folder
                      </button>

                      <button
                        type="button"
                        onClick={() => previewMigration(vault.id)}
                        className="px-2 py-1 border border-[#38BDF8]/40 text-[#38BDF8] hover:bg-[#38BDF8]/10 inline-flex items-center gap-1"
                      >
                        Preview Markdown Migration
                      </button>

                      <button
                        type="button"
                        onClick={() => onRequestClearVault(vault)}
                        className="px-2 py-1 border border-[#F59E0B]/40 text-[#F59E0B] hover:bg-[#F59E0B]/10 inline-flex items-center gap-1 ml-auto"
                      >
                        <VscClearAll className="w-3.5 h-3.5" /> Clear Vault
                      </button>

                      {vaults.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRequestDeleteVault(vault)}
                          className="px-2 py-1 border border-[#F43F5E]/40 text-[#F43F5E] hover:bg-[#F43F5E]/10 inline-flex items-center gap-1"
                        >
                          <VscTrash className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                    </div>
                    {migrationPreview && migrationPreview.destination && (
                      <div className="mt-2 border border-[#2A2A2A] bg-[#0D0D0D] p-3 text-[11px] space-y-2">
                        <div className="text-[#F5F5F5] font-semibold">Migration Preview</div>
                        <div className="grid grid-cols-2 gap-2 text-[#9E9E9E]">
                          <span>Nodes: {migrationPreview.nodeCount}</span>
                          <span>Folders: {migrationPreview.folderCount}</span>
                          <span>Relationships: {migrationPreview.relationshipCount}</span>
                          <span>Attachments: {migrationPreview.attachmentCount}</span>
                          <span>Conflicts: {migrationPreview.conflicts?.length ?? 0}</span>
                          <span>Unsupported: {migrationPreview.unsupported?.length ?? 0}</span>
                        </div>
                        {migrationPreview.conflicts?.length > 0 && (
                          <p className="text-[#F59E0B]">Migration is blocked until conflicting files are resolved.</p>
                        )}
                        <button
                          type="button"
                          disabled={(migrationPreview.conflicts?.length ?? 0) > 0}
                          onClick={() => executeMigration(vault.id)}
                          className="px-3 py-1.5 bg-[#F5F5F5] text-[#050505] font-semibold disabled:opacity-40"
                        >
                          Create Backup & Migrate
                        </button>
                      </div>
                    )}
                    {migrationResult && (
                      <div className="mt-2 border border-[#10B981]/40 bg-[#0D0D0D] p-3 text-[11px] text-[#BDBDBD] space-y-1">
                        <div className="text-[#10B981] font-semibold">Migration verified</div>
                        <div>{migrationResult.writtenFiles} Markdown files written.</div>
                        <div>{migrationResult.copiedAttachments} attachments copied.</div>
                        <div>Backup: {migrationResult.backup?.backupDirectory}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
