import { useEffect, useState } from 'react';
import { VscClose, VscLock, VscTrash, VscWarning } from 'react-icons/vsc';

export interface DeleteConfirmRequest {
  kind: 'file' | 'folder' | 'vault-clear' | 'vault-delete';
  targetId: string;
  targetName: string;
  description?: string;
  isProtectedSystemDoc?: boolean;
  onConfirm: () => Promise<void>;
}

interface DeleteConfirmModalProps {
  request: DeleteConfirmRequest | null;
  onClose: () => void;
}

export function DeleteConfirmModal({ request, onClose }: DeleteConfirmModalProps) {
  const [typedName, setTypedName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTypedName('');
    setSubmitting(false);
    setError(null);
  }, [request?.targetId, request?.kind]);

  if (!request) return null;

  const expected = request.targetName.trim();
  const isMatch = typedName.trim() === expected && expected.length > 0;

  const headingMap: Record<DeleteConfirmRequest['kind'], string> = {
    file: 'Delete File Permanently',
    folder: 'Delete Folder',
    'vault-clear': 'Clear Vault Contents',
    'vault-delete': 'Delete Vault Permanently',
  };

  const buttonMap: Record<DeleteConfirmRequest['kind'], string> = {
    file: 'Delete File',
    folder: 'Delete Folder',
    'vault-clear': 'Clear Vault',
    'vault-delete': 'Delete Vault',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (request.isProtectedSystemDoc || !isMatch || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await request.onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#121212] border border-[#343434] shadow-2xl text-[#F5F5F5]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[#262626] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {request.isProtectedSystemDoc ? (
              <VscLock className="w-4 h-4 text-[#F5C451]" />
            ) : (
              <VscWarning className="w-4 h-4 text-[#F43F5E]" />
            )}
            <span>
              {request.isProtectedSystemDoc ? 'Protected Built-in Documentation' : headingMap[request.kind]}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8A8A8A] hover:text-[#F5F5F5]"
            aria-label="Close confirmation dialog"
          >
            <VscClose className="w-4 h-4" />
          </button>
        </div>

        {request.isProtectedSystemDoc ? (
          <div className="p-4 space-y-4 text-xs">
            <div className="border border-[#F5C451]/40 bg-[#1B170A] p-3 text-[#F5DE9B] leading-relaxed">
              <strong className="text-[#F5C451]">{request.targetName}</strong> is the fixed official
              application documentation built into DOT MIND for all users. It is not a demo seed and
              cannot be permanently deleted.
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 bg-[#F5F5F5] text-[#050505] font-semibold text-xs"
              >
                Understood
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
            <p className="text-[#BDBDBD] leading-relaxed">
              {request.description ??
                'This action permanently deletes the item from your local SQLite vault and cannot be undone.'}
            </p>

            <div className="border border-[#2B2B2B] bg-[#0A0A0A] px-3 py-2 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#737373]">
                Exact name to confirm
              </div>
              <div className="font-mono text-xs text-[#FFFFFF] select-text break-all">
                {expected}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#9E9E9E] mb-1">
                Type <span className="font-mono text-[#F5F5F5]">{expected}</span> to confirm:
              </label>
              <input
                autoFocus
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={expected}
                className="w-full bg-[#080808] border border-[#343434] focus:border-[#F43F5E] px-2.5 py-2 text-xs font-mono text-[#F5F5F5] placeholder-[#525252] focus:outline-none select-text"
              />
            </div>

            {error && <p className="text-[11px] text-[#F43F5E]">{error}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 border border-[#323232] bg-[#181818] hover:bg-[#222222] text-[#D4D4D4] text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isMatch || submitting}
                className="px-3 py-1.5 bg-[#F43F5E] text-[#FFFFFF] font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[#E11D48]"
              >
                <VscTrash className="w-3.5 h-3.5" />
                {submitting ? 'Working...' : buttonMap[request.kind]}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
