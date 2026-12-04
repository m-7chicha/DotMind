import { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SplitSquareHorizontal,
  X,
} from 'lucide-react';
import type { BrowserBookmark, KnowledgeNode } from '../shared/types.ts';

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  sanitizedHtml: string;
  plainText: string;
  renderMode: 'live' | 'reader';
  isSpaShell?: boolean;
  frameable?: boolean;
  frameBlockReason?: string | null;
  loading: boolean;
  error?: string;
}

interface InternalBrowserProps {
  bookmarks: BrowserBookmark[];
  activeNode: KnowledgeNode | null;
  onCaptureSelectionAsNode: (input: {
    title: string;
    content: string;
    sourceUrl: string;
    linkToNodeId?: string;
  }) => Promise<void>;
  onAddBookmark: (title: string, url: string, linkedNodeId: string | null) => Promise<void>;
  onClose: () => void;
}

const LOCAL_DOCS: Record<string, { title: string; html: string; text: string }> = {
  'dotmind://architecture': {
    title: 'DOT MIND Architecture Brief',
    html: `<div style="font-family:system-ui,sans-serif;background:#0a0a0a;color:#e5e5e5;padding:28px;line-height:1.6;">
      <h1 style="margin-top:0;color:#f5f5f5;">DOT MIND — Internal Browser & Local Vault Boundary</h1>
      <p>The Internal Browser supports both <strong>Safe Reader</strong> (script-stripped snapshot) and <strong>Live Web</strong> (sandboxed remote frame for interactive web apps). External pages never receive direct filesystem or SQLite access.</p>
      <h2>Capture Workflow</h2>
      <p>Highlight or paste any excerpt in the right capture rail to mint a traceable <strong>Reference</strong> node with provenance URL and optional relationship to your active node.</p>
    </div>`,
    text: 'The Internal Browser supports both Safe Reader and Live Web modes while isolating external pages from local filesystem and SQLite access.',
  },
  'dotmind://sqlite-fts5': {
    title: 'Offline SQLite FTS5 Reference',
    html: `<div style="font-family:system-ui,sans-serif;background:#0a0a0a;color:#e5e5e5;padding:28px;line-height:1.6;">
      <h1 style="margin-top:0;color:#f5f5f5;">SQLite FTS5 & WAL Mode Offline Spec</h1>
      <p>DOT MIND stores nodes, versions, and relationships in a single WAL-mode SQLite database paired with an FTS5 virtual table using BM25 ranking for sub-150ms offline retrieval.</p>
    </div>`,
    text: 'DOT MIND stores nodes, versions, and relationships in a single WAL-mode SQLite database paired with an FTS5 virtual table using BM25 ranking for sub-150ms offline retrieval.',
  },
};

