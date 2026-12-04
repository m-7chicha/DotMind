import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Placeholder from '@tiptap/extension-placeholder';
import type { JSONContent } from '@tiptap/core';
import {
  Bold,
  CalendarClock,
  CalendarDays,
  Check,
  Code,
  Code2,
  Columns,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Highlighter,
  ImagePlus,
  Italic,
  LayoutTemplate,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Network,
  Palette,
  Paperclip,
  PenLine,
  Plus,
  Quote,
  Redo2,
  Replace,
  Rows,
  Save,
  Search,
  SplitSquareHorizontal,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Unlink,
  X,
} from 'lucide-react';
import {
  NOTE_TEMPLATES,
  type DocumentRecord,
  type FolderRecord,
  type KnowledgeNode,
  type SheetPreviewData,
} from '../shared/types.ts';
import { DotMindLink } from '../editor/DotMindLinkMark.ts';
import {
  extractDocPlainText,
  isSafeImageSrc,
  isSafeLinkUrl,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
} from '../editor/markdownBridge.ts';

interface MarkdownEditorWorkspaceProps {
  externalChangeSignal: number;
  openTabs: KnowledgeNode[];
  activeNode: KnowledgeNode | null;
  allNodes: KnowledgeNode[];
  folders: FolderRecord[];
  documents: DocumentRecord[];
  onSelectTab: (nodeId: string) => void;
  onCloseTab: (nodeId: string) => void;
  onSaveNode: (
    nodeId: string,
    patch: {
      title?: string;
      content?: string;
      type?: string;
      tags?: string[];
      metadata?: Record<string, unknown>;
    },
    expectedUpdatedAt?: string,
  ) => Promise<void>;
  onOpenWikilink: (targetTitle: string) => Promise<void>;
  onCreateNewNote: () => Promise<void>;
  onOpenDailyNote: () => Promise<void>;
  onOpenImportModal: () => void;
  onUpdateDocumentSheets?: (docId: string, sheets: SheetPreviewData[]) => Promise<DocumentRecord | null>;
}

