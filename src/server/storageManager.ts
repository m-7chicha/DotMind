import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DotMindDatabase } from './db.ts';
import type { StorageConfig, StorageDirectoryEntry } from '../shared/types.ts';

interface PersistedStorageConfig {
  motherDir: string;
  setupCompleted: boolean;
  updatedAt: string;
}

export function isDesktopMode(): boolean {
  return process.env.DOTMIND_DESKTOP === '1';
}

export function getAllowedBaseRoot(): string {
  if (process.env.DOTMIND_DATA_DIR && process.env.DOTMIND_DATA_DIR.trim()) {
    return path.resolve(process.env.DOTMIND_DATA_DIR.trim());
  }
  if (isDesktopMode()) {
    return path.resolve(os.homedir());
  }
  return path.resolve(process.cwd(), 'data');
}

function canonicalizeExistingPrefix(target: string): string {
  let current = path.resolve(target);
  const suffix: string[] = [];
  while (!fs.existsSync(current)) {
    let isSymbolicLink = false;
    try {
      isSymbolicLink = fs.lstatSync(current).isSymbolicLink();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (isSymbolicLink) return fs.realpathSync(current);
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(target);
    suffix.unshift(path.basename(current));
    current = parent;
  }
  return path.resolve(fs.realpathSync(current), ...suffix);
}

function getConfigFilePath(): string {
  const configRoot = process.env.DOTMIND_CONFIG_DIR
    ? path.resolve(process.env.DOTMIND_CONFIG_DIR)
    : path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(configRoot)) {
    fs.mkdirSync(configRoot, { recursive: true });
  }
  return path.join(configRoot, 'storage-config.json');
}

function getDefaultMotherDir(): string {
  if (process.env.DOTMIND_DATA_DIR && process.env.DOTMIND_DATA_DIR.trim()) {
    return path.resolve(process.env.DOTMIND_DATA_DIR.trim(), 'vaults');
  }
  if (isDesktopMode()) {
    return path.resolve(os.homedir(), 'DotMindVaults');
  }
  return path.resolve(process.cwd(), 'data', 'vaults');
}

/**
 * Validates and resolves a directory path against path traversal.
 * In web preview mode, confines strictly inside the app's data root.
 * In desktop mode (Windows/Linux install), permits any normalized local path without null bytes.
 */
export function resolveSafeDirectory(inputPath: string): string {
  if (typeof inputPath !== 'string' || !inputPath.trim()) {
    throw new Error('Directory path cannot be empty.');
  }
  const raw = inputPath.trim();
  if (raw.includes('\0')) {
    throw new Error('Invalid directory path.');
  }

  const baseRoot = getAllowedBaseRoot();
  const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(baseRoot, raw);

  if (!isDesktopMode()) {
    const canonicalBase = canonicalizeExistingPrefix(baseRoot);
    const canonicalResolved = canonicalizeExistingPrefix(resolved);
    if (
      canonicalResolved !== canonicalBase &&
      !canonicalResolved.startsWith(canonicalBase + path.sep)
    ) {
      throw new Error(
        `In web mode, storage paths must stay inside ${baseRoot}. Install the desktop app (Windows/Linux) to pick any filesystem folder.`,
      );
    }
    return canonicalResolved;
  }
  return resolved;
}

export function slugifyVaultName(name: string, vaultId: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = vaultId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  return cleaned ? `${cleaned}-${suffix}` : `vault-${suffix}`;
}

export function readPersistedStorageConfig(): PersistedStorageConfig {
  const cfgPath = getConfigFilePath();
  const fallback: PersistedStorageConfig = {
    motherDir: getDefaultMotherDir(),
    setupCompleted: false,
    updatedAt: new Date().toISOString(),
  };

  if (!fs.existsSync(cfgPath)) {
    if (!fs.existsSync(fallback.motherDir)) {
      fs.mkdirSync(fallback.motherDir, { recursive: true });
    }
    return fallback;
  }

  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<PersistedStorageConfig>;
    const safeMother = raw.motherDir ? resolveSafeDirectory(raw.motherDir) : fallback.motherDir;
    if (!fs.existsSync(safeMother)) {
      fs.mkdirSync(safeMother, { recursive: true });
    }
    return {
      motherDir: safeMother,
      setupCompleted: Boolean(raw.setupCompleted),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    };
  } catch {
    if (!fs.existsSync(fallback.motherDir)) {
      fs.mkdirSync(fallback.motherDir, { recursive: true });
    }
    return fallback;
  }
}

