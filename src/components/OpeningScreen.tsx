import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  VscArrowRight,
  VscArrowUp,
  VscCheck,
  VscFolder,
  VscFolderOpened,
  VscNewFolder,
  VscSettingsGear,
} from 'react-icons/vsc';
import type { StorageConfig, StorageDirectoryEntry, VaultRecord } from '../shared/types.ts';
import { DotMindLogo } from './DotMindLogo.tsx';

interface OpeningScreenProps {
  loading: boolean;
  nodeCount: number;
  relationshipCount: number;
  vaults: VaultRecord[];
  activeVaultId: string;
  storageConfig: StorageConfig | null;
  onSelectVault: (vaultId: string) => void;
  onCompleteSetup: (motherDir: string) => Promise<{ ok: boolean; error?: string }>;
  onEnter: () => void;
}

const BOOT_MESSAGES = [
  'Connecting to local DOT MIND kernel...',
  'Verifying SQLite WAL & FTS5 index...',
  'Mapping anatomical neural topology...',
  'Loading vaults & built-in documentation...',
];

export function OpeningScreen({
  loading,
  nodeCount,
  relationshipCount,
  vaults,
  activeVaultId,
  storageConfig,
  onSelectVault,
  onCompleteSetup,
  onEnter,
}: OpeningScreenProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [phaseReady, setPhaseReady] = useState(false);
  const [showStoragePicker, setShowStoragePicker] = useState(false);
  const [dirInput, setDirInput] = useState(storageConfig?.motherDir ?? '');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<StorageDirectoryEntry[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev < BOOT_MESSAGES.length - 1) return prev + 1;
        return prev;
      });
    }, 480);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!loading && stepIdx >= 2) {
      const doneTimer = window.setTimeout(() => setPhaseReady(true), 360);
      return () => window.clearTimeout(doneTimer);
    }
  }, [loading, stepIdx]);

  useEffect(() => {
    if (storageConfig?.motherDir && !dirInput) {
      setDirInput(storageConfig.motherDir);
    }
  }, [storageConfig?.motherDir, dirInput]);

  const needsFirstRunSetup = storageConfig !== null && !storageConfig.setupCompleted;

  const browseDir = async (dir?: string) => {
    setError(null);
    const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
    const res = await fetch(`/api/storage/browse${qs}`);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Unable to browse folder.');
      return;
    }
    setDirInput(data.currentPath);
    setParentPath(data.parentPath ?? null);
    setEntries(data.entries ?? []);
  };

  useEffect(() => {
    if (showStoragePicker || (phaseReady && needsFirstRunSetup)) {
      browseDir(dirInput || storageConfig?.motherDir || undefined);
    }
  }, [showStoragePicker, phaseReady, needsFirstRunSetup]);

  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setError(null);
    const res = await fetch('/api/storage/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parentDir: dirInput, name: newFolderName.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not create folder.');
      return;
    }
    setNewFolderName('');
    setDirInput(data.createdPath);
    await browseDir(data.createdPath);
  };

  const handleConfirmAndEnter = async () => {
    setSaving(true);
    setError(null);
    try {
      const target = dirInput.trim() || storageConfig?.motherDir || '';
      if (target) {
        const res = await onCompleteSetup(target);
        if (!res.ok) {
          setError(res.error ?? 'Invalid mother storage folder.');
          setSaving(false);
          return;
        }
      }
      onEnter();
    } finally {
      setSaving(false);
    }
  };

  const progressPct = phaseReady ? 100 : Math.min(92, (stepIdx + 1) * 23);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 bg-gradient-to-b from-black/55 via-black/35 to-black/80 pointer-events-auto"
    >
      <div className="w-full max-w-lg text-center space-y-6">
        {/* Brand Title */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: 'easeOut' }}
          className="space-y-2"
        >
          <div className="flex justify-center pb-1">
            <DotMindLogo className="w-16 h-16 drop-shadow-[0_0_24px_rgba(56,189,248,0.28)]" showBackdrop />
          </div>
          <div className="font-mono text-[11px] uppercase tracking-[0.28em] text-[#93C5FD]">
            Local Neural Knowledge OS
          </div>
          <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-[#FFFFFF]">
            DOT MIND
          </h1>
          <p className="text-xs text-[#BDBDBD] font-mono">
            {loading
              ? 'Initializing local storage engine'
              : `${nodeCount} knowledge nodes · ${relationshipCount} synaptic pathways`}
          </p>
        </motion.div>

        {/* Animated Connection Status Line */}
        <div className="space-y-2.5 max-w-sm mx-auto">
          <div className="h-5 overflow-hidden relative flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.div
                key={phaseReady ? 'ready' : stepIdx}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                className={`font-mono text-xs flex items-center gap-1.5 ${
                  phaseReady ? 'text-[#34D399]' : 'text-[#E5E5E5]'
                }`}
              >
                {phaseReady ? (
                  <>
                    <VscCheck className="w-3.5 h-3.5" />
                    <span>Connected · Local SQLite Vault Ready</span>
                  </>
                ) : (
                  <span>{BOOT_MESSAGES[stepIdx]}</span>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="w-full h-[2px] bg-[#262626] overflow-hidden">
            <motion.div
              className="h-full bg-[#38BDF8]"
              initial={{ width: '8%' }}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            />
          </div>
        </div>

        {/* Ready Actions or First-Run Mother Storage Directory Setup */}
        {phaseReady && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="space-y-4"
          >
            {needsFirstRunSetup || showStoragePicker ? (
              <div className="text-left border border-[#2E2E2E] bg-[#0B0B0B]/92 backdrop-blur-md p-4 space-y-3 shadow-2xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F5]">
                    <VscFolderOpened className="w-4 h-4 text-[#F5C451]" />
                    <span>
                      {needsFirstRunSetup
                        ? 'Installation Step — Choose Mother Storage Folder'
                        : 'Configure Mother Storage Folder'}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-[#8A8A8A]">
                    {storageConfig?.desktopMode ? storageConfig.platform : 'local'}
                  </span>
                </div>

                <p className="text-[11px] text-[#9E9E9E] leading-relaxed">
                  All your DOT MIND vaults and synced Markdown files are organized inside this parent
                  folder. You can change it anytime from the Vault Manager.
                </p>

                <div className="flex items-center gap-1.5">
                  <input
                    value={dirInput}
                    onChange={(e) => setDirInput(e.target.value)}
                    className="flex-1 bg-[#141414] border border-[#303030] px-2.5 py-1.5 font-mono text-[11px] text-[#F5F5F5] select-text focus:outline-none focus:border-[#38BDF8]"
                  />
                  {parentPath && (
                    <button
                      type="button"
                      onClick={() => browseDir(parentPath)}
                      className="px-2 py-1.5 border border-[#303030] bg-[#171717] hover:bg-[#222222] text-[11px] text-[#D4D4D4] inline-flex items-center gap-1"
                    >
                      <VscArrowUp className="w-3.5 h-3.5" /> Up
                    </button>
                  )}
                </div>

                <div className="max-h-28 overflow-y-auto border border-[#222222] bg-[#070707] divide-y divide-[#181818]">
                  {entries.length === 0 ? (
                    <div className="px-3 py-2 text-[11px] text-[#666666]">
                      No subfolders here — you can select this folder or create one below.
                    </div>
                  ) : (
                    entries.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => browseDir(entry.path)}
                        className="w-full px-3 py-1.5 text-left hover:bg-[#161616] flex items-center justify-between text-[11px]"
                      >
                        <span className="flex items-center gap-2 text-[#E5E5E5] truncate">
                          <VscFolder className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                          <span className="truncate">{entry.name}</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#666666]">
                          {entry.itemCount}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                <form onSubmit={handleCreateSubfolder} className="flex items-center gap-1.5">
                  <input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="New folder name..."
                    className="flex-1 bg-[#121212] border border-[#2C2C2C] px-2.5 py-1 text-[11px] text-[#F5F5F5]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 border border-[#323232] bg-[#1A1A1A] hover:bg-[#242424] text-[11px] text-[#F5F5F5] inline-flex items-center gap-1"
                  >
                    <VscNewFolder className="w-3.5 h-3.5" /> Create
                  </button>
                </form>

                {vaults.length > 0 && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#202020] text-[11px]">
                    <span className="text-[#8A8A8A]">Active Vault</span>
                    <select
                      value={activeVaultId}
                      onChange={(e) => onSelectVault(e.target.value)}
                      className="bg-[#141414] border border-[#2E2E2E] px-2 py-1 text-[11px] text-[#F5F5F5]"
                    >
                      {vaults.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {error && <p className="text-[11px] text-[#F43F5E]">{error}</p>}

                <div className="flex items-center justify-end gap-2 pt-1">
                  {!needsFirstRunSetup && (
                    <button
                      type="button"
                      onClick={() => setShowStoragePicker(false)}
                      className="px-3 py-1.5 border border-[#303030] text-xs text-[#BDBDBD]"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmAndEnter}
                    className="px-4 py-1.5 bg-[#F5F5F5] hover:bg-[#FFFFFF] text-[#050505] font-semibold text-xs inline-flex items-center gap-1.5"
                  >
                    <span>{saving ? 'Saving...' : 'Confirm Folder & Enter Workspace'}</span>
                    <VscArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={onEnter}
                  className="px-6 py-2.5 bg-[#F5F5F5] hover:bg-[#FFFFFF] text-[#050505] font-semibold text-xs tracking-wide inline-flex items-center gap-2 transition-colors"
                >
                  <span>Enter Workspace</span>
                  <VscArrowRight className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-3 text-[11px] font-mono text-[#9E9E9E]">
                  <span className="truncate max-w-[260px]">
                    {storageConfig?.displayPath ?? './data/vaults'}
                  </span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setShowStoragePicker(true)}
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    <VscSettingsGear className="w-3 h-3" /> Change Folder
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}
