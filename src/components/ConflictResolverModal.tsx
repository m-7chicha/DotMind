import { useEffect, useState } from 'react';

interface ConflictRecord {
  id: string;
  relativePath: string;
  dotmindBufferSha256: string;
  fileSha256: string;
  detectedAt: string;
  dotmindPreview: string;
  externalPreview: string;
  externalMissing: boolean;
}

function readablePreview(markdown: string): string {
  return markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/g, '$2$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~`|>#]/g, '')
    .trim()
    .slice(0, 360);
}

export function ConflictResolverModal({
  onClose,
  onResolved,
}: {
  onClose: () => void;
  onResolved: (result: {
    resolution: 'keep-dotmind' | 'keep-external' | 'keep-both';
    nodeId?: string;
  }) => void | Promise<void>;
}) {
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [error, setError] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const load = async () => {
    const res = await fetch('/api/conflicts');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Unable to load conflicts.');
    setConflicts(data.conflicts ?? []);
  };

  useEffect(() => {
    void load().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load conflicts.');
    });
  }, []);

  const resolve = async (id: string, resolution: 'keep-dotmind' | 'keep-external' | 'keep-both') => {
    setError('');
    setResolvingId(id);
    try {
      const res = await fetch(`/api/conflicts/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Unable to resolve conflict.');
      await load();
      await onResolved({ resolution, nodeId: data.nodeId });
    } catch (resolveError) {
      setError(resolveError instanceof Error ? resolveError.message : 'Unable to resolve conflict.');
    } finally {
      setResolvingId(null);
    }
  };

  if (conflicts.length === 0) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-6">
      <div className="w-full max-w-xl border border-[#3A3A3A] bg-[#101010] shadow-2xl">
        <div className="px-4 py-3 border-b border-[#2A2A2A] flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-[#F5F5F5]">Resolve Markdown Conflict</div>
            <div className="text-[11px] text-[#8A8A8A]">No file was overwritten automatically.</div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A0A0] hover:text-white">
            Close
          </button>
        </div>
        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">
          {conflicts.map((conflict) => (
            <div key={conflict.id} className="border border-[#303030] p-3 space-y-3">
              <div className="text-xs text-[#F5F5F5] font-medium">{conflict.relativePath}</div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="mb-1 text-[10px] uppercase text-[#8A8A8A]">DotMind edit</div>
                  <div className="min-h-12 max-h-24 overflow-auto text-[#D4D4D4] whitespace-pre-wrap">{readablePreview(conflict.dotmindPreview)}</div>
                </div>
                <div>
                  <div className="mb-1 text-[10px] uppercase text-[#8A8A8A]">External edit</div>
                  <div className="min-h-12 max-h-24 overflow-auto text-[#D4D4D4] whitespace-pre-wrap">
                    {conflict.externalMissing ? 'The external file was deleted.' : readablePreview(conflict.externalPreview)}
                  </div>
                </div>
              </div>
              <div className="text-[10px] text-[#8A8A8A]">Both complete versions are saved in DotMind recovery data.</div>
              <div className="grid grid-cols-3 gap-2">
                <button type="button" disabled={resolvingId !== null} onClick={() => resolve(conflict.id, 'keep-dotmind')} className="py-2 border border-[#3A3A3A] text-xs text-[#F5F5F5] hover:bg-[#242424] disabled:opacity-50">
                  Keep DotMind
                </button>
                <button type="button" disabled={resolvingId !== null} onClick={() => resolve(conflict.id, 'keep-external')} className="py-2 border border-[#3A3A3A] text-xs text-[#F5F5F5] hover:bg-[#242424] disabled:opacity-50">
                  Keep External
                </button>
                <button type="button" disabled={resolvingId !== null} onClick={() => resolve(conflict.id, 'keep-both')} className="py-2 border border-[#3A3A3A] text-xs text-[#F5F5F5] hover:bg-[#242424] disabled:opacity-50">
                  Keep Both
                </button>
              </div>
            </div>
          ))}
          {error && <p className="text-xs text-[#F43F5E]">{error}</p>}
        </div>
      </div>
    </div>
  );
}