export function updatePersistedStorageConfig(patch: {
  motherDir?: string;
  setupCompleted?: boolean;
}): PersistedStorageConfig {
  const current = readPersistedStorageConfig();
  const nextMother =
    patch.motherDir !== undefined ? resolveSafeDirectory(patch.motherDir) : current.motherDir;

  if (!fs.existsSync(nextMother)) {
    fs.mkdirSync(nextMother, { recursive: true });
  }

  const next: PersistedStorageConfig = {
    motherDir: nextMother,
    setupCompleted:
      patch.setupCompleted !== undefined ? Boolean(patch.setupCompleted) : current.setupCompleted,
    updatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(getConfigFilePath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function createSafeSubdirectory(parentDir: string, folderName: string): string {
  const cleanName = folderName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('Provide a valid folder name.');
  }
  const safeParent = resolveSafeDirectory(parentDir);
  const target = path.resolve(safeParent, cleanName);
  if (!target.startsWith(safeParent + path.sep)) {
    throw new Error('Folder name escapes parent directory.');
  }
  const safeTarget = resolveSafeDirectory(target);
  if (!safeTarget.startsWith(safeParent + path.sep)) {
    throw new Error('Folder path escapes its selected parent directory.');
  }
  if (!fs.existsSync(safeTarget)) {
    fs.mkdirSync(safeTarget, { recursive: true });
  }
  return safeTarget;
}

export function listSafeSubdirectories(dirPath?: string): {
  currentPath: string;
  parentPath: string | null;
  entries: StorageDirectoryEntry[];
} {
  const baseRoot = getAllowedBaseRoot();
  const target = dirPath ? resolveSafeDirectory(dirPath) : readPersistedStorageConfig().motherDir;
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }

  const dirents = fs.readdirSync(target, { withFileTypes: true });
  const entries: StorageDirectoryEntry[] = [];
  for (const d of dirents) {
    if (!d.isDirectory()) continue;
    if (d.name.startsWith('.')) continue;
    const full = path.join(target, d.name);
    let itemCount = 0;
    try {
      itemCount = fs.readdirSync(full).length;
    } catch {
      itemCount = 0;
    }
    entries.push({
      name: d.name,
      path: full,
      itemCount,
    });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const parent = path.dirname(target);
  const canGoUp =
    parent !== target &&
    (isDesktopMode() || parent === baseRoot || parent.startsWith(baseRoot + path.sep));

  return {
    currentPath: target,
    parentPath: canGoUp ? parent : null,
    entries,
  };
}

function countFilesRecursive(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) total += countFilesRecursive(full);
    else total += 1;
  }
  return total;
}

export function getVaultDiskPath(vaultName: string, vaultId: string): string {
  const { motherDir } = readPersistedStorageConfig();
  const slug = slugifyVaultName(vaultName, vaultId);
  const safeMotherDir = resolveSafeDirectory(motherDir);
  const vaultDir = path.resolve(safeMotherDir, slug);
  if (fs.existsSync(vaultDir) && fs.lstatSync(vaultDir).isSymbolicLink()) {
    throw new Error('Vault directory cannot be a symbolic link.');
  }
  const safeVaultDir = resolveSafeDirectory(vaultDir);
  if (!safeVaultDir.startsWith(safeMotherDir + path.sep)) {
    throw new Error('Resolved vault directory escapes mother storage directory.');
  }
  return safeVaultDir;
}

export function ensureVaultDirectory(vaultName: string, vaultId: string): string {
  const dir = getVaultDiskPath(vaultName, vaultId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getStorageConfigSnapshot(store: DotMindDatabase): StorageConfig {
  const cfg = readPersistedStorageConfig();
  const baseRoot = getAllowedBaseRoot();
  const vaults = store.listVaults();
  const vaultFolders = vaults.map((v) => {
    const folderPath = getVaultDiskPath(v.name, v.id);
    return {
      vaultId: v.id,
      name: v.name,
      folderPath,
      fileCount: countFilesRecursive(folderPath),
    };
  });

  const displayPath = isDesktopMode()
    ? cfg.motherDir
    : `./${path.relative(process.cwd(), cfg.motherDir).replace(/\\/g, '/') || 'data/vaults'}`;

  return {
    motherDir: cfg.motherDir,
    displayPath,
    baseRoot,
    setupCompleted: cfg.setupCompleted,
    desktopMode: isDesktopMode(),
    platform: process.platform,
    vaultFolders,
  };
}
