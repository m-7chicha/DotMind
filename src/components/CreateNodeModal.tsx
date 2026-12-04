import { useState } from 'react';
import { X } from 'lucide-react';
import {
  BRAIN_REGIONS,
  CORE_NODE_TYPES,
  type BrainRegionId,
  type MemoryDimension,
  type ProjectUniverse,
} from '../shared/types.ts';

interface CreateNodeModalProps {
  projects: ProjectUniverse[];
  defaultProjectId: string | 'all';
  onCreate: (input: {
    type: string;
    title: string;
    content: string;
    memoryDimension: MemoryDimension;
    region: BrainRegionId;
    tags: string[];
    projectIds: string[];
  }) => Promise<void>;
  onClose: () => void;
}

export function CreateNodeModal({
  projects,
  defaultProjectId,
  onCreate,
  onClose,
}: CreateNodeModalProps) {
  const [type, setType] = useState<string>('Concept');
  const [customType, setCustomType] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [memoryDimension, setMemoryDimension] = useState<MemoryDimension>('semantic');
  const [region, setRegion] = useState<BrainRegionId>('parietal');
  const [tags, setTags] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    defaultProjectId !== 'all' ? defaultProjectId : '',
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        type: customType.trim() || type,
        title: title.trim(),
        content,
        memoryDimension,
        region,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        projectIds: selectedProjectId ? [selectedProjectId] : [],
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-[#151515] border border-[#2E2E2E] flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Create Neural Knowledge Node</h2>
          <button type="button" onClick={onClose} className="p-1 text-[#8A8A8A] hover:text-[#F5F5F5]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div>
            <label className="block text-[11px] text-[#8A8A8A] mb-1">Title</label>
            <input
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Hybrid Local Vector Recall Experiment"
              className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-2 text-xs text-[#F5F5F5] focus:outline-none focus:border-[#F5F5F5]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Node Type (17 Core)</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              >
                {CORE_NODE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">
                Custom Extensible Type (Optional)
              </label>
              <input
                value={customType}
                onChange={(e) => setCustomType(e.target.value)}
                placeholder="e.g., ArchitectureSpec"
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Anatomical Brain Region</label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value as BrainRegionId)}
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              >
                {BRAIN_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Memory Dimension</label>
              <select
                value={memoryDimension}
                onChange={(e) => setMemoryDimension(e.target.value as MemoryDimension)}
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              >
                <option value="semantic">Semantic (Facts & Concepts)</option>
                <option value="episodic">Episodic (Events & Talks)</option>
                <option value="procedural">Procedural (Workflows & Tasks)</option>
                <option value="associative">Associative (Insights & People)</option>
                <option value="working">Working (Active Decisions)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#8A8A8A] mb-1">Content / Notes</label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write facts, rationale, evidence, or structured notes..."
              className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-2 text-xs text-[#F5F5F5]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Project Universe</label>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              >
                <option value="">Global Vault Only</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Tags (comma separated)</label>
              <input
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="research, sqlite, benchmark"
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-2.5 py-2 text-xs text-[#F5F5F5]"
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#262626] bg-[#101010] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 border border-[#333333] text-xs text-[#BDBDBD]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="px-4 py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold disabled:opacity-40"
          >
            {saving ? 'Committing...' : 'Add Node to Brain'}
          </button>
        </div>
      </form>
    </div>
  );
}