export function InternalBrowser({
  bookmarks,
  activeNode,
  onCaptureSelectionAsNode,
  onAddBookmark,
  onClose,
}: InternalBrowserProps) {
  const [tabs, setTabs] = useState<BrowserTab[]>([
    {
      id: 'tab_1',
      title: LOCAL_DOCS['dotmind://architecture'].title,
      url: 'dotmind://architecture',
      sanitizedHtml: LOCAL_DOCS['dotmind://architecture'].html,
      plainText: LOCAL_DOCS['dotmind://architecture'].text,
      renderMode: 'reader',
      frameable: false,
      loading: false,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState('tab_1');
  const [urlInput, setUrlInput] = useState('dotmind://architecture');
  const [splitScreen, setSplitScreen] = useState(true);
  const [excerptText, setExcerptText] = useState('');
  const [captureTitle, setCaptureTitle] = useState('');
  const [linkToActive, setLinkToActive] = useState(true);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const isRemoteHttp = /^https?:\/\//i.test(activeTab.url);

  const setActiveTabRenderMode = (mode: 'live' | 'reader') => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, renderMode: mode } : t)),
    );
  };

  const navigateTo = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    setUrlInput(trimmed);

    if (LOCAL_DOCS[trimmed]) {
      const doc = LOCAL_DOCS[trimmed];
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                url: trimmed,
                title: doc.title,
                sanitizedHtml: doc.html,
                plainText: doc.text,
                renderMode: 'reader',
                isSpaShell: false,
                frameable: false,
                frameBlockReason: null,
                loading: false,
                error: undefined,
              }
            : t,
        ),
      );
      return;
    }

    const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    setUrlInput(normalizedUrl);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, url: normalizedUrl, loading: true, error: undefined }
          : t,
      ),
    );

    try {
      const res = await fetch('/api/browser/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalizedUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Blocked or unreachable URL');
      }
      const canLive = Boolean(data.frameable);
      const preferLive = canLive && Boolean(data.isSpaShell);

      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                url: data.url,
                title: data.title,
                sanitizedHtml: data.sanitizedHtml,
                plainText: data.plainText,
                isSpaShell: Boolean(data.isSpaShell),
                frameable: canLive,
                frameBlockReason: data.frameBlockReason ?? null,
                renderMode: preferLive ? 'live' : 'reader',
                loading: false,
                error: undefined,
              }
            : t,
        ),
      );
    } catch (err) {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                loading: false,
                error: err instanceof Error ? err.message : 'Fetch failed',
              }
            : t,
        ),
      );
    }
  };

  const addTab = () => {
    const id = 'tab_' + Date.now();
    const doc = LOCAL_DOCS['dotmind://sqlite-fts5'];
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: doc.title,
        url: 'dotmind://sqlite-fts5',
        sanitizedHtml: doc.html,
        plainText: doc.text,
        renderMode: 'reader',
        frameable: false,
        loading: false,
      },
    ]);
    setActiveTabId(id);
    setUrlInput('dotmind://sqlite-fts5');
  };

  const closeTab = (id: string) => {
    if (tabs.length === 1) return;
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[0].id);
      setUrlInput(remaining[0].url);
    }
  };

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = excerptText.trim() || activeTab.plainText.slice(0, 800);
    if (!text) return;
    await onCaptureSelectionAsNode({
      title: captureTitle.trim() || `Web Reference: ${activeTab.title}`,
      content: `${text}\n\nSource URL: ${activeTab.url}`,
      sourceUrl: activeTab.url,
      linkToNodeId: linkToActive && activeNode ? activeNode.id : undefined,
    });
    setExcerptText('');
    setCaptureTitle('');
  };

  return (
    <div className="w-full h-full bg-[#0A0A0A] flex flex-col border-x border-[#262626]">
      {/* Tab Strip */}
      <div className="flex items-center justify-between border-b border-[#262626] bg-[#111111] px-2 pt-1.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              onClick={() => {
                setActiveTabId(tab.id);
                setUrlInput(tab.url);
              }}
              className={`group flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer border-t border-x max-w-[210px] ${
                tab.id === activeTab.id
                  ? 'bg-[#0A0A0A] border-[#262626] text-[#F5F5F5]'
                  : 'bg-[#151515] border-transparent text-[#8A8A8A] hover:text-[#BDBDBD]'
              }`}
            >
              <Globe className="w-3 h-3 shrink-0" />
              <span className="truncate">{tab.title}</span>
              {tabs.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
          <button
            onClick={addTab}
            className="p-1.5 text-[#8A8A8A] hover:text-[#F5F5F5]"
            title="New Tab"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={onClose}
          className="px-2.5 py-1 text-xs text-[#BDBDBD] hover:text-[#F5F5F5] flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to 3D Brain
        </button>
      </div>

      {/* Address Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigateTo(urlInput);
        }}
        className="flex items-center gap-2 px-3 py-2 border-b border-[#262626] bg-[#151515]"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#10B981] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{activeTab.renderMode === 'live' && isRemoteHttp ? 'Isolated Frame' : 'Sandboxed'}</span>
        </div>
        <input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Enter https:// URL or dotmind://architecture"
          className="flex-1 bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-1.5 text-xs font-mono text-[#F5F5F5] focus:outline-none focus:border-[#F5F5F5]"
        />
        <button
          type="submit"
          className="px-3 py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold hover:bg-[#E0E0E0]"
        >
          {activeTab.loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Open'}
        </button>

        {isRemoteHttp && (
          <div className="flex items-center border border-[#2F2F2F] bg-[#0A0A0A] text-[11px] shrink-0">
            <button
              type="button"
              disabled={!activeTab.frameable}
              onClick={() => setActiveTabRenderMode('live')}
              title={
                activeTab.frameable
                  ? 'Render interactive remote site inside an isolated sandbox frame'
                  : activeTab.frameBlockReason || 'Remote host restricts framing'
              }
              className={`px-2 py-1 flex items-center gap-1 ${
                activeTab.renderMode === 'live'
                  ? 'bg-[#38BDF8] text-[#050505] font-semibold'
                  : 'text-[#BDBDBD] hover:text-[#F5F5F5] disabled:opacity-35 disabled:cursor-not-allowed'
              }`}
            >
              <Globe className="w-3 h-3" /> Live Web
            </button>
            <button
              type="button"
              onClick={() => setActiveTabRenderMode('reader')}
              title="Render stripped-script HTML snapshot & extracted metadata"
              className={`px-2 py-1 flex items-center gap-1 ${
                activeTab.renderMode === 'reader'
                  ? 'bg-[#F5F5F5] text-[#050505] font-semibold'
                  : 'text-[#BDBDBD] hover:text-[#F5F5F5]'
              }`}
            >
              <Eye className="w-3 h-3" /> Safe Reader
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onAddBookmark(activeTab.title, activeTab.url, activeNode?.id ?? null)}
          className="p-1.5 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#F5F5F5]"
          title="Bookmark Page"
        >
          <Bookmark className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSplitScreen((v) => !v)}
          className={`p-1.5 border border-[#2F2F2F] ${
            splitScreen ? 'text-[#38BDF8] border-[#38BDF8]/50' : 'text-[#BDBDBD]'
          }`}
          title="Toggle Split Capture Workspace"
        >
          <SplitSquareHorizontal className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Bookmarks Strip */}
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-[#262626] bg-[#0E0E0E] text-[11px] overflow-x-auto">
        <span className="text-[#737373] shrink-0">Bookmarks:</span>
        <button
          onClick={() => navigateTo('dotmind://architecture')}
          className="text-[#BDBDBD] hover:text-[#F5F5F5] whitespace-nowrap"
        >
          Local Architecture Spec
        </button>
        <button
          onClick={() => navigateTo('dotmind://sqlite-fts5')}
          className="text-[#BDBDBD] hover:text-[#F5F5F5] whitespace-nowrap"
        >
          SQLite FTS5 Spec
        </button>
        {bookmarks.map((bm) => (
          <button
            key={bm.id}
            onClick={() => navigateTo(bm.url)}
            className={`whitespace-nowrap truncate max-w-[220px] ${
              activeTab.url === bm.url ? 'text-[#38BDF8] font-medium' : 'text-[#BDBDBD] hover:text-[#38BDF8]'
            }`}
            title={bm.url}
          >
            {bm.title}
          </button>
        ))}
      </div>

      {/* Main Split Content */}
      <div className="flex-1 flex min-h-0">
        {/* Sandboxed Page Viewport */}
        <div className="flex-1 bg-[#050505] relative overflow-hidden flex flex-col">
          {isRemoteHttp && !activeTab.loading && !activeTab.error && (
            <div className="px-3 py-1.5 border-b border-[#222222] bg-[#101010] text-[11px] text-[#9E9E9E] flex items-center justify-between gap-2 shrink-0">
              {activeTab.renderMode === 'live' ? (
                <>
                  <span className="flex items-center gap-1.5 truncate">
                    <Globe className="w-3 h-3 text-[#38BDF8] shrink-0" />
                    Live remote site rendered inside isolated sandbox frame (no vault access).
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTabRenderMode('reader')}
                    className="text-[#BDBDBD] hover:text-[#FFFFFF] underline shrink-0"
                  >
                    Switch to Safe Reader
                  </button>
                </>
              ) : (
                <>
                  <span className="flex items-center gap-1.5 truncate">
                    {activeTab.frameable === false ? (
                      <>
                        <ShieldAlert className="w-3 h-3 text-[#F59E0B] shrink-0" />
                        <span>
                          Safe Reader active ({activeTab.frameBlockReason || 'site restricts iframe embedding'}).
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3 h-3 text-[#10B981] shrink-0" />
                        <span>
                          Safe Reader snapshot (scripts removed).
                          {activeTab.isSpaShell ? ' Client-side web app detected.' : ''}
                        </span>
                      </>
                    )}
                  </span>
                  {activeTab.frameable && (
                    <button
                      type="button"
                      onClick={() => setActiveTabRenderMode('live')}
                      className="text-[#38BDF8] hover:text-[#7DD3FC] flex items-center gap-1 shrink-0 font-medium"
                    >
                      <ExternalLink className="w-3 h-3" /> Open Live Web
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex-1 relative overflow-hidden">
            {activeTab.error ? (
              <div className="p-6 max-w-lg mx-auto mt-10 border border-[#F43F5E]/40 bg-[#151515] text-xs space-y-2">
                <div className="text-[#F43F5E] font-semibold">Browser Isolation / Fetch Notice</div>
                <p className="text-[#D4D4D4]">{activeTab.error}</p>
              </div>
            ) : activeTab.renderMode === 'live' && activeTab.frameable && isRemoteHttp ? (
              <iframe
                key={`${activeTab.id}:live:${activeTab.url}`}
                title={activeTab.title}
                src={activeTab.url}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                referrerPolicy="no-referrer"
                className="w-full h-full border-0 bg-white"
              />
            ) : (
              <iframe
                key={`${activeTab.id}:reader:${activeTab.url}`}
                title={activeTab.title}
                sandbox=""
                srcDoc={activeTab.sanitizedHtml}
                className="w-full h-full border-0 bg-[#0A0A0A]"
              />
            )}
          </div>
        </div>

        {/* Split Capture Rail */}
        {splitScreen && (
          <div className="w-[340px] border-l border-[#262626] bg-[#151515] p-4 flex flex-col gap-4 overflow-y-auto">
            <div>
              <h3 className="text-xs font-semibold text-[#F5F5F5] mb-1">
                Capture Selection to Neural Graph
              </h3>
              <p className="text-[11px] text-[#8A8A8A] leading-snug">
                Paste or edit extracted text below to mint a permanent Reference node without granting
                the webpage vault access.
              </p>
            </div>

            <form onSubmit={handleCapture} className="space-y-2.5">
              <input
                value={captureTitle}
                onChange={(e) => setCaptureTitle(e.target.value)}
                placeholder={`Node title (default: ${activeTab.title.slice(0, 28)})`}
                className="w-full bg-[#0D0D0D] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              <textarea
                rows={4}
                value={excerptText}
                onChange={(e) => setExcerptText(e.target.value)}
                placeholder={activeTab.plainText.slice(0, 220) || 'Paste selected webpage text...'}
                className="w-full bg-[#0D0D0D] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              {activeNode && (
                <label className="flex items-center gap-2 text-[11px] text-[#BDBDBD]">
                  <input
                    type="checkbox"
                    checked={linkToActive}
                    onChange={(e) => setLinkToActive(e.target.checked)}
                  />
                  <span className="truncate flex items-center gap-1">
                    <Link2 className="w-3 h-3" /> Link to &quot;{activeNode.title}&quot;
                  </span>
                </label>
              )}
              <button
                type="submit"
                className="w-full py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold hover:bg-[#E0E0E0]"
              >
                Create Reference Node
              </button>
            </form>

          </div>
        )}
      </div>
    </div>
  );
}