const TEXT_COLORS = [
  { label: 'Default', value: '' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Sky', value: '#38BDF8' },
  { label: 'Emerald', value: '#10B981' },
  { label: 'Amber', value: '#F59E0B' },
  { label: 'Rose', value: '#F43F5E' },
  { label: 'Violet', value: '#A78BFA' },
  { label: 'Muted', value: '#9CA3AF' },
];

const HIGHLIGHT_COLORS = [
  { label: 'None', value: '' },
  { label: 'Amber', value: 'rgba(245, 158, 11, 0.30)' },
  { label: 'Sky', value: 'rgba(56, 189, 248, 0.28)' },
  { label: 'Emerald', value: 'rgba(16, 185, 129, 0.28)' },
  { label: 'Rose', value: 'rgba(244, 63, 94, 0.28)' },
  { label: 'Violet', value: 'rgba(167, 139, 250, 0.28)' },
];

function getInitialDocForNode(node: KnowledgeNode): JSONContent {
  const stored = node.metadata?.docJson;
  if (
    stored &&
    typeof stored === 'object' &&
    !Array.isArray(stored) &&
    (stored as JSONContent).type === 'doc'
  ) {
    return stored as JSONContent;
  }
  return markdownToTiptapDoc(node.content ?? '');
}

type ActivePopover =
  | null
  | 'textColor'
  | 'highlight'
  | 'tableGrid'
  | 'link'
  | 'image'
  | 'dotmindRef'
  | 'templates';

export function MarkdownEditorWorkspace({
  externalChangeSignal,
  openTabs,
  activeNode,
  allNodes,
  folders,
  documents,
  onSelectTab,
  onCloseTab,
  onSaveNode,
  onOpenWikilink,
  onCreateNewNote,
  onOpenDailyNote,
  onOpenImportModal,
  onUpdateDocumentSheets,
}: MarkdownEditorWorkspaceProps) {
  const [viewMode, setViewMode] = useState<'visual' | 'source' | 'preview'>('visual');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sourceDirty, setSourceDirty] = useState(false);

  // Source mode undo/redo history
  const [sourceUndoStack, setSourceUndoStack] = useState<string[]>([]);
  const [sourceRedoStack, setSourceRedoStack] = useState<string[]>([]);

  // Toolbar popovers
  const [activePopover, setActivePopover] = useState<ActivePopover>(null);
  const [hoverTableGrid, setHoverTableGrid] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });

  // External Link dialog inputs
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTextInput, setLinkTextInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  // Image dialog inputs
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageAltInput, setImageAltInput] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const fileImageInputRef = useRef<HTMLInputElement | null>(null);

  // Internal DotMind Reference picker
  const [refQuery, setRefQuery] = useState('');

  // Floating selection Bubble Toolbar & Clicked Reference/Link Quick Action
  const [bubbleCoords, setBubbleCoords] = useState<{ top: number; left: number } | null>(null);
  const [clickedRefAction, setClickedRefAction] = useState<{
    kind: 'dotmind' | 'external';
    label: string;
    target: string;
    top: number;
    left: number;
  } | null>(null);

  // Find & Replace
  const [showFind, setShowFind] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findStatus, setFindStatus] = useState<string | null>(null);

  // Document attachment layout, dedicated viewer tabs & inline sheet editing
  const [docLayoutMode, setDocLayoutMode] = useState<'split' | 'banner' | 'hidden'>('split');
  const [openDocTabs, setOpenDocTabs] = useState<DocumentRecord[]>([]);
  const [activeDocTabId, setActiveDocTabId] = useState<string | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [editingSheetDocId, setEditingSheetDocId] = useState<string | null>(null);
  const [draftSheets, setDraftSheets] = useState<SheetPreviewData[] | null>(null);
  const [savingSheets, setSavingSheets] = useState(false);
  const [sheetSaveMsg, setSheetSaveMsg] = useState<string | null>(null);

  // Source Mode [[Wikilink]] Autocomplete state
  const [wikiSuggest, setWikiSuggest] = useState<{
    query: string;
    startIdx: number;
    cursorIdx: number;
  } | null>(null);
  const [wikiSelectedIdx, setWikiSelectedIdx] = useState(0);

  // Force toolbar re-render on editor selection/transaction updates
  const [, setToolbarTick] = useState(0);

  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const lastLoadedNodeIdRef = useRef<string | null>(null);
  const lastLoadedUpdatedAtRef = useRef<string | null>(null);
  const lastExternalChangeSignalRef = useRef(externalChangeSignal);
  const lastFlushedContentRef = useRef<string | null>(null);
  const suppressEditorUpdateRef = useRef(false);

  // Refs for latest values inside Tiptap callbacks
  const activeNodeRef = useRef<KnowledgeNode | null>(activeNode);
  activeNodeRef.current = activeNode;
  const draftTitleRef = useRef(draftTitle);
  draftTitleRef.current = draftTitle;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const onSaveNodeRef = useRef(onSaveNode);
  onSaveNodeRef.current = onSaveNode;
  const onOpenWikilinkRef = useRef(onOpenWikilink);
  onOpenWikilinkRef.current = onOpenWikilink;

  const flushSave = useCallback(
    async (
      nodeId: string,
      title: string,
      markdown: string,
      docJson?: JSONContent | null,
    ) => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      setSaveState('saving');
      setSaveError(null);
      lastFlushedContentRef.current = `${nodeId}::${title.trim() || 'Untitled Note'}::${markdown}`;
      try {
        await onSaveNodeRef.current(nodeId, {
          title: title.trim() || 'Untitled Note',
          content: markdown,
          metadata: docJson !== undefined ? { docJson } : undefined,
        }, lastLoadedUpdatedAtRef.current ?? undefined);
        setSaveState('saved');
      } catch (error) {
        setSaveState('dirty');
        setSaveError(error instanceof Error ? error.message : 'Save failed. Your edits remain in this editor.');
      }
    },
    [],
  );

  const scheduleAutoSave = useCallback(
    (nodeId: string, title: string, markdown: string, docJson?: JSONContent | null) => {
      setSaveState('dirty');
      setSaveError(null);
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = window.setTimeout(() => {
        flushSave(nodeId, title, markdown, docJson);
      }, 650);
    },
    [flushSave],
  );

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          link: false,
          underline: false,
        }),
        Underline,
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        Link.configure({
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            rel: 'noopener noreferrer nofollow',
            target: '_blank',
          },
          validate: (href) => isSafeLinkUrl(href),
        }),
        Image.configure({
          allowBase64: true,
          HTMLAttributes: {
            loading: 'lazy',
          },
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Table.configure({
          resizable: true,
          cellMinWidth: 72,
        }),
        TableRow,
        TableHeader,
        TableCell,
        Placeholder.configure({
          placeholder: 'Click here and start writing, or use the toolbar above to format...',
        }),
        DotMindLink,
      ],
      content: activeNode ? getInitialDocForNode(activeNode) : { type: 'doc', content: [{ type: 'paragraph' }] },
      editable: viewMode === 'visual',
      editorProps: {
        attributes: {
          class: 'dotmind-prosemirror min-h-[420px] select-text',
        },
        handleClick: (_view, _pos, event) => {
          const targetEl = event.target as HTMLElement | null;
          if (!targetEl) return false;

          const dotmindSpan = targetEl.closest('[data-dotmind-link="true"]') as HTMLElement | null;
          if (dotmindSpan) {
            const targetTitle = dotmindSpan.getAttribute('data-dotmind-target') || dotmindSpan.textContent || '';
            if (targetTitle.trim()) {
              if (viewModeRef.current === 'preview' || event.metaKey || event.ctrlKey) {
                onOpenWikilinkRef.current(targetTitle.trim());
                setClickedRefAction(null);
                return true;
              }
              const container = surfaceRef.current;
              if (container) {
                const cRect = container.getBoundingClientRect();
                const elRect = dotmindSpan.getBoundingClientRect();
                setClickedRefAction({
                  kind: 'dotmind',
                  label: targetTitle.trim(),
                  target: targetTitle.trim(),
                  top: Math.max(8, elRect.bottom - cRect.top + container.scrollTop + 6),
                  left: Math.min(Math.max(12, elRect.left - cRect.left), Math.max(12, container.clientWidth - 280)),
                });
              }
            }
            return false;
          }

          const anchor = targetEl.closest('a[href]') as HTMLAnchorElement | null;
          if (anchor) {
            const href = anchor.getAttribute('href') ?? '';
            if (isSafeLinkUrl(href)) {
              const container = surfaceRef.current;
              if (container) {
                const cRect = container.getBoundingClientRect();
                const elRect = anchor.getBoundingClientRect();
                setClickedRefAction({
                  kind: 'external',
                  label: anchor.textContent || href,
                  target: href,
                  top: Math.max(8, elRect.bottom - cRect.top + container.scrollTop + 6),
                  left: Math.min(Math.max(12, elRect.left - cRect.left), Math.max(12, container.clientWidth - 280)),
                });
              }
            }
            return true;
          }

          setClickedRefAction(null);
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (suppressEditorUpdateRef.current) return;
        const node = activeNodeRef.current;
        if (!node) return;
        const json = ed.getJSON();
        const md = tiptapDocToMarkdown(json);
        setDraftMarkdown(md);
        setSourceDirty(false);
        scheduleAutoSave(node.id, draftTitleRef.current, md, json);
        setToolbarTick((t) => t + 1);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        setToolbarTick((t) => t + 1);
        if (viewModeRef.current !== 'visual') {
          setBubbleCoords(null);
          return;
        }
        const { from, to, empty } = ed.state.selection;
        if (empty || from === to || ed.isActive('codeBlock')) {
          setBubbleCoords(null);
          return;
        }
        const container = surfaceRef.current;
        if (!container) return;
        try {
          const start = ed.view.coordsAtPos(from);
          const end = ed.view.coordsAtPos(to);
          const cRect = container.getBoundingClientRect();
          const midX = (start.left + end.right) / 2 - cRect.left;
          const topY = Math.min(start.top, end.top) - cRect.top + container.scrollTop - 44;
          setBubbleCoords({
            top: Math.max(8, topY),
            left: Math.min(Math.max(12, midX - 155), Math.max(12, container.clientWidth - 330)),
          });
        } catch {
          setBubbleCoords(null);
        }
      },
    },
    [],
  );

  // Sync editability when switching between Visual and Preview
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(viewMode === 'visual');
    if (viewMode !== 'visual') {
      setBubbleCoords(null);
    }
    setClickedRefAction(null);
    setActivePopover(null);
  }, [editor, viewMode]);

  // Load node content into editor when switching nodes or restoring versions
  useEffect(() => {
    if (!activeNode) {
      lastLoadedNodeIdRef.current = null;
      lastLoadedUpdatedAtRef.current = null;
      return;
    }
    const switchedNode = lastLoadedNodeIdRef.current !== activeNode.id;
    const externallyResolved = lastExternalChangeSignalRef.current !== externalChangeSignal;
    lastExternalChangeSignalRef.current = externalChangeSignal;
    const incomingSig = `${activeNode.id}::${activeNode.title}::${activeNode.content}`;
    const isOwnFlushEcho = lastFlushedContentRef.current === incomingSig;
    const updatedExternally =
      lastLoadedUpdatedAtRef.current !== activeNode.updatedAt &&
      saveState === 'saved' &&
      !isOwnFlushEcho;

    if (switchedNode || updatedExternally || externallyResolved) {
      lastLoadedNodeIdRef.current = activeNode.id;
      lastLoadedUpdatedAtRef.current = activeNode.updatedAt;
      lastFlushedContentRef.current = null;
      setDraftTitle(activeNode.title);
      setDraftMarkdown(activeNode.content);
      setSourceUndoStack([activeNode.content]);
      setSourceRedoStack([]);
      setSourceDirty(false);
      setSaveState('saved');
      setSaveError(null);
      setWikiSuggest(null);
      setClickedRefAction(null);
      setBubbleCoords(null);
      setActivePopover(null);

      if (editor) {
        suppressEditorUpdateRef.current = true;
        editor.commands.setContent(getInitialDocForNode(activeNode), { emitUpdate: false });
        suppressEditorUpdateRef.current = false;
      }
    } else if (isOwnFlushEcho && saveState === 'saved') {
      lastLoadedUpdatedAtRef.current = activeNode.updatedAt;
    }
  }, [activeNode, editor, externalChangeSignal, saveState]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  // Mode Switch Handler ensuring lossless Visual <-> Source <-> Preview synchronization
  const handleSwitchMode = (nextMode: 'visual' | 'source' | 'preview') => {
    if (nextMode === viewMode) return;
    if (viewMode === 'source' && nextMode !== 'source' && editor && sourceDirty) {
      const parsedDoc = markdownToTiptapDoc(draftMarkdown);
      suppressEditorUpdateRef.current = true;
      editor.commands.setContent(parsedDoc, { emitUpdate: false });
      suppressEditorUpdateRef.current = false;
      setSourceDirty(false);
      if (activeNode) {
        scheduleAutoSave(activeNode.id, draftTitle, draftMarkdown, parsedDoc);
      }
    } else if (viewMode !== 'source' && nextMode === 'source' && editor) {
      const md = tiptapDocToMarkdown(editor.getJSON());
      setDraftMarkdown(md);
      setSourceUndoStack([md]);
      setSourceRedoStack([]);
      setSourceDirty(false);
    }
    setViewMode(nextMode);
  };

  // Manual Save & Find shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeNode) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (viewMode === 'source') {
          const parsedDoc = markdownToTiptapDoc(draftMarkdown);
          if (editor) {
            suppressEditorUpdateRef.current = true;
            editor.commands.setContent(parsedDoc, { emitUpdate: false });
            suppressEditorUpdateRef.current = false;
          }
          flushSave(activeNode.id, draftTitle, draftMarkdown, parsedDoc);
        } else if (editor) {
          const json = editor.getJSON();
          const md = tiptapDocToMarkdown(json);
          flushSave(activeNode.id, draftTitle, md, json);
        }
      } else if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
        e.preventDefault();
        setShowFind(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNode, draftTitle, draftMarkdown, editor, flushSave, viewMode]);

  // Source Mode history helpers
  const updateSourceWithHistory = (nextMd: string) => {
    if (!activeNode) return;
    setSourceUndoStack((prev) => (prev[prev.length - 1] === nextMd ? prev : [...prev.slice(-49), nextMd]));
    setSourceRedoStack([]);
    setDraftMarkdown(nextMd);
    setSourceDirty(true);
    scheduleAutoSave(activeNode.id, draftTitle, nextMd, markdownToTiptapDoc(nextMd));
  };

  const handleUndo = () => {
    if (viewMode === 'source') {
      if (!activeNode || sourceUndoStack.length <= 1) return;
      const current = sourceUndoStack[sourceUndoStack.length - 1];
      const previous = sourceUndoStack[sourceUndoStack.length - 2];
      setSourceUndoStack((prev) => prev.slice(0, -1));
      setSourceRedoStack((prev) => [...prev, current]);
      setDraftMarkdown(previous);
      setSourceDirty(true);
      scheduleAutoSave(activeNode.id, draftTitle, previous, markdownToTiptapDoc(previous));
    } else {
      editor?.chain().focus().undo().run();
    }
  };

  const handleRedo = () => {
    if (viewMode === 'source') {
      if (!activeNode || sourceRedoStack.length === 0) return;
      const next = sourceRedoStack[sourceRedoStack.length - 1];
      setSourceRedoStack((prev) => prev.slice(0, -1));
      setSourceUndoStack((prev) => [...prev, next]);
      setDraftMarkdown(next);
      setSourceDirty(true);
      scheduleAutoSave(activeNode.id, draftTitle, next, markdownToTiptapDoc(next));
    } else {
      editor?.chain().focus().redo().run();
    }
  };

  // Source [[wikilink]] autocomplete
  const wikiCandidates = useMemo(() => {
    if (!wikiSuggest) return [];
    const q = wikiSuggest.query.toLowerCase();
    return allNodes
      .filter((n) => n.id !== activeNode?.id && (!q || n.title.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [wikiSuggest, allNodes, activeNode?.id]);

  const detectWikilinkTrigger = (text: string, cursorPos: number) => {
    const before = text.slice(0, cursorPos);
    const openIdx = before.lastIndexOf('[[');
    if (openIdx === -1) {
      setWikiSuggest(null);
      return;
    }
    const between = before.slice(openIdx + 2);
    if (between.includes(']]') || between.includes('\n')) {
      setWikiSuggest(null);
      return;
    }
    setWikiSuggest({ query: between, startIdx: openIdx, cursorIdx: cursorPos });
    setWikiSelectedIdx(0);
  };

  const insertSourceWikilink = (title: string) => {
    if (!wikiSuggest) return;
    const before = draftMarkdown.slice(0, wikiSuggest.startIdx);
    const after = draftMarkdown.slice(wikiSuggest.cursorIdx);
    const closed = after.startsWith(']]') ? after.slice(2) : after;
    const next = `${before}[[${title}]]${closed}`;
    updateSourceWithHistory(next);
    setWikiSuggest(null);
    requestAnimationFrame(() => {
      const el = sourceTextareaRef.current;
      if (el) {
        const pos = before.length + title.length + 4;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  // Visual Popover Actions
  const openLinkPopover = () => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, ' ');
    const currentHref = editor.getAttributes('link').href ?? '';
    setLinkUrlInput(currentHref || 'https://');
    setLinkTextInput(selectedText);
    setLinkError(null);
    setActivePopover((prev) => (prev === 'link' ? null : 'link'));
  };

  const applyExternalLink = () => {
    if (!editor) return;
    const href = linkUrlInput.trim();
    if (!isSafeLinkUrl(href)) {
      setLinkError('Enter a valid http://, https://, or mailto: URL.');
      return;
    }
    const { empty } = editor.state.selection;
    if (empty) {
      const label = linkTextInput.trim() || href;
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: label,
          marks: [{ type: 'link', attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' } }],
        })
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setActivePopover(null);
  };

  const handleUploadImageFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    const allowed = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setImageError('Supported formats: PNG, JPEG, GIF, WebP.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setImageError('Image exceeds 4 MB size limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (isSafeImageSrc(result)) {
        editor.chain().focus().setImage({ src: result, alt: imageAltInput.trim() || file.name }).run();
        setActivePopover(null);
        setImageUrlInput('');
        setImageAltInput('');
        setImageError(null);
      } else {
        setImageError('Unable to process image file.');
      }
    };
    reader.readAsDataURL(file);
  };

  const applyImageUrl = () => {
    if (!editor) return;
    const src = imageUrlInput.trim();
    if (!isSafeImageSrc(src)) {
      setImageError('Enter a valid https:// or http:// image URL.');
      return;
    }
    editor.chain().focus().setImage({ src, alt: imageAltInput.trim() || 'Embedded image' }).run();
    setActivePopover(null);
    setImageUrlInput('');
    setImageAltInput('');
    setImageError(null);
  };

  const applyDotMindReference = (targetTitle: string) => {
    if (!editor || !targetTitle.trim()) return;
    const cleanTarget = targetTitle.trim();
    const { empty } = editor.state.selection;
    if (empty) {
      editor
        .chain()
        .focus()
        .insertContent([
          {
            type: 'text',
            text: cleanTarget,
            marks: [{ type: 'dotmindLink', attrs: { targetTitle: cleanTarget } }],
          },
          { type: 'text', text: ' ' },
        ])
        .run();
    } else {
      editor.chain().focus().setDotMindLink({ targetTitle: cleanTarget }).run();
    }
    setActivePopover(null);
    setRefQuery('');
  };

  const insertCurrentDateTime = () => {
    const now = new Date();
    const stamp = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;
    if (viewMode === 'source') {
      const el = sourceTextareaRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = draftMarkdown.slice(0, start) + stamp + draftMarkdown.slice(end);
      updateSourceWithHistory(next);
    } else if (editor) {
      editor.chain().focus().insertContent(`${stamp} `).run();
    }
  };

  const insertTemplate = (tplContent: string) => {
    if (viewMode === 'source') {
      const next = draftMarkdown.trim() ? `${draftMarkdown}\n\n${tplContent}` : tplContent;
      updateSourceWithHistory(next);
    } else if (editor) {
      const parsed = markdownToTiptapDoc(tplContent);
      if (parsed.content && parsed.content.length > 0) {
        editor.chain().focus().insertContent(parsed.content).run();
      }
    }
    setActivePopover(null);
  };

  // Find & Replace across Visual (ProseMirror) OR Source
  const findMatchesInEditor = useCallback(
    (query: string): Array<{ from: number; to: number }> => {
      if (!editor || !query) return [];
      const lower = query.toLowerCase();
      const matches: Array<{ from: number; to: number }> = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text) {
          const hay = node.text.toLowerCase();
          let idx = hay.indexOf(lower);
          while (idx !== -1) {
            matches.push({ from: pos + idx, to: pos + idx + query.length });
            idx = hay.indexOf(lower, idx + query.length);
          }
        }
      });
      return matches;
    },
    [editor],
  );

  const handleFindNext = () => {
    if (!findText) return;
    if (viewMode === 'source') {
      const el = sourceTextareaRef.current;
      if (!el) return;
      const from = el.selectionEnd || 0;
      let idx = draftMarkdown.toLowerCase().indexOf(findText.toLowerCase(), from);
      if (idx === -1) idx = draftMarkdown.toLowerCase().indexOf(findText.toLowerCase(), 0);
      if (idx === -1) {
        setFindStatus('0 matches');
        return;
      }
      el.focus();
      el.setSelectionRange(idx, idx + findText.length);
      setFindStatus(`Found at char ${idx + 1}`);
      return;
    }

    if (!editor) return;
    const matches = findMatchesInEditor(findText);
    if (matches.length === 0) {
      setFindStatus('0 matches');
      return;
    }
    const cursor = editor.state.selection.to;
    const nextMatch = matches.find((m) => m.from >= cursor) ?? matches[0];
    const matchIndex = matches.indexOf(nextMatch) + 1;
    editor.chain().focus().setTextSelection(nextMatch).scrollIntoView().run();
    setFindStatus(`${matchIndex} of ${matches.length}`);
  };

  const handleReplaceOne = () => {
    if (!findText) return;
    if (viewMode === 'source') {
      const el = sourceTextareaRef.current;
      if (!el) return;
      const sel = draftMarkdown.slice(el.selectionStart, el.selectionEnd);
      if (sel.toLowerCase() === findText.toLowerCase()) {
        const next =
          draftMarkdown.slice(0, el.selectionStart) + replaceText + draftMarkdown.slice(el.selectionEnd);
        updateSourceWithHistory(next);
        setFindStatus('Replaced 1 match');
      } else {
        handleFindNext();
      }
      return;
    }

    if (!editor) return;
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to);
    if (selected.toLowerCase() === findText.toLowerCase()) {
      editor
        .chain()
        .focus()
        .insertContentAt({ from, to }, replaceText)
        .run();
      setFindStatus('Replaced 1 match');
      return;
    }
    handleFindNext();
  };

  const handleReplaceAll = () => {
    if (!findText) return;
    if (viewMode === 'source') {
      const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'gi');
      const count = (draftMarkdown.match(regex) ?? []).length;
      if (count > 0) {
        updateSourceWithHistory(draftMarkdown.replace(regex, replaceText));
      }
      setFindStatus(`Replaced ${count} match(es)`);
      return;
    }

    if (!editor) return;
    const matches = findMatchesInEditor(findText);
    if (matches.length === 0) {
      setFindStatus('Replaced 0 matches');
      return;
    }
    const tr = editor.state.tr;
    // Apply backwards so earlier positions remain valid
    for (let i = matches.length - 1; i >= 0; i--) {
      tr.insertText(replaceText, matches[i].from, matches[i].to);
    }
    editor.view.dispatch(tr);
    setFindStatus(`Replaced ${matches.length} match(es)`);
  };

  const attachedDoc = useMemo(
    () => (activeNode ? documents.find((d) => d.nodeId === activeNode.id) ?? null : null),
    [activeNode, documents],
  );

  const activeDocTab = useMemo(
    () => (activeDocTabId ? openDocTabs.find((d) => d.id === activeDocTabId) ?? null : null),
    [activeDocTabId, openDocTabs],
  );

  useEffect(() => {
    setOpenDocTabs((prev) => prev.map((tab) => documents.find((d) => d.id === tab.id) ?? tab));
  }, [documents]);

  useEffect(() => {
    setActiveDocTabId(null);
    setEditingSheetDocId(null);
    setDraftSheets(null);
    setSheetSaveMsg(null);
  }, [activeNode?.id]);

  useEffect(() => {
    setActiveSheetIdx(0);
    setEditingSheetDocId(null);
    setDraftSheets(null);
    setSheetSaveMsg(null);
    if (attachedDoc) {
      const fmt = attachedDoc.format.toUpperCase();
      setDocLayoutMode(
        fmt === 'PDF' || fmt === 'CSV' || fmt === 'TSV' || fmt === 'XLSX' ? 'split' : 'banner',
      );
    }
  }, [attachedDoc?.id]);

  const isSpreadsheetDoc = (doc: DocumentRecord) =>
    ['CSV', 'TSV', 'XLSX'].includes(doc.format.toUpperCase());

  const startEditingSheets = (doc: DocumentRecord) => {
    const cloned =
      doc.sheetPreview && doc.sheetPreview.length > 0
        ? doc.sheetPreview.map((s) => ({
            name: s.name,
            rows: s.rows.map((r) => [...r]),
          }))
        : [{ name: 'Sheet1', rows: [['Column 1', 'Column 2'], ['', '']] }];
    setDraftSheets(cloned);
    setEditingSheetDocId(doc.id);
    setSheetSaveMsg(null);
    if (docLayoutMode === 'hidden') setDocLayoutMode('split');
  };

  const cancelEditingSheets = () => {
    setEditingSheetDocId(null);
    setDraftSheets(null);
    setSheetSaveMsg(null);
  };

  const handleSaveSheetEdits = async (docId: string) => {
    if (!onUpdateDocumentSheets || !draftSheets) return;
    setSavingSheets(true);
    setSheetSaveMsg(null);
    try {
      const updated = await onUpdateDocumentSheets(docId, draftSheets);
      if (updated) {
        setOpenDocTabs((prev) => prev.map((d) => (d.id === docId ? updated : d)));
        setEditingSheetDocId(null);
        setDraftSheets(null);
        setSheetSaveMsg('Saved changes to vault');
      } else {
        setSheetSaveMsg('Failed to save spreadsheet');
      }
    } finally {
      setSavingSheets(false);
    }
  };

  const updateDraftCell = (sheetIdx: number, rowIdx: number, colIdx: number, value: string) => {
    setDraftSheets((prev) => {
      if (!prev) return prev;
      return prev.map((sheet, sIdx) => {
        if (sIdx !== sheetIdx) return sheet;
        const headerLen = Math.max(sheet.rows[0]?.length ?? 0, colIdx + 1);
        const rows = sheet.rows.map((r, rI) => {
          if (rI !== rowIdx) return r;
          const next = [...r];
          while (next.length < headerLen) next.push('');
          next[colIdx] = value;
          return next;
        });
        return { ...sheet, rows };
      });
    });
  };

  const addDraftRow = (sheetIdx: number) => {
    setDraftSheets((prev) => {
      if (!prev) return prev;
      return prev.map((sheet, sIdx) => {
        if (sIdx !== sheetIdx) return sheet;
        const colCount = Math.max(1, sheet.rows[0]?.length ?? 1);
        return { ...sheet, rows: [...sheet.rows, Array.from({ length: colCount }, () => '')] };
      });
    });
  };

  const deleteDraftRow = (sheetIdx: number, actualRowIdx: number) => {
    setDraftSheets((prev) => {
      if (!prev) return prev;
      return prev.map((sheet, sIdx) => {
        if (sIdx !== sheetIdx || sheet.rows.length <= 2) return sheet;
        return { ...sheet, rows: sheet.rows.filter((_, idx) => idx !== actualRowIdx) };
      });
    });
  };

  const addDraftColumn = (sheetIdx: number) => {
    setDraftSheets((prev) => {
      if (!prev) return prev;
      return prev.map((sheet, sIdx) => {
        if (sIdx !== sheetIdx) return sheet;
        const nextIdx = (sheet.rows[0]?.length ?? 0) + 1;
        const rows = sheet.rows.map((r, rIdx) => [...r, rIdx === 0 ? `col_${nextIdx}` : '']);
        return { ...sheet, rows };
      });
    });
  };

  const deleteDraftColumn = (sheetIdx: number, colIdx: number) => {
    setDraftSheets((prev) => {
      if (!prev) return prev;
      return prev.map((sheet, sIdx) => {
        if (sIdx !== sheetIdx || (sheet.rows[0]?.length ?? 0) <= 1) return sheet;
        return { ...sheet, rows: sheet.rows.map((r) => r.filter((_, cI) => cI !== colIdx)) };
      });
    });
  };

  const openDocInDedicatedTab = (doc: DocumentRecord) => {
    setOpenDocTabs((prev) => (prev.some((d) => d.id === doc.id) ? prev : [...prev, doc]));
    setActiveDocTabId(doc.id);
    setActiveSheetIdx(0);
  };

  const closeDocTab = (docId: string) => {
    setOpenDocTabs((prev) => prev.filter((d) => d.id !== docId));
    if (activeDocTabId === docId) {
      setActiveDocTabId(null);
    }
  };

  const stats = useMemo(() => {
    const plain =
      viewMode === 'source'
        ? draftMarkdown
        : editor
          ? extractDocPlainText(editor.getJSON())
          : draftMarkdown;
    const trimmed = plain.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = trimmed.length;
    const readMin = Math.max(1, Math.ceil(words / 200));
    const linkCount = (draftMarkdown.match(/\[\[[^\]]+\]\]/g) ?? []).length;
    return { words, chars, readMin, linkCount };
  }, [draftMarkdown, editor, viewMode]);

  const folderName = useMemo(() => {
    if (!activeNode?.folderId) return 'Vault Root';
    return folders.find((f) => f.id === activeNode.folderId)?.name ?? 'Folder';
  }, [activeNode?.folderId, folders]);

  const filteredRefNodes = useMemo(() => {
    const q = refQuery.trim().toLowerCase();
    return allNodes
      .filter((n) => n.id !== activeNode?.id && (!q || n.title.toLowerCase().includes(q) || n.type.toLowerCase().includes(q)))
      .slice(0, 12);
  }, [allNodes, activeNode?.id, refQuery]);

  const currentHeadingValue = editor?.isActive('heading', { level: 1 })
    ? 'h1'
    : editor?.isActive('heading', { level: 2 })
      ? 'h2'
      : editor?.isActive('heading', { level: 3 })
        ? 'h3'
        : 'p';

  const isInTable = Boolean(editor?.isActive('table'));

  const handleExportCsvWorkbook = async () => {
    if (!attachedDoc) return;
    const res = await fetch('/api/documents/csv-export-xlsx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: attachedDoc.filename,
        content: attachedDoc.rawPreview,
      }),
    });
    if (!res.ok) return;
    const data = await res.json();
    const blob = new Blob([data.spreadsheetXml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = data.convertedFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!activeNode) {
    return (
      <div className="flex-1 h-full bg-[#090909] flex items-center justify-center p-8">
        <div className="max-w-lg w-full border border-[#242424] bg-[#111111] p-7 space-y-5">
          <div>
            <div className="text-xs font-mono text-[#737373] mb-1">DOT MIND WORKSPACE</div>
            <h2 className="text-lg font-display font-bold text-[#F5F5F5]">No Document Open</h2>
            <p className="text-xs text-[#9E9E9E] mt-1 leading-relaxed">
              Select a document from the Knowledge Explorer on the left, create a new visual note,
              or open today&apos;s Daily Note.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <button
              type="button"
              onClick={onCreateNewNote}
              className="p-3 border border-[#2D2D2D] bg-[#181818] hover:bg-[#222222] text-left space-y-1"
            >
              <FilePlus2 className="w-4 h-4 text-[#F5F5F5]" />
              <div className="font-medium text-[#F5F5F5]">New Note</div>
              <div className="text-[11px] text-[#8A8A8A]">Visual rich document</div>
            </button>
            <button
              type="button"
              onClick={onOpenDailyNote}
              className="p-3 border border-[#2D2D2D] bg-[#181818] hover:bg-[#222222] text-left space-y-1"
            >
              <CalendarDays className="w-4 h-4 text-[#F59E0B]" />
              <div className="font-medium text-[#F5F5F5]">Daily Note</div>
              <div className="text-[11px] text-[#8A8A8A]">{new Date().toISOString().slice(0, 10)}</div>
            </button>
            <button
              type="button"
              onClick={onOpenImportModal}
              className="p-3 border border-[#2D2D2D] bg-[#181818] hover:bg-[#222222] text-left space-y-1"
            >
              <FileUp className="w-4 h-4 text-[#A78BFA]" />
              <div className="font-medium text-[#F5F5F5]">Import File</div>
              <div className="text-[11px] text-[#8A8A8A]">CSV, MD, JSON, TXT</div>
            </button>
          </div>
          {saveError && (
            <div role="alert" className="px-3 py-2 border-t border-[#3A2020] bg-[#2A1111] text-xs text-[#FDA4AF]">
              {saveError} Your changes are still available in this editor.
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderDocPreviewSurface = (doc: DocumentRecord, fullHeight: boolean) => {
    const fmt = doc.format.toUpperCase();
    if (fmt === 'PDF' && doc.hasBinaryFile) {
      return (
        <div
          className={
            fullHeight
              ? 'flex-1 min-h-0 flex flex-col bg-[#141414]'
              : 'border border-[#262626] bg-[#141414]'
          }
        >
          <iframe
            key={doc.id + (fullHeight ? ':full' : ':banner')}
            title={doc.filename}
            src={`/api/documents/${encodeURIComponent(doc.id)}/raw#view=FitH`}
            className={fullHeight ? 'w-full flex-1 border-0 bg-[#141414]' : 'w-full h-80 border-0 bg-[#141414]'}
          />
        </div>
      );
    }

    const isEditingThis = editingSheetDocId === doc.id && draftSheets !== null && draftSheets.length > 0;
    const sheetsSource = isEditingThis ? draftSheets! : doc.sheetPreview;

    if (sheetsSource && sheetsSource.length > 0) {
      const safeIdx = Math.min(activeSheetIdx, sheetsSource.length - 1);
      const sheet = sheetsSource[safeIdx] ?? sheetsSource[0];
      const headerRow = sheet.rows[0] ?? [];
      const dataRows = sheet.rows.slice(1);

      return (
        <div
          className={
            fullHeight
              ? 'flex-1 min-h-0 flex flex-col bg-[#070707]'
              : 'border border-[#262626] bg-[#070707]'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[#222222] bg-[#0D0D0D] shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto">
              {sheetsSource.map((s, idx) => (
                <button
                  key={s.name + idx}
                  type="button"
                  onClick={() => setActiveSheetIdx(idx)}
                  className={`px-2.5 py-1 text-[11px] font-mono border ${
                    safeIdx === idx
                      ? 'bg-[#191919] border-[#383838] text-[#F5F5F5]'
                      : 'bg-transparent border-transparent text-[#737373] hover:text-[#BDBDBD]'
                  }`}
                >
                  {s.name}
                </button>
              ))}
              {isEditingThis && fmt === 'XLSX' && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftSheets((prev) =>
                      prev
                        ? [
                            ...prev,
                            {
                              name: `Sheet${prev.length + 1}`,
                              rows: [['Column 1', 'Column 2'], ['', '']],
                            },
                          ]
                        : prev,
                    );
                    setActiveSheetIdx(sheetsSource.length);
                  }}
                  className="px-2 py-1 border border-[#2C2C2C] text-[10px] font-mono text-[#38BDF8] hover:bg-[#191919]"
                >
                  + Sheet
                </button>
              )}
            </div>

            {isEditingThis ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addDraftRow(safeIdx)}
                  className="px-2 py-0.5 border border-[#2F2F2F] bg-[#161616] text-[10px] font-mono text-[#E5E5E5] hover:border-[#F5F5F5]"
                >
                  + Row
                </button>
                <button
                  type="button"
                  onClick={() => addDraftColumn(safeIdx)}
                  className="px-2 py-0.5 border border-[#2F2F2F] bg-[#161616] text-[10px] font-mono text-[#E5E5E5] hover:border-[#F5F5F5]"
                >
                  + Column
                </button>
                <button
                  type="button"
                  disabled={savingSheets}
                  onClick={() => handleSaveSheetEdits(doc.id)}
                  className="px-2.5 py-0.5 bg-[#10B981] text-[#050505] text-[10px] font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Save className="w-3 h-3" /> {savingSheets ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={cancelEditingSheets}
                  className="px-2 py-0.5 border border-[#333333] text-[10px] text-[#BDBDBD] hover:text-[#FFFFFF]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {sheetSaveMsg && (
                  <span className="text-[10px] font-mono text-[#10B981]">{sheetSaveMsg}</span>
                )}
                <span className="text-[10px] font-mono text-[#737373]">
                  Showing {dataRows.length} rows × {headerRow.length} columns
                </span>
              </div>
            )}
          </div>

          <div className={fullHeight ? 'flex-1 min-h-0 overflow-auto' : 'max-h-64 overflow-auto'}>
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="bg-[#141414] text-[#E5E5E5] sticky top-0 z-10 border-b border-[#262626]">
                <tr>
                  <th className="px-2 py-1.5 border-r border-[#202020] text-[#666666] w-10 text-right">
                    #
                  </th>
                  {headerRow.map((cell, cIdx) => {
                    const schemaCol = doc.columnSchema?.[cIdx];
                    return (
                      <th
                        key={cIdx}
                        className="px-2 py-1.5 border-r border-[#202020] whitespace-nowrap"
                      >
                        {isEditingThis ? (
                          <div className="flex items-center gap-1">
                            <input
                              value={cell}
                              onChange={(e) => updateDraftCell(safeIdx, 0, cIdx, e.target.value)}
                              className="w-28 bg-[#0B0B0B] border border-[#323232] focus:border-[#38BDF8] px-1.5 py-0.5 text-[11px] font-semibold text-[#F5F5F5] focus:outline-none"
                            />
                            {headerRow.length > 1 && (
                              <button
                                type="button"
                                onClick={() => deleteDraftColumn(safeIdx, cIdx)}
                                title="Delete Column"
                                className="text-[#666666] hover:text-[#F43F5E]"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div>{cell}</div>
                            {schemaCol && (
                              <div className="text-[10px] font-normal text-[#38BDF8]">
                                {schemaCol.inferredType}
                              </div>
                            )}
                          </>
                        )}
                      </th>
                    );
                  })}
                  {isEditingThis && <th className="w-8 px-1" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C1C1C] text-[#BDBDBD]">
                {dataRows.map((row, rIdx) => {
                  const isMalformed = !isEditingThis && row.length !== headerRow.length;
                  return (
                    <tr
                      key={rIdx}
                      className={
                        isMalformed
                          ? 'bg-[#F59E0B]/15 text-[#FDE68A]'
                          : 'hover:bg-[#121212]'
                      }
                    >
                      <td className="px-2 py-1 border-r border-[#1A1A1A] text-[#5A5A5A] text-right">
                        {rIdx + 1}
                      </td>
                      {Array.from({
                        length: Math.max(headerRow.length, row.length),
                      }).map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className={
                            isEditingThis
                              ? 'px-1 py-0.5 border-r border-[#1A1A1A]'
                              : 'px-2.5 py-1 border-r border-[#1A1A1A] whitespace-nowrap max-w-[220px] truncate'
                          }
                        >
                          {isEditingThis ? (
                            <input
                              value={row[cIdx] ?? ''}
                              onChange={(e) =>
                                updateDraftCell(safeIdx, rIdx + 1, cIdx, e.target.value)
                              }
                              className="w-full min-w-[90px] bg-[#0B0B0B] border border-[#242424] focus:border-[#38BDF8] px-1.5 py-0.5 text-[11px] text-[#F5F5F5] focus:outline-none"
                            />
                          ) : (
                            row[cIdx] ?? ''
                          )}
                        </td>
                      ))}
                      {isEditingThis && (
                        <td className="px-1 py-0.5 text-center">
                          {sheet.rows.length > 2 && (
                            <button
                              type="button"
                              onClick={() => deleteDraftRow(safeIdx, rIdx + 1)}
                              title="Delete Row"
                              className="p-0.5 text-[#666666] hover:text-[#F43F5E]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    return (
      <pre
        className={
          fullHeight
            ? 'flex-1 min-h-0 overflow-auto bg-[#070707] p-4 text-xs font-mono text-[#BDBDBD]'
            : 'max-h-48 overflow-auto border border-[#222222] bg-[#070707] p-2.5 text-[11px] font-mono text-[#BDBDBD]'
        }
      >
        {doc.rawPreview}
      </pre>
    );
  };

  return (
    <div className="flex-1 min-w-0 h-full bg-[#090909] flex flex-col overflow-hidden">
      {/* MULTI-NOTE + DEDICATED DOCUMENT TAB BAR */}
      <div className="h-9 shrink-0 border-b border-[#222222] bg-[#0E0E0E] flex items-center overflow-x-auto">
        {openTabs.map((tab) => {
          const isActive = !activeDocTab && tab.id === activeNode.id;
          return (
            <div
              key={tab.id}
              className={`group flex items-center gap-2 px-3 h-full border-r border-[#202020] text-xs max-w-[200px] shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#090909] text-[#FFFFFF] border-t-2 border-t-[#F5F5F5]'
                  : 'text-[#8A8A8A] hover:text-[#D4D4D4] hover:bg-[#141414]'
              }`}
              onClick={() => {
                setActiveDocTabId(null);
                onSelectTab(tab.id);
              }}
            >
              <span className="truncate">{tab.title}</span>
              {isActive && saveState === 'dirty' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] shrink-0" title="Unsaved edits" />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                className="p-0.5 text-[#666666] hover:text-[#F5F5F5] opacity-70 group-hover:opacity-100"
                title="Close Tab"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {openDocTabs.map((docTab) => {
          const isDocActive = activeDocTab?.id === docTab.id;
          const fmt = docTab.format.toUpperCase();
          const badgeColor =
            fmt === 'PDF'
              ? 'text-[#F43F5E]'
              : fmt === 'XLSX'
                ? 'text-[#10B981]'
                : 'text-[#38BDF8]';
          return (
            <div
              key={`doctab_${docTab.id}`}
              className={`group flex items-center gap-2 px-3 h-full border-r border-[#202020] text-xs max-w-[230px] shrink-0 cursor-pointer ${
                isDocActive
                  ? 'bg-[#090909] text-[#FFFFFF] border-t-2 border-t-[#38BDF8]'
                  : 'bg-[#121212] text-[#8A8A8A] hover:text-[#D4D4D4] hover:bg-[#161616]'
              }`}
              onClick={() => {
                setActiveDocTabId(docTab.id);
                setActiveSheetIdx(0);
              }}
            >
              <span className={`font-mono text-[10px] font-bold shrink-0 ${badgeColor}`}>
                {fmt}
              </span>
              <span className="truncate font-mono text-[11px]">{docTab.filename}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeDocTab(docTab.id);
                }}
                className="p-0.5 text-[#666666] hover:text-[#F5F5F5] opacity-70 group-hover:opacity-100"
                title="Close Document Viewer Tab"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setActiveDocTabId(null);
            onCreateNewNote();
          }}
          title="New Note Tab"
          className="px-2.5 h-full text-[#737373] hover:text-[#F5F5F5] shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeDocTab ? (
        <div className="flex-1 min-h-0 flex flex-col bg-[#090909] overflow-hidden">
          <div className="px-4 py-2 border-b border-[#242424] bg-[#111111] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 text-xs text-[#E5E5E5]">
              <FileText className="w-4 h-4 text-[#38BDF8]" />
              <span className="font-mono font-semibold">{activeDocTab.filename}</span>
              <span className="text-[11px] font-mono text-[#737373]">
                {activeDocTab.format.toUpperCase()} · {activeDocTab.sizeBytes.toLocaleString()} B ·{' '}
                {activeDocTab.encoding}
                {activeDocTab.rowCount !== null ? ` · ${activeDocTab.rowCount} rows` : ''}
                {activeDocTab.malformedCount > 0 ? ` · ${activeDocTab.malformedCount} malformed` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {isSpreadsheetDoc(activeDocTab) && onUpdateDocumentSheets && (
                <button
                  type="button"
                  onClick={() =>
                    editingSheetDocId === activeDocTab.id
                      ? cancelEditingSheets()
                      : startEditingSheets(activeDocTab)
                  }
                  className={`px-2.5 py-1 border text-[11px] flex items-center gap-1.5 ${
                    editingSheetDocId === activeDocTab.id
                      ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                      : 'border-[#2F2F2F] text-[#E5E5E5] hover:border-[#38BDF8]'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" />
                  {editingSheetDocId === activeDocTab.id ? 'Editing Table' : 'Edit Table'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveDocTabId(null);
                  setDocLayoutMode('split');
                }}
                className="px-2.5 py-1 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF] flex items-center gap-1.5 text-[11px]"
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
                Back to Split View (Write + Preview)
              </button>
              {activeDocTab.hasBinaryFile && (
                <>
                  <a
                    href={`/api/documents/${encodeURIComponent(activeDocTab.id)}/raw`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF] flex items-center gap-1 text-[11px]"
                  >
                    <ExternalLink className="w-3 h-3" /> Open Raw File
                  </a>
                  <a
                    href={`/api/documents/${encodeURIComponent(activeDocTab.id)}/raw?download=1`}
                    download={activeDocTab.filename}
                    className="px-2.5 py-1 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF] flex items-center gap-1 text-[11px]"
                  >
                    <Download className="w-3 h-3" /> Download
                  </a>
                </>
              )}
            </div>
          </div>
          {renderDocPreviewSurface(activeDocTab, true)}
        </div>
      ) : (
        <>

      {/* PRIMARY CONTEXTUAL TOOLBAR */}
      <div className="px-3 py-1.5 border-b border-[#222222] bg-[#111111] flex flex-wrap items-center justify-between gap-2 shrink-0 relative z-20">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-mono text-[#737373] mr-1 hidden xl:inline">
            {folderName} / <span className="text-[#BDBDBD]">{activeNode.type}</span>
          </span>

          {viewMode === 'visual' && editor && (
            <>
              {/* GROUP 1: TEXT FORMATTING */}
              <div className="flex items-center gap-0.5 pr-1.5 border-r border-[#262626]">
                <select
                  value={currentHeadingValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'p') editor.chain().focus().setParagraph().run();
                    else if (val === 'h1') editor.chain().focus().toggleHeading({ level: 1 }).run();
                    else if (val === 'h2') editor.chain().focus().toggleHeading({ level: 2 }).run();
                    else if (val === 'h3') editor.chain().focus().toggleHeading({ level: 3 }).run();
                  }}
                  title="Paragraph Style"
                  className="bg-[#181818] border border-[#2A2A2A] px-2 py-1 text-[11px] text-[#E5E5E5] focus:outline-none mr-1"
                >
                  <option value="p">Normal text</option>
                  <option value="h1">Heading 1</option>
                  <option value="h2">Heading 2</option>
                  <option value="h3">Heading 3</option>
                </select>

                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBold().run()}
                  title="Bold (Ctrl+B)"
                  className={`p-1.5 ${
                    editor.isActive('bold')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                  title="Italic (Ctrl+I)"
                  className={`p-1.5 ${
                    editor.isActive('italic')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleUnderline().run()}
                  title="Underline (Ctrl+U)"
                  className={`p-1.5 ${
                    editor.isActive('underline')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <UnderlineIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleStrike().run()}
                  title="Strikethrough"
                  className={`p-1.5 ${
                    editor.isActive('strike')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleCode().run()}
                  title="Inline Code"
                  className={`p-1.5 ${
                    editor.isActive('code')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Code className="w-3.5 h-3.5" />
                </button>

                {/* Text Color Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((p) => (p === 'textColor' ? null : 'textColor'))
                    }
                    title="Text Color"
                    className={`p-1.5 ${
                      activePopover === 'textColor'
                        ? 'bg-[#262626] text-[#FFFFFF]'
                        : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5" />
                  </button>
                  {activePopover === 'textColor' && (
                    <div className="absolute left-0 top-full mt-1 w-44 bg-[#161616] border border-[#333333] p-2 z-50 shadow-2xl">
                      <div className="text-[10px] font-mono text-[#8A8A8A] mb-1.5">TEXT COLOR</div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {TEXT_COLORS.map((c) => (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() => {
                              if (!c.value) editor.chain().focus().unsetColor().run();
                              else editor.chain().focus().setColor(c.value).run();
                              setActivePopover(null);
                            }}
                            title={c.label}
                            className="h-6 border border-[#2D2D2D] flex items-center justify-center text-[11px] hover:border-[#F5F5F5]"
                            style={{ backgroundColor: c.value || '#0A0A0A', color: c.value ? '#050505' : '#E5E5E5' }}
                          >
                            {!c.value ? 'Auto' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Highlight Color Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((p) => (p === 'highlight' ? null : 'highlight'))
                    }
                    title="Highlight Color"
                    className={`p-1.5 ${
                      editor.isActive('highlight') || activePopover === 'highlight'
                        ? 'bg-[#262626] text-[#F59E0B]'
                        : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                  </button>
                  {activePopover === 'highlight' && (
                    <div className="absolute left-0 top-full mt-1 w-44 bg-[#161616] border border-[#333333] p-2 z-50 shadow-2xl">
                      <div className="text-[10px] font-mono text-[#8A8A8A] mb-1.5">HIGHLIGHT</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {HIGHLIGHT_COLORS.map((c) => (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() => {
                              if (!c.value) editor.chain().focus().unsetHighlight().run();
                              else editor.chain().focus().setHighlight({ color: c.value }).run();
                              setActivePopover(null);
                            }}
                            className="px-1.5 py-1 border border-[#2D2D2D] text-[10px] text-[#E5E5E5] hover:border-[#F5F5F5]"
                            style={{ backgroundColor: c.value || '#0A0A0A' }}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* GROUP 2: STRUCTURE */}
              <div className="flex items-center gap-0.5 pr-1.5 border-r border-[#262626]">
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                  title="Bullet List"
                  className={`p-1.5 ${
                    editor.isActive('bulletList')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                  title="Numbered List"
                  className={`p-1.5 ${
                    editor.isActive('orderedList')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleTaskList().run()}
                  title="Interactive Checklist"
                  className={`p-1.5 ${
                    editor.isActive('taskList')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <ListTodo className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                  title="Blockquote"
                  className={`p-1.5 ${
                    editor.isActive('blockquote')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Quote className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleCodeBlock().run()}
                  title="Code Block"
                  className={`p-1.5 ${
                    editor.isActive('codeBlock')
                      ? 'bg-[#F5F5F5] text-[#050505]'
                      : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                </button>

                {/* Interactive Visual Table Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((p) => (p === 'tableGrid' ? null : 'tableGrid'))
                    }
                    title="Insert Table"
                    className={`p-1.5 ${
                      isInTable || activePopover === 'tableGrid'
                        ? 'bg-[#262626] text-[#38BDF8]'
                        : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                    }`}
                  >
                    <TableIcon className="w-3.5 h-3.5" />
                  </button>
                  {activePopover === 'tableGrid' && (
                    <div className="absolute left-0 top-full mt-1 bg-[#161616] border border-[#333333] p-2.5 z-50 shadow-2xl w-44">
                      <div className="text-[11px] font-mono text-[#E5E5E5] mb-2">
                        Insert {hoverTableGrid.rows} × {hoverTableGrid.cols} Table
                      </div>
                      <div className="grid grid-cols-6 gap-1">
                        {Array.from({ length: 36 }).map((_, idx) => {
                          const r = Math.floor(idx / 6) + 1;
                          const c = (idx % 6) + 1;
                          const active = r <= hoverTableGrid.rows && c <= hoverTableGrid.cols;
                          return (
                            <button
                              key={`${r}x${c}`}
                              type="button"
                              onMouseEnter={() => setHoverTableGrid({ rows: r, cols: c })}
                              onClick={() => {
                                editor
                                  .chain()
                                  .focus()
                                  .insertTable({ rows: r, cols: c, withHeaderRow: true })
                                  .run();
                                setActivePopover(null);
                              }}
                              className={`w-5 h-4 border ${
                                active
                                  ? 'bg-[#38BDF8]/35 border-[#38BDF8]'
                                  : 'bg-[#0C0C0C] border-[#2C2C2C]'
                              }`}
                              title={`${r} rows × ${c} columns`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => editor.chain().focus().setHorizontalRule().run()}
                  title="Insert Divider"
                  className="p-1.5 text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* GROUP 3: INSERT */}
              <div className="flex items-center gap-0.5">
                {/* External Link */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={openLinkPopover}
                    title="Insert External Link"
                    className={`p-1.5 ${
                      editor.isActive('link') || activePopover === 'link'
                        ? 'bg-[#262626] text-[#38BDF8]'
                        : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  {activePopover === 'link' && (
                    <div className="absolute left-0 top-full mt-1 w-72 bg-[#161616] border border-[#333333] p-3 z-50 shadow-2xl space-y-2 text-xs">
                      <div className="text-[10px] font-mono text-[#8A8A8A]">INSERT WEB LINK</div>
                      {editor.state.selection.empty && (
                        <input
                          value={linkTextInput}
                          onChange={(e) => setLinkTextInput(e.target.value)}
                          placeholder="Display text (optional)"
                          className="w-full bg-[#0A0A0A] border border-[#2D2D2D] px-2 py-1 text-xs text-[#F5F5F5]"
                        />
                      )}
                      <input
                        autoFocus
                        value={linkUrlInput}
                        onChange={(e) => setLinkUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') applyExternalLink();
                        }}
                        placeholder="https://example.com"
                        className="w-full bg-[#0A0A0A] border border-[#2D2D2D] px-2 py-1 text-xs text-[#F5F5F5]"
                      />
                      {linkError && <div className="text-[11px] text-[#F43F5E]">{linkError}</div>}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        {editor.isActive('link') && (
                          <button
                            type="button"
                            onClick={() => {
                              editor.chain().focus().unsetLink().run();
                              setActivePopover(null);
                            }}
                            className="px-2 py-1 border border-[#333333] text-[#F43F5E] hover:bg-[#1F1F1F] flex items-center gap-1"
                          >
                            <Unlink className="w-3 h-3" /> Remove
                          </button>
                        )}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={() => setActivePopover(null)}
                            className="px-2 py-1 text-[#8A8A8A] hover:text-[#F5F5F5]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={applyExternalLink}
                            className="px-2.5 py-1 bg-[#F5F5F5] text-[#050505] font-semibold"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Image Upload or URL */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setImageError(null);
                      setActivePopover((p) => (p === 'image' ? null : 'image'));
                    }}
                    title="Insert Image"
                    className={`p-1.5 ${
                      activePopover === 'image'
                        ? 'bg-[#262626] text-[#38BDF8]'
                        : 'text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                  {activePopover === 'image' && (
                    <div className="absolute left-0 top-full mt-1 w-72 bg-[#161616] border border-[#333333] p-3 z-50 shadow-2xl space-y-2.5 text-xs">
                      <div className="text-[10px] font-mono text-[#8A8A8A]">INSERT IMAGE</div>
                      <input
                        ref={fileImageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        onChange={handleUploadImageFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileImageInputRef.current?.click()}
                        className="w-full px-2.5 py-1.5 border border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20 font-medium flex items-center justify-center gap-1.5"
                      >
                        <FileUp className="w-3.5 h-3.5" /> Choose Image from Device
                      </button>
                      <div className="border-t border-[#262626] pt-2 space-y-1.5">
                        <input
                          value={imageUrlInput}
                          onChange={(e) => setImageUrlInput(e.target.value)}
                          placeholder="Or paste https:// image URL..."
                          className="w-full bg-[#0A0A0A] border border-[#2D2D2D] px-2 py-1 text-xs text-[#F5F5F5]"
                        />
                        <input
                          value={imageAltInput}
                          onChange={(e) => setImageAltInput(e.target.value)}
                          placeholder="Caption / alt text (optional)"
                          className="w-full bg-[#0A0A0A] border border-[#2D2D2D] px-2 py-1 text-xs text-[#F5F5F5]"
                        />
                      </div>
                      {imageError && <div className="text-[11px] text-[#F43F5E]">{imageError}</div>}
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActivePopover(null)}
                          className="px-2 py-1 text-[#8A8A8A] hover:text-[#F5F5F5]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={applyImageUrl}
                          className="px-2.5 py-1 bg-[#F5F5F5] text-[#050505] font-semibold"
                        >
                          Insert URL
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Attach File */}
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  title="Attach or Import File"
                  className="p-1.5 text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                </button>

                {/* Internal DotMind Reference Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setRefQuery('');
                      setActivePopover((p) => (p === 'dotmindRef' ? null : 'dotmindRef'));
                    }}
                    title="Reference another DotMind Note or Node"
                    className={`px-2 py-1 text-[11px] flex items-center gap-1 ${
                      activePopover === 'dotmindRef' || editor.isActive('dotmindLink')
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                        : 'text-[#38BDF8] hover:bg-[#1E1E1E] border border-transparent'
                    }`}
                  >
                    <Network className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">Link Note</span>
                  </button>
                  {activePopover === 'dotmindRef' && (
                    <div className="absolute left-0 top-full mt-1 w-80 bg-[#161616] border border-[#333333] p-2.5 z-50 shadow-2xl space-y-2 text-xs">
                      <div className="text-[10px] font-mono text-[#8A8A8A]">
                        LINK TO DOTMIND KNOWLEDGE NODE
                      </div>
                      <input
                        autoFocus
                        value={refQuery}
                        onChange={(e) => setRefQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && refQuery.trim()) {
                            applyDotMindReference(
                              filteredRefNodes[0]?.title ?? refQuery.trim(),
                            );
                          }
                        }}
                        placeholder="Search existing notes or type new note title..."
                        className="w-full bg-[#0A0A0A] border border-[#2D2D2D] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
                      />
                      <div className="max-h-52 overflow-y-auto divide-y divide-[#202020]">
                        {filteredRefNodes.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => applyDotMindReference(n.title)}
                            className="w-full px-2 py-1.5 text-left hover:bg-[#222222] flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-[#F5F5F5]">{n.title}</span>
                            <span className="text-[10px] font-mono text-[#737373] shrink-0">
                              {n.type}
                            </span>
                          </button>
                        ))}
                        {refQuery.trim() &&
                          !filteredRefNodes.some(
                            (n) => n.title.toLowerCase() === refQuery.trim().toLowerCase(),
                          ) && (
                            <button
                              type="button"
                              onClick={() => applyDotMindReference(refQuery.trim())}
                              className="w-full px-2 py-2 text-left text-[#F59E0B] hover:bg-[#222222]"
                            >
                              + Link new note &ldquo;{refQuery.trim()}&rdquo;
                            </button>
                          )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Insert Date & Time */}
                <button
                  type="button"
                  onClick={insertCurrentDateTime}
                  title="Insert Date & Time"
                  className="p-1.5 text-[#BDBDBD] hover:text-[#FFFFFF] hover:bg-[#1E1E1E]"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* RIGHT CONTROLS: Undo/Redo, Templates, Find, Visual|Source|Preview, Save */}
        <div className="flex items-center gap-1.5">
          {viewMode !== 'preview' && (
            <>
              <button
                type="button"
                disabled={
                  viewMode === 'source'
                    ? sourceUndoStack.length <= 1
                    : !editor?.can().undo()
                }
                onClick={handleUndo}
                title="Undo"
                className="p-1 text-[#A3A3A3] hover:text-[#F5F5F5] disabled:opacity-30"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={
                  viewMode === 'source'
                    ? sourceRedoStack.length === 0
                    : !editor?.can().redo()
                }
                onClick={handleRedo}
                title="Redo"
                className="p-1 text-[#A3A3A3] hover:text-[#F5F5F5] disabled:opacity-30"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              {/* Templates Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setActivePopover((p) => (p === 'templates' ? null : 'templates'))
                  }
                  className="px-2 py-1 border border-[#2A2A2A] bg-[#161616] hover:bg-[#222222] text-[11px] text-[#D4D4D4] flex items-center gap-1"
                  title="Insert Template"
                >
                  <LayoutTemplate className="w-3 h-3" />
                  <span className="hidden md:inline">Templates</span>
                </button>
                {activePopover === 'templates' && (
                  <div className="absolute right-0 top-full mt-1 w-56 bg-[#181818] border border-[#333333] z-50 shadow-2xl py-1">
                    {NOTE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => insertTemplate(tpl.content)}
                        className="w-full px-3 py-1.5 text-left text-xs text-[#E5E5E5] hover:bg-[#252525]"
                      >
                        <div className="font-medium">{tpl.name}</div>
                        <div className="text-[10px] font-mono text-[#737373]">{tpl.type}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowFind((v) => !v)}
                title="Find & Replace (Ctrl+F)"
                className={`p-1 border border-[#2A2A2A] ${
                  showFind
                    ? 'bg-[#F5F5F5] text-[#050505]'
                    : 'bg-[#161616] text-[#BDBDBD] hover:text-[#F5F5F5]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {/* Visual / Source / Preview Mode Switcher */}
          <div className="flex items-center border border-[#2A2A2A] bg-[#0B0B0B] text-[11px]">
            {(
              [
                { id: 'visual', label: 'Visual', icon: PenLine },
                { id: 'source', label: 'Markdown', icon: FileCode2 },
                { id: 'preview', label: 'Preview', icon: Eye },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSwitchMode(m.id)}
                  className={`px-2 py-1 flex items-center gap-1 ${
                    viewMode === m.id
                      ? 'bg-[#F5F5F5] text-[#050505] font-semibold'
                      : 'text-[#9E9E9E] hover:text-[#F5F5F5]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{m.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              if (viewMode === 'source') {
                const parsed = markdownToTiptapDoc(draftMarkdown);
                flushSave(activeNode.id, draftTitle, draftMarkdown, parsed);
              } else if (editor) {
                const json = editor.getJSON();
                flushSave(activeNode.id, draftTitle, tiptapDocToMarkdown(json), json);
              }
            }}
            className={`px-2.5 py-1 border text-[11px] font-mono flex items-center gap-1 ${
              saveState === 'saved'
                ? 'border-[#262626] text-[#10B981]'
                : 'border-[#F59E0B] bg-[#F59E0B]/10 text-[#F59E0B]'
            }`}
            title="Save Document (Ctrl+S)"
          >
            {saveState === 'saved' ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
            {saveState === 'saving' ? 'Saving...' : saveState === 'dirty' ? 'Save' : 'Saved'}
          </button>
        </div>
      </div>

      {/* CONTEXTUAL TABLE BAR (Appears automatically whenever cursor is inside a table) */}
      {viewMode === 'visual' && editor && isInTable && (
        <div className="px-4 py-1 border-b border-[#242424] bg-[#0D1318] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="font-mono text-[10px] text-[#38BDF8] mr-1.5 flex items-center gap-1">
              <TableIcon className="w-3 h-3" /> TABLE
            </span>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowBefore().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#E5E5E5] hover:bg-[#1C2A34] flex items-center gap-1"
            >
              <Rows className="w-3 h-3" /> + Row Above
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#E5E5E5] hover:bg-[#1C2A34]"
            >
              + Row Below
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#F59E0B] hover:bg-[#1C2A34]"
            >
              Del Row
            </button>
            <span className="mx-1 text-[#2A3944]">|</span>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnBefore().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#E5E5E5] hover:bg-[#1C2A34] flex items-center gap-1"
            >
              <Columns className="w-3 h-3" /> + Col Left
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#E5E5E5] hover:bg-[#1C2A34]"
            >
              + Col Right
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#F59E0B] hover:bg-[#1C2A34]"
            >
              Del Col
            </button>
            <span className="mx-1 text-[#2A3944]">|</span>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleHeaderRow().run()}
              className="px-2 py-0.5 border border-[#26323B] bg-[#131D24] text-[#BDBDBD] hover:bg-[#1C2A34]"
            >
              Header Row
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="px-2 py-0.5 border border-[#3B2024] bg-[#241216] text-[#F43F5E] hover:bg-[#34181E] flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Delete Table
            </button>
          </div>
          <span className="font-mono text-[10px] text-[#6B8090] hidden xl:inline">
            Drag column edges to resize · Tab / Shift+Tab between cells
          </span>
        </div>
      )}

      {/* FIND & REPLACE BAR */}
      {showFind && (
        <div className="px-4 py-2 border-b border-[#242424] bg-[#141414] flex flex-wrap items-center gap-2 text-xs shrink-0">
          <input
            autoFocus
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleFindNext();
            }}
            placeholder="Find..."
            className="w-44 bg-[#090909] border border-[#2E2E2E] px-2.5 py-1 text-xs text-[#F5F5F5]"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="w-44 bg-[#090909] border border-[#2E2E2E] px-2.5 py-1 text-xs text-[#F5F5F5]"
          />
          <button
            type="button"
            onClick={handleFindNext}
            className="px-2.5 py-1 border border-[#333333] bg-[#1C1C1C] text-[#F5F5F5]"
          >
            Find Next
          </button>
          <button
            type="button"
            onClick={handleReplaceOne}
            className="px-2.5 py-1 border border-[#333333] bg-[#1C1C1C] text-[#F5F5F5] flex items-center gap-1"
          >
            <Replace className="w-3 h-3" /> Replace
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-2.5 py-1 border border-[#333333] bg-[#1C1C1C] text-[#F5F5F5]"
          >
            Replace All
          </button>
          {findStatus && <span className="font-mono text-[11px] text-[#38BDF8]">{findStatus}</span>}
          <button
            type="button"
            onClick={() => setShowFind(false)}
            className="ml-auto p-1 text-[#737373] hover:text-[#F5F5F5]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ATTACHED DOCUMENT BAR (Layout Switcher: Split View / Open in Dedicated Tab / Banner) */}
      {attachedDoc && (
        <div className="border-b border-[#242424] bg-[#101010] px-4 py-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#D4D4D4]">
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#A78BFA]" />
              <span className="font-mono font-medium">{attachedDoc.filename}</span>
              <span className="text-[#737373] font-mono text-[11px]">
                {attachedDoc.format.toUpperCase()} · {attachedDoc.sizeBytes.toLocaleString()} B ·{' '}
                {attachedDoc.encoding}
                {attachedDoc.rowCount !== null ? ` · ${attachedDoc.rowCount} rows` : ''}
                {attachedDoc.malformedCount > 0 ? ` · ${attachedDoc.malformedCount} malformed` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {isSpreadsheetDoc(attachedDoc) && onUpdateDocumentSheets && (
                <button
                  type="button"
                  onClick={() =>
                    editingSheetDocId === attachedDoc.id
                      ? cancelEditingSheets()
                      : startEditingSheets(attachedDoc)
                  }
                  className={`px-2 py-0.5 border text-[11px] flex items-center gap-1 ${
                    editingSheetDocId === attachedDoc.id
                      ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                      : 'border-[#2F2F2F] text-[#E5E5E5] hover:border-[#10B981] hover:text-[#10B981]'
                  }`}
                  title="Edit imported CSV/TSV/XLSX table cells, rows, and columns"
                >
                  <TableIcon className="w-3 h-3" />{' '}
                  {editingSheetDocId === attachedDoc.id ? 'Editing Table' : 'Edit Table'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDocLayoutMode('split')}
                className={`px-2 py-0.5 border text-[11px] flex items-center gap-1 ${
                  docLayoutMode === 'split'
                    ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8]'
                    : 'border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF]'
                }`}
                title="Split View: Write on the left, view file on the right"
              >
                <SplitSquareHorizontal className="w-3 h-3" /> Split View
              </button>
              <button
                type="button"
                onClick={() => openDocInDedicatedTab(attachedDoc)}
                className="px-2 py-0.5 border border-[#2F2F2F] text-[#E5E5E5] hover:border-[#F5F5F5] hover:text-[#FFFFFF] text-[11px] flex items-center gap-1"
                title="Open file in a dedicated full-screen tab"
              >
                <FileText className="w-3 h-3 text-[#38BDF8]" /> Open in Tab
              </button>
              <button
                type="button"
                onClick={() => setDocLayoutMode((m) => (m === 'banner' ? 'hidden' : 'banner'))}
                className={`px-2 py-0.5 border text-[11px] ${
                  docLayoutMode === 'banner'
                    ? 'border-[#F5F5F5] text-[#FFFFFF]'
                    : 'border-[#2F2F2F] text-[#8A8A8A] hover:text-[#F5F5F5]'
                }`}
              >
                {docLayoutMode === 'banner' ? 'Hide Inline' : 'Inline Preview'}
              </button>
              {attachedDoc.format.toUpperCase() === 'CSV' && (
                <button
                  type="button"
                  onClick={handleExportCsvWorkbook}
                  className="px-2 py-0.5 border border-[#38BDF8]/40 text-[#38BDF8] text-[11px] flex items-center gap-1 hover:bg-[#38BDF8]/10"
                >
                  <Download className="w-3 h-3" /> Export .xls
                </button>
              )}
              {attachedDoc.hasBinaryFile && (
                <>
                  <a
                    href={`/api/documents/${encodeURIComponent(attachedDoc.id)}/raw`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open raw file in external browser tab"
                    className="px-2 py-0.5 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF] text-[11px] flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" /> New Tab
                  </a>
                  <a
                    href={`/api/documents/${encodeURIComponent(attachedDoc.id)}/raw?download=1`}
                    download={attachedDoc.filename}
                    className="px-2 py-0.5 border border-[#2F2F2F] text-[#BDBDBD] hover:text-[#FFFFFF] text-[11px] flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Download
                  </a>
                </>
              )}
            </div>
          </div>

          {docLayoutMode === 'banner' && (
            <div className="mt-2.5">{renderDocPreviewSurface(attachedDoc, false)}</div>
          )}
        </div>
      )}

      {/* WORKSPACE BODY (Single Column OR Split View: Left Write / Right Document Viewer) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-[300px] flex flex-col min-h-0 overflow-hidden">
          {/* TITLE HEADER */}
          <div className="px-8 pt-5 pb-2 border-b border-[#191919] shrink-0">
            <div className="max-w-3xl mx-auto">
              <input
                value={draftTitle}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setDraftTitle(nextTitle);
                  const json =
                    viewMode === 'source'
                      ? markdownToTiptapDoc(draftMarkdown)
                      : editor?.getJSON() ?? null;
                  scheduleAutoSave(activeNode.id, nextTitle, draftMarkdown, json);
                }}
                placeholder="Untitled Document"
                className="w-full bg-transparent font-display text-2xl font-bold text-[#FFFFFF] placeholder-[#525252] focus:outline-none select-text"
              />
            </div>
          </div>

          {/* MAIN WRITING CANVAS (Visual Default / Preview / Optional Markdown Source) */}
          {viewMode === 'source' ? (
            <div className="flex-1 min-h-0 relative flex flex-col">
              <textarea
                ref={sourceTextareaRef}
                value={draftMarkdown}
                onChange={(e) => {
                  const val = e.target.value;
                  updateSourceWithHistory(val);
                  detectWikilinkTrigger(val, e.target.selectionStart);
                }}
                onKeyDown={(e) => {
                  if (wikiSuggest && wikiCandidates.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setWikiSelectedIdx((i) => (i + 1) % wikiCandidates.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setWikiSelectedIdx(
                        (i) => (i - 1 + wikiCandidates.length) % wikiCandidates.length,
                      );
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      insertSourceWikilink(wikiCandidates[wikiSelectedIdx].title);
                      return;
                    }
                    if (e.key === 'Escape') {
                      setWikiSuggest(null);
                    }
                  }
                }}
                placeholder="Raw Markdown source view..."
                className="flex-1 w-full bg-[#070707] px-8 py-5 font-mono text-[13px] leading-relaxed text-[#E8E8E8] placeholder-[#525252] resize-none focus:outline-none select-text"
              />

              {wikiSuggest && (
                <div className="absolute left-8 bottom-3 w-80 bg-[#171717] border border-[#3B3B3B] shadow-2xl z-30">
                  <div className="px-3 py-1 border-b border-[#262626] text-[10px] font-mono text-[#8A8A8A] flex items-center justify-between">
                    <span>Link Note: [[{wikiSuggest.query || '...'}]]</span>
                    <button
                      type="button"
                      onClick={() => setWikiSuggest(null)}
                      className="text-[#BDBDBD] hover:text-[#F5F5F5]"
                    >
                      Esc
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    {wikiCandidates.length === 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          insertSourceWikilink(wikiSuggest.query.trim() || 'New Linked Note')
                        }
                        className="w-full px-3 py-2 text-left text-xs text-[#F59E0B] hover:bg-[#222222]"
                      >
                        Insert new note link: [[{wikiSuggest.query.trim() || 'New Note'}]]
                      </button>
                    ) : (
                      wikiCandidates.map((cand, idx) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => insertSourceWikilink(cand.title)}
                          className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 ${
                            idx === wikiSelectedIdx
                              ? 'bg-[#262626] text-[#FFFFFF]'
                              : 'text-[#D4D4D4] hover:bg-[#1F1F1F]'
                          }`}
                        >
                          <span className="truncate">{cand.title}</span>
                          <span className="font-mono text-[10px] text-[#737373] shrink-0">
                            {cand.type}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              ref={surfaceRef}
              className="flex-1 min-h-0 overflow-y-auto px-8 py-6 relative bg-[#090909]"
              onClick={() => {
                if (activePopover) setActivePopover(null);
              }}
            >
              {/* Floating Selection Formatting Bubble Toolbar */}
              {viewMode === 'visual' && editor && bubbleCoords && (
                <div
                  style={{ top: bubbleCoords.top, left: bubbleCoords.left }}
                  onMouseDown={(e) => e.preventDefault()}
                  className="absolute z-40 bg-[#171717] border border-[#383838] shadow-2xl px-1.5 py-1 flex items-center gap-0.5"
                >
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleBold().run()}
                    className={`p-1 ${
                      editor.isActive('bold')
                        ? 'bg-[#F5F5F5] text-[#050505]'
                        : 'text-[#D4D4D4] hover:text-[#FFFFFF]'
                    }`}
                    title="Bold"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                    className={`p-1 ${
                      editor.isActive('italic')
                        ? 'bg-[#F5F5F5] text-[#050505]'
                        : 'text-[#D4D4D4] hover:text-[#FFFFFF]'
                    }`}
                    title="Italic"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                    className={`p-1 ${
                      editor.isActive('underline')
                        ? 'bg-[#F5F5F5] text-[#050505]'
                        : 'text-[#D4D4D4] hover:text-[#FFFFFF]'
                    }`}
                    title="Underline"
                  >
                    <UnderlineIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor
                        .chain()
                        .focus()
                        .toggleHighlight({ color: 'rgba(245, 158, 11, 0.30)' })
                        .run()
                    }
                    className={`p-1 ${
                      editor.isActive('highlight')
                        ? 'bg-[#F59E0B] text-[#050505]'
                        : 'text-[#D4D4D4] hover:text-[#FFFFFF]'
                    }`}
                    title="Highlight"
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleCode().run()}
                    className={`p-1 ${
                      editor.isActive('code')
                        ? 'bg-[#F5F5F5] text-[#050505]'
                        : 'text-[#D4D4D4] hover:text-[#FFFFFF]'
                    }`}
                    title="Code"
                  >
                    <Code className="w-3.5 h-3.5" />
                  </button>
                  <span className="mx-0.5 text-[#333333]">|</span>
                  <button
                    type="button"
                    onClick={openLinkPopover}
                    className="p-1 text-[#38BDF8] hover:bg-[#252525]"
                    title="Add Web Link"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sel = editor.state.doc.textBetween(
                        editor.state.selection.from,
                        editor.state.selection.to,
                        ' ',
                      );
                      setRefQuery(sel);
                      setActivePopover('dotmindRef');
                    }}
                    className="px-1.5 py-0.5 text-[11px] text-[#38BDF8] hover:bg-[#252525] flex items-center gap-1"
                    title="Link selected text to a DotMind Note"
                  >
                    <Network className="w-3 h-3" /> Link Note
                  </button>
                </div>
              )}

              {/* Clicked Link / DotMind Reference Quick Open Bar */}
              {clickedRefAction && (
                <div
                  style={{ top: clickedRefAction.top, left: clickedRefAction.left }}
                  className="absolute z-40 bg-[#161616] border border-[#38BDF8]/50 shadow-2xl px-2.5 py-1.5 flex items-center gap-2 text-xs"
                >
                  {clickedRefAction.kind === 'dotmind' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenWikilink(clickedRefAction.target);
                          setClickedRefAction(null);
                        }}
                        className="text-[#38BDF8] hover:underline font-medium flex items-center gap-1"
                      >
                        <Network className="w-3 h-3" /> Open &ldquo;{clickedRefAction.target}&rdquo;
                      </button>
                      {viewMode === 'visual' && editor && (
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().unsetDotMindLink().run();
                            setClickedRefAction(null);
                          }}
                          className="text-[#8A8A8A] hover:text-[#F43F5E]"
                          title="Remove reference link"
                        >
                          <Unlink className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <a
                        href={clickedRefAction.target}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#38BDF8] hover:underline truncate max-w-[200px] flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" /> {clickedRefAction.target}
                      </a>
                      {viewMode === 'visual' && editor && (
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().unsetLink().run();
                            setClickedRefAction(null);
                          }}
                          className="text-[#8A8A8A] hover:text-[#F43F5E]"
                          title="Remove web link"
                        >
                          <Unlink className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setClickedRefAction(null)}
                    className="text-[#666666] hover:text-[#F5F5F5]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div className="max-w-3xl mx-auto pb-24">
                <EditorContent editor={editor} />
              </div>
            </div>
          )}

          {/* STATUS FOOTER */}
          <footer className="h-7 shrink-0 border-t border-[#202020] bg-[#0D0D0D] px-4 flex items-center justify-between text-[11px] font-mono text-[#737373]">
            <div className="flex items-center gap-4">
              <span>{stats.words} words</span>
              <span>{stats.chars} chars</span>
              <span>~{stats.readMin} min read</span>
              <span>{stats.linkCount} linked notes</span>
            </div>
            <div>Updated {activeNode.updatedAt.slice(0, 16).replace('T', ' ')}</div>
          </footer>
        </div>

        {/* RIGHT SPLIT PANE (Full-Height PDF / Spreadsheet / Document Viewer) */}
        {attachedDoc && docLayoutMode === 'split' && (
          <div className="w-[52%] min-w-[360px] max-w-[65%] border-l border-[#262626] bg-[#0A0A0A] flex flex-col min-h-0 overflow-hidden">
            <div className="px-3 py-1.5 border-b border-[#222222] bg-[#121212] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-1.5 py-0.5 bg-[#1D1D1D] border border-[#333333] font-mono text-[10px] text-[#38BDF8] shrink-0">
                  {attachedDoc.format.toUpperCase()}
                </span>
                <span className="font-mono text-[11px] text-[#E5E5E5] truncate">
                  {attachedDoc.filename}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isSpreadsheetDoc(attachedDoc) && onUpdateDocumentSheets && (
                  <button
                    type="button"
                    onClick={() =>
                      editingSheetDocId === attachedDoc.id
                        ? cancelEditingSheets()
                        : startEditingSheets(attachedDoc)
                    }
                    className={`px-2 py-0.5 border text-[10px] ${
                      editingSheetDocId === attachedDoc.id
                        ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                        : 'border-[#2E2E2E] text-[#E5E5E5] hover:border-[#10B981] hover:text-[#10B981]'
                    }`}
                    title="Edit Table"
                  >
                    {editingSheetDocId === attachedDoc.id ? 'Editing' : 'Edit Table'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openDocInDedicatedTab(attachedDoc)}
                  className="px-2 py-0.5 border border-[#2E2E2E] text-[10px] text-[#E5E5E5] hover:border-[#38BDF8] hover:text-[#38BDF8]"
                  title="Expand into a dedicated tab"
                >
                  Open in Tab
                </button>
                <button
                  type="button"
                  onClick={() => setDocLayoutMode('hidden')}
                  className="p-0.5 text-[#737373] hover:text-[#FFFFFF]"
                  title="Hide Split Viewer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {renderDocPreviewSurface(attachedDoc, true)}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
