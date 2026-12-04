import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, LocateFixed, Search, ZoomIn, ZoomOut } from 'lucide-react';
import {
  BRAIN_REGIONS,
  type KnowledgeNode,
  type ProjectUniverse,
  type RelationshipEdge,
} from '../shared/types.ts';

interface KnowledgeGraph2DProps {
  nodes: KnowledgeNode[];
  relationships: RelationshipEdge[];
  projects: ProjectUniverse[];
  selectedNodeId: string | null;
  activeProjectId: string | 'all';
  onSelectNode: (nodeId: string) => void;
  onOpenInEditor: (nodeId: string) => void;
}

interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  degree: number;
  node: KnowledgeNode;
}

export function KnowledgeGraph2D({
  nodes,
  relationships,
  projects,
  selectedNodeId,
  activeProjectId,
  onSelectNode,
  onOpenInEditor,
}: KnowledgeGraph2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showEdgeLabels, setShowEdgeLabels] = useState(true);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const cameraRef = useRef({ x: 0, y: 0, zoom: 1 });
  const simNodesRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{
    kind: 'none' | 'pan' | 'node';
    nodeId?: string;
    startX: number;
    startY: number;
    camStartX: number;
    camStartY: number;
    moved: boolean;
  }>({
    kind: 'none',
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
    moved: false,
  });

  const visibleNodes = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return nodes.filter((n) => {
      if (activeProjectId !== 'all' && !n.projectIds.includes(activeProjectId)) return false;
      if (typeFilter !== 'all' && n.type !== typeFilter) return false;
      if (q && !n.title.toLowerCase().includes(q) && !n.tags.some((t) => t.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [nodes, activeProjectId, typeFilter, filterQuery]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      relationships.filter(
        (r) => visibleNodeIds.has(r.sourceId) && visibleNodeIds.has(r.targetId),
      ),
    [relationships, visibleNodeIds],
  );

  const nodeTypes = useMemo(() => Array.from(new Set(nodes.map((n) => n.type))).sort(), [nodes]);

  // Initialize / sync simulation nodes when visibleNodes change
  useEffect(() => {
    const prevMap = new Map(simNodesRef.current.map((s) => [s.id, s]));
    const degMap = new Map<string, number>();
    for (const e of visibleEdges) {
      degMap.set(e.sourceId, (degMap.get(e.sourceId) ?? 0) + 1);
      degMap.set(e.targetId, (degMap.get(e.targetId) ?? 0) + 1);
    }

    const total = Math.max(1, visibleNodes.length);
    simNodesRef.current = visibleNodes.map((n, i) => {
      const prev = prevMap.get(n.id);
      if (prev) {
        return { ...prev, node: n, degree: degMap.get(n.id) ?? 0 };
      }
      const angle = (i / total) * Math.PI * 2;
      const radius = 140 + (i % 5) * 48;
      return {
        id: n.id,
        x: Math.cos(angle) * radius + n.position[0] * 45,
        y: Math.sin(angle) * radius + n.position[2] * 45,
        vx: 0,
        vy: 0,
        degree: degMap.get(n.id) ?? 0,
        node: n,
      };
    });
  }, [visibleNodes, visibleEdges]);

  // Force simulation + Canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = container.clientWidth;
      const h = container.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let raf = 0;
    const step = () => {
      const sim = simNodesRef.current;
      const map = new Map<string, SimNode>();
      for (const s of sim) map.set(s.id, s);

      // Gentle pairwise repulsion + center gravity
      for (let i = 0; i < sim.length; i++) {
        const a = sim[i];
        if (dragRef.current.kind === 'node' && dragRef.current.nodeId === a.id) continue;

        a.vx += -a.x * 0.0018;
        a.vy += -a.y * 0.0018;

        for (let j = i + 1; j < sim.length; j++) {
          const b = sim[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy + 25;
          const force = 1900 / distSq;
          const dist = Math.sqrt(distSq);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }
      }

      // Spring attraction along edges
      for (const edge of visibleEdges) {
        const a = map.get(edge.sourceId);
        const b = map.get(edge.targetId);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const targetLen = 135;
        const pull = (dist - targetLen) * 0.012;
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        if (!(dragRef.current.kind === 'node' && dragRef.current.nodeId === a.id)) {
          a.vx += fx;
          a.vy += fy;
        }
        if (!(dragRef.current.kind === 'node' && dragRef.current.nodeId === b.id)) {
          b.vx -= fx;
          b.vy -= fy;
        }
      }

      for (const s of sim) {
        if (dragRef.current.kind === 'node' && dragRef.current.nodeId === s.id) {
          s.vx = 0;
          s.vy = 0;
        } else {
          s.vx *= 0.84;
          s.vy *= 0.84;
          s.x += s.vx;
          s.y += s.vy;
        }
      }

      // Draw
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = container.clientWidth;
        const h = container.clientHeight;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#050505';
        ctx.fillRect(0, 0, w, h);

        const cam = cameraRef.current;
        ctx.translate(w / 2 + cam.x, h / 2 + cam.y);
        ctx.scale(cam.zoom, cam.zoom);

        const focusId = hoveredNodeId ?? selectedNodeId;
        const connectedToFocus = new Set<string>();
        if (focusId) {
          connectedToFocus.add(focusId);
          for (const e of visibleEdges) {
            if (e.sourceId === focusId) connectedToFocus.add(e.targetId);
            if (e.targetId === focusId) connectedToFocus.add(e.sourceId);
          }
        }

        // Edges
        for (const edge of visibleEdges) {
          const a = map.get(edge.sourceId);
          const b = map.get(edge.targetId);
          if (!a || !b) continue;
          const touchesFocus = focusId ? edge.sourceId === focusId || edge.targetId === focusId : true;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          if (edge.type === 'Contradicts') {
            ctx.strokeStyle = touchesFocus ? 'rgba(244,63,94,0.85)' : 'rgba(244,63,94,0.22)';
          } else if (edge.verificationStatus === 'suggested') {
            ctx.strokeStyle = touchesFocus ? 'rgba(245,158,11,0.75)' : 'rgba(245,158,11,0.18)';
          } else {
            ctx.strokeStyle = touchesFocus ? 'rgba(220,220,220,0.65)' : 'rgba(130,130,130,0.16)';
          }
          ctx.lineWidth = touchesFocus ? 1.3 / cam.zoom : 0.8 / cam.zoom;
          ctx.stroke();

          if (showEdgeLabels && cam.zoom > 0.72 && (touchesFocus || !focusId)) {
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            ctx.font = `${10 / Math.max(0.8, cam.zoom)}px "JetBrains Mono", monospace`;
            ctx.fillStyle = touchesFocus ? 'rgba(210,210,210,0.85)' : 'rgba(130,130,130,0.45)';
            ctx.textAlign = 'center';
            ctx.fillText(edge.type, mx, my - 3);
          }
        }

        // Nodes
        for (const s of sim) {
          const isSelected = s.id === selectedNodeId;
          const isHovered = s.id === hoveredNodeId;
          const isConnected = !focusId || connectedToFocus.has(s.id);
          const r = 4.5 + Math.min(6, s.degree * 0.9);
          const regColor =
            BRAIN_REGIONS.find((reg) => reg.id === s.node.region)?.color ?? '#F5F5F5';

          ctx.globalAlpha = isConnected ? 1 : 0.22;

          if (isSelected || isHovered) {
            ctx.beginPath();
            ctx.arc(s.x, s.y, r + 5, 0, Math.PI * 2);
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
          ctx.fillStyle = isSelected ? '#FFFFFF' : regColor;
          ctx.fill();

          if (cam.zoom > 0.55 || isSelected || isHovered) {
            ctx.font = `${isSelected ? '600 ' : ''}11px "DM Sans", sans-serif`;
            ctx.fillStyle = isSelected ? '#FFFFFF' : '#D4D4D4';
            ctx.textAlign = 'center';
            const label =
              s.node.title.length > 30 ? `${s.node.title.slice(0, 28)}…` : s.node.title;
            ctx.fillText(label, s.x, s.y + r + 13);
          }
          ctx.globalAlpha = 1;
        }

        ctx.restore();
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [visibleEdges, selectedNodeId, hoveredNodeId, showEdgeLabels]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const cam = cameraRef.current;
    return {
      x: (clientX - rect.left - rect.width / 2 - cam.x) / cam.zoom,
      y: (clientY - rect.top - rect.height / 2 - cam.y) / cam.zoom,
    };
  };

  const findHitNode = (wx: number, wy: number): SimNode | null => {
    for (let i = simNodesRef.current.length - 1; i >= 0; i--) {
      const s = simNodesRef.current[i];
      const r = 7 + Math.min(6, s.degree * 0.9);
      if (Math.hypot(s.x - wx, s.y - wy) <= r + 4) return s;
    }
    return null;
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  return (
    <div className="w-full h-full flex flex-col bg-[#050505] overflow-hidden">
      {/* Graph Filter Bar */}
      <div className="px-4 py-2 border-b border-[#222222] bg-[#101010] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-[#2A2A2A] bg-[#080808] px-2.5 py-1">
            <Search className="w-3.5 h-3.5 text-[#737373] mr-1.5" />
            <input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter graph nodes..."
              className="bg-transparent text-xs text-[#F5F5F5] focus:outline-none w-44"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-[#080808] border border-[#2A2A2A] px-2.5 py-1 text-xs text-[#E5E5E5]"
          >
            <option value="all">All Types ({nodes.length})</option>
            {nodeTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-[#BDBDBD] cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={showEdgeLabels}
              onChange={(e) => setShowEdgeLabels(e.target.checked)}
              className="accent-[#F5F5F5]"
            />
            Edge Labels
          </label>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className="font-mono text-[11px] text-[#737373] mr-2">
            {visibleNodes.length} nodes · {visibleEdges.length} edges
          </span>
          <button
            type="button"
            onClick={() => {
              cameraRef.current.zoom = Math.min(2.6, cameraRef.current.zoom * 1.2);
            }}
            className="p-1.5 border border-[#2A2A2A] bg-[#151515] text-[#D4D4D4] hover:text-[#FFFFFF]"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              cameraRef.current.zoom = Math.max(0.35, cameraRef.current.zoom / 1.2);
            }}
            className="p-1.5 border border-[#2A2A2A] bg-[#151515] text-[#D4D4D4] hover:text-[#FFFFFF]"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              cameraRef.current = { x: 0, y: 0, zoom: 1 };
            }}
            className="p-1.5 border border-[#2A2A2A] bg-[#151515] text-[#D4D4D4] hover:text-[#FFFFFF]"
            title="Center Graph"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div ref={containerRef} className="flex-1 relative min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          onWheel={(e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.1 : 0.9;
            cameraRef.current.zoom = Math.max(0.3, Math.min(3, cameraRef.current.zoom * factor));
          }}
          onPointerDown={(e) => {
            const world = screenToWorld(e.clientX, e.clientY);
            const hit = findHitNode(world.x, world.y);
            if (hit) {
              dragRef.current = {
                kind: 'node',
                nodeId: hit.id,
                startX: e.clientX,
                startY: e.clientY,
                camStartX: cameraRef.current.x,
                camStartY: cameraRef.current.y,
                moved: false,
              };
            } else {
              dragRef.current = {
                kind: 'pan',
                startX: e.clientX,
                startY: e.clientY,
                camStartX: cameraRef.current.x,
                camStartY: cameraRef.current.y,
                moved: false,
              };
            }
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (d.kind === 'pan') {
              const dx = e.clientX - d.startX;
              const dy = e.clientY - d.startY;
              if (Math.hypot(dx, dy) > 4) d.moved = true;
              cameraRef.current.x = d.camStartX + dx;
              cameraRef.current.y = d.camStartY + dy;
              return;
            }
            if (d.kind === 'node' && d.nodeId) {
              const dx = e.clientX - d.startX;
              const dy = e.clientY - d.startY;
              if (Math.hypot(dx, dy) > 4) d.moved = true;
              const world = screenToWorld(e.clientX, e.clientY);
              const target = simNodesRef.current.find((s) => s.id === d.nodeId);
              if (target) {
                target.x = world.x;
                target.y = world.y;
              }
              return;
            }
            const world = screenToWorld(e.clientX, e.clientY);
            const hit = findHitNode(world.x, world.y);
            setHoveredNodeId(hit?.id ?? null);
          }}
          onPointerUp={() => {
            const d = dragRef.current;
            if (d.kind === 'node' && d.nodeId && !d.moved) {
              onSelectNode(d.nodeId);
            }
            dragRef.current.kind = 'none';
          }}
          onDoubleClick={(e) => {
            const world = screenToWorld(e.clientX, e.clientY);
            const hit = findHitNode(world.x, world.y);
            if (hit) onOpenInEditor(hit.id);
          }}
          className="block w-full h-full cursor-grab active:cursor-grabbing"
        />

        {/* Selected Node Action Card */}
        {selectedNode && (
          <div className="absolute bottom-4 left-4 bg-[#121212] border border-[#2C2C2C] px-3.5 py-2.5 max-w-sm space-y-1.5">
            <div className="text-[10px] font-mono text-[#8A8A8A]">
              {selectedNode.type} · {selectedNode.region}
              {activeProjectId !== 'all'
                ? ` · ${projects.find((p) => p.id === activeProjectId)?.name ?? ''}`
                : ''}
            </div>
            <div className="text-xs font-semibold text-[#F5F5F5]">{selectedNode.title}</div>
            <button
              type="button"
              onClick={() => onOpenInEditor(selectedNode.id)}
              className="inline-flex items-center gap-1.5 text-[11px] text-[#38BDF8] hover:underline"
            >
              <ExternalLink className="w-3 h-3" /> Open in Workspace Editor
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
