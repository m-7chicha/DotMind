import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import {
  BRAIN_REGIONS,
  isSystemDocNode,
  type BrainRegionId,
  type KnowledgeNode,
  type RelationshipEdge,
} from '../shared/types.ts';
import {
  buildCorticalReferenceShellPositions,
  createStarSpriteTexture,
  getRegionColorHex,
} from '../brain/anatomicalGeometry.ts';

interface NeuralBrainCanvasProps {
  nodes: KnowledgeNode[];
  relationships: RelationshipEdge[];
  selectedNodeId: string | null;
  activeRegion: BrainRegionId | 'all';
  activeProjectId: string | 'all';
  activeMemory: string;
  highlightedNodeIds: Set<string>;
  explodeFactor: number;
  replayCutoffIso: string | null;
  colorByRegion?: boolean;
  showGuideContour?: boolean;
  ambientMode?: boolean;
  cameraResetSignal: number;
  onSelectNode: (nodeId: string | null) => void;
  onHoverNode?: (node: KnowledgeNode | null, screenPos: { x: number; y: number } | null) => void;
}

const _vec3 = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _colorB = new THREE.Color();
const _pointer = new THREE.Vector2();

const CORTICAL_REGIONS = new Set<BrainRegionId>([
  'prefrontal',
  'parietal',
  'temporal',
  'occipital',
]);

export function NeuralBrainCanvas({
  nodes,
  relationships,
  selectedNodeId,
  activeRegion,
  activeProjectId,
  activeMemory,
  highlightedNodeIds,
  explodeFactor,
  replayCutoffIso,
  colorByRegion = true,
  showGuideContour = true,
  ambientMode = false,
  cameraResetSignal,
  onSelectNode,
  onHoverNode,
}: NeuralBrainCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef({
    nodes,
    relationships,
    selectedNodeId,
    activeRegion,
    activeProjectId,
    activeMemory,
    highlightedNodeIds,
    explodeFactor,
    replayCutoffIso,
    colorByRegion,
    showGuideContour,
    ambientMode,
    onSelectNode,
    onHoverNode,
  });
  propsRef.current = {
    nodes,
    relationships,
    selectedNodeId,
    activeRegion,
    activeProjectId,
    activeMemory,
    highlightedNodeIds,
    explodeFactor,
    replayCutoffIso,
    colorByRegion,
    showGuideContour,
    ambientMode,
    onSelectNode,
    onHoverNode,
  };

  const sceneApiRef = useRef<{
    rebuildDataLayers: () => void;
    focusOnPosition: (pos: [number, number, number], distance?: number) => void;
    resetCamera: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL2 context unavailable in this browser environment.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL rendering context paused. Attempting recovery...');
    };
    const handleContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100,
    );
    const defaultCamPos = new THREE.Vector3(-4.65, 0.35, 1.35);
    const defaultTarget = new THREE.Vector3(0, -0.15, -0.08);
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.65;
    controls.maxDistance = 13.5;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.enableRotate = true;
    controls.screenSpacePanning = true;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controls.target.copy(defaultTarget);

    const brainGroup = new THREE.Group();
    scene.add(brainGroup);

    const starSprite = createStarSpriteTexture();

    const initWidth = Math.max(1, container.clientWidth);
    const initHeight = Math.max(1, container.clientHeight);

    // Subtle anatomical reference silhouette (keeps the exact brain shape intact)
    const guideGeo = new LineSegmentsGeometry();
    guideGeo.setPositions(buildCorticalReferenceShellPositions());
    const guideMat = new LineMaterial({
      color: 0xdbeafe,
      linewidth: 1.15,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      resolution: new THREE.Vector2(initWidth, initHeight),
    });
    const guideLines = new LineSegments2(guideGeo, guideMat);
    guideLines.computeLineDistances();
    guideLines.visible = Boolean(propsRef.current.showGuideContour);
    brainGroup.add(guideLines);

    // 1. Dynamic Cortical Triangulation built STRICTLY from real cerebral KnowledgeNodes
    const localWebGeo = new THREE.BufferGeometry();
    const localWebMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const localWebLines = new THREE.LineSegments(localWebGeo, localWebMat);
    brainGroup.add(localWebLines);

    // 2. Real Knowledge Nodes (Raycastable Layer 1 + Glowing Star Points)
    const MAX_KNOWLEDGE_NODES = 1200;
    const knGeo = new THREE.IcosahedronGeometry(0.048, 1);
    const knMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });
    const knMesh = new THREE.InstancedMesh(knGeo, knMat, MAX_KNOWLEDGE_NODES);
    knMesh.layers.enable(1);
    knMesh.frustumCulled = false;
    brainGroup.add(knMesh);

    const knGlowGeo = new THREE.BufferGeometry();
    const knGlowMat = new THREE.PointsMaterial({
      size: 0.16,
      map: starSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const knGlowPoints = new THREE.Points(knGlowGeo, knGlowMat);
    brainGroup.add(knGlowPoints);

    // Selection reticle ring
    const haloGeo = new THREE.RingGeometry(0.11, 0.132, 40);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.visible = false;
    brainGroup.add(haloMesh);

    // 3. Real Knowledge Relationship Synapses (delicate, thin & low-opacity so dense graphs stay crisp)
    let synGeo = new LineSegmentsGeometry();
    synGeo.setPositions([0, 0, 0, 0, 0, 0]);
    synGeo.setColors([0, 0, 0, 0, 0, 0]);
    const synMat = new LineMaterial({
      vertexColors: true,
      linewidth: 0.95,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      resolution: new THREE.Vector2(initWidth, initHeight),
    });
    const synLines = new LineSegments2(synGeo, synMat);
    synLines.visible = false;
    brainGroup.add(synLines);

    // Travelling Signal Pulses on selected node connections
    const pulseGeo = new THREE.SphereGeometry(0.022, 8, 8);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pulseMesh = new THREE.InstancedMesh(pulseGeo, pulseMat, 48);
    pulseMesh.count = 0;
    pulseMesh.frustumCulled = false;
    brainGroup.add(pulseMesh);

    let renderedNodes: KnowledgeNode[] = [];
    const nodePositionsMap = new Map<string, THREE.Vector3>();
    let activeEdgeCurves: Array<{ start: THREE.Vector3; mid: THREE.Vector3; end: THREE.Vector3 }> = [];

    const computeDisplayPosition = (node: KnowledgeNode, explode: number): THREE.Vector3 => {
      const [bx, by, bz] = node.position;
      if (explode <= 0.001) return new THREE.Vector3(bx, by, bz);
      const regionMeta = BRAIN_REGIONS.find((r) => r.id === node.region) ?? BRAIN_REGIONS[0];
      const anchor = new THREE.Vector3(...regionMeta.anchor).normalize();
      if (anchor.lengthSq() < 0.01) anchor.set(0, 1, 0);
      const offset = anchor.multiplyScalar(explode * 1.45);
      return new THREE.Vector3(bx + offset.x, by + offset.y, bz + offset.z);
    };

    const rebuildDataLayers = () => {
      const {
        nodes: allNodes,
        relationships: allRels,
        selectedNodeId: selId,
        activeRegion: regionFilter,
        activeProjectId: projFilter,
        activeMemory: memFilter,
        highlightedNodeIds: searchHits,
        explodeFactor: explode,
        replayCutoffIso: cutoff,
        colorByRegion: tintRegions,
        showGuideContour: showGuide,
      } = propsRef.current;

      guideLines.visible = Boolean(showGuide);

      const isInsideBrainEnvelope = (pos: [number, number, number]): boolean => {
        const [x, y, z] = pos;
        return Math.abs(x) <= 2.05 && y >= -2.15 && y <= 1.75 && Math.abs(z) <= 2.35;
      };

      const visible = allNodes
        .filter((n) => (!cutoff || n.createdAt <= cutoff) && n.region !== 'outer_universe' && isInsideBrainEnvelope(n.position))
        .slice(0, MAX_KNOWLEDGE_NODES);
      renderedNodes = visible;
      knMesh.count = visible.length;
      nodePositionsMap.clear();

      const neighborIds = new Set<string>();
      if (selId) {
        neighborIds.add(selId);
        for (const r of allRels) {
          if (r.sourceId === selId) neighborIds.add(r.targetId);
          if (r.targetId === selId) neighborIds.add(r.sourceId);
        }
      }

      const degreeMap = new Map<string, number>();
      for (const r of allRels) {
        degreeMap.set(r.sourceId, (degreeMap.get(r.sourceId) ?? 0) + 1);
        degreeMap.set(r.targetId, (degreeMap.get(r.targetId) ?? 0) + 1);
      }

      const densityBaseScale = visible.length > 220 ? 0.54 : visible.length > 60 ? 0.72 : 0.96;
      knGlowMat.size = visible.length === 0 ? 0.16 : visible.length < 40 ? 0.34 : visible.length < 150 ? 0.22 : 0.14;

      let selectedPos: THREE.Vector3 | null = null;
      const glowPos: number[] = [];
      const glowCol: number[] = [];
      const focusMap = new Map<string, boolean>();
      const nodeColorsMap = new Map<string, THREE.Color>();
      const corticalEntries: Array<{
        node: KnowledgeNode;
        pos: THREE.Vector3;
        isFocused: boolean;
        color: THREE.Color;
      }> = [];

      visible.forEach((node, idx) => {
        const pos = computeDisplayPosition(node, explode);
        nodePositionsMap.set(node.id, pos);

        const matchesRegion = regionFilter === 'all' || node.region === regionFilter;
        const matchesProj = projFilter === 'all' || node.projectIds.includes(projFilter);
        const matchesMem = memFilter === 'all' || node.memoryDimension === memFilter;
        const matchesSearch = searchHits.size === 0 || searchHits.has(node.id);
        const isFocused = matchesRegion && matchesProj && matchesMem && matchesSearch;
        const isSelected = node.id === selId;
        const isNeighbor = neighborIds.has(node.id);

        focusMap.set(node.id, isFocused);

        const deg = degreeMap.get(node.id) ?? 0;
        let sc = densityBaseScale + Math.min(0.42, deg * 0.055);
        if (isSelected) {
          sc = Math.max(1.35, densityBaseScale * 2.1);
          selectedPos = pos;
        } else if (selId && isNeighbor) {
          sc *= 1.2;
        } else if (!isFocused || (selId && !isNeighbor)) {
          sc *= 0.4;
        }

        _scale.setScalar(sc);
        _mat4.compose(pos, _quat.identity(), _scale);
        knMesh.setMatrixAt(idx, _mat4);

        if (isSystemDocNode(node)) {
          _color.set('#F5C451');
        } else if (tintRegions) {
          _color.set(getRegionColorHex(node.region));
        } else {
          _color.setHex(0xffffff);
        }

        // Prefrontal cluster shines slightly brighter when uncolored, mimicking the dense neural hotspot
        const prefrontalBoost = !tintRegions && node.region === 'prefrontal' ? 1.0 : 0.86;
        if (isSelected) {
          _color.setHex(0xffffff);
        } else if (!isFocused || (selId && !isNeighbor)) {
          _color.multiplyScalar(0.18);
        } else {
          _color.multiplyScalar(prefrontalBoost);
        }

        knMesh.setColorAt(idx, _color);
        nodeColorsMap.set(node.id, _color.clone());

        // Star point emission strictly for EVERY visible real node
        glowPos.push(pos.x, pos.y, pos.z);
        glowCol.push(_color.r, _color.g, _color.b);

        if (CORTICAL_REGIONS.has(node.region)) {
          corticalEntries.push({
            node,
            pos,
            isFocused: isFocused && (!selId || isNeighbor || isSelected),
            color: _color.clone(),
          });
        }
      });

      knMesh.instanceMatrix.needsUpdate = true;
      if (knMesh.instanceColor) knMesh.instanceColor.needsUpdate = true;
      knMesh.computeBoundingSphere();

      knGlowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
      knGlowGeo.setAttribute('color', new THREE.Float32BufferAttribute(glowCol, 3));
      knGlowGeo.computeBoundingSphere();

      if (selectedPos) {
        haloMesh.visible = true;
        haloMesh.position.copy(selectedPos);
      } else {
        haloMesh.visible = false;
      }

      // Build cortical local triangulation purely from REAL cerebral KnowledgeNodes
      const webPositions: number[] = [];
      const webColors: number[] = [];
      if (corticalEntries.length >= 2) {
        const addedLocalEdges = new Set<string>();
        const maxDistSq = corticalEntries.length < 40 ? 1.35 : 0.72;
        const baseLinks = corticalEntries.length < 40 ? 2 : 4;

        for (let i = 0; i < corticalEntries.length; i++) {
          const entryA = corticalEntries[i];
          const a = entryA.pos;
          const isPfA = entryA.node.region === 'prefrontal';
          const neighbors: Array<{ idx: number; dist: number }> = [];

          for (let j = 0; j < corticalEntries.length; j++) {
            if (i === j) continue;
            const b = corticalEntries[j].pos;
            // Respect longitudinal fissure unless both nodes sit near medial line
            const sameSide = (a.x <= 0 && b.x <= 0) || (a.x >= 0 && b.x >= 0);
            const nearMidline = Math.abs(a.x) < 0.34 && Math.abs(b.x) < 0.34;
            if (!sameSide && !nearMidline) continue;

            const d = a.distanceToSquared(b);
            if (d > 0.0001 && d < maxDistSq) {
              neighbors.push({ idx: j, dist: d });
            }
          }

          neighbors.sort((m, n) => m.dist - n.dist);
          const linkCap = isPfA && corticalEntries.length > 60 ? 5 : baseLinks;
          for (let k = 0; k < Math.min(linkCap, neighbors.length); k++) {
            const j = neighbors[k].idx;
            const key = i < j ? `${i}:${j}` : `${j}:${i}`;
            if (addedLocalEdges.has(key)) continue;
            addedLocalEdges.add(key);

            const entryB = corticalEntries[j];
            const b = entryB.pos;
            const lumScale =
              entryA.isFocused && entryB.isFocused
                ? isPfA || entryB.node.region === 'prefrontal'
                  ? 0.92
                  : 0.62
                : 0.16;

            _color.copy(entryA.color).multiplyScalar(lumScale);
            _colorB.copy(entryB.color).multiplyScalar(lumScale);

            webPositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
            webColors.push(_color.r, _color.g, _color.b, _colorB.r, _colorB.g, _colorB.b);
          }
        }
      }

      localWebGeo.setAttribute('position', new THREE.Float32BufferAttribute(webPositions, 3));
      localWebGeo.setAttribute('color', new THREE.Float32BufferAttribute(webColors, 3));
      localWebGeo.computeBoundingSphere();

      // Build synaptic filaments for real SQLite relationships
      const visibleRels = allRels.filter((edge) => !cutoff || edge.createdAt <= cutoff);
      const SEGMENTS_PER_EDGE = visibleRels.length > 350 ? 6 : 10;
      const linePositions: number[] = [];
      const lineColors: number[] = [];
      activeEdgeCurves = [];

      for (const edge of visibleRels) {
        const pA = nodePositionsMap.get(edge.sourceId);
        const pB = nodePositionsMap.get(edge.targetId);
        if (!pA || !pB) continue;

        const touchesSelected = selId !== null && (edge.sourceId === selId || edge.targetId === selId);
        const focusedEdge =
          (focusMap.get(edge.sourceId) ?? false) || (focusMap.get(edge.targetId) ?? false);
        const dimEdge = (selId !== null && !touchesSelected) || !focusedEdge;

        const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
        const dist = pA.distanceTo(pB);
        // Curve gently inward toward the cerebral core so long-range fibers stay inside the brain silhouette
        const bowTowardCenter = Math.min(0.22, dist * 0.08);
        mid.lerp(_vec3C.set(0, -0.05, 0), bowTowardCenter);

        if (touchesSelected && activeEdgeCurves.length < 48) {
          activeEdgeCurves.push({ start: pA.clone(), mid: mid.clone(), end: pB.clone() });
        }

        const baseCol =
          edge.type === 'Contradicts'
            ? new THREE.Color('#F43F5E')
            : edge.verificationStatus === 'suggested'
              ? new THREE.Color('#F59E0B')
              : new THREE.Color('#CBD5E1');

        if (touchesSelected) {
          baseCol.lerp(new THREE.Color('#FFFFFF'), 0.85);
        } else if (dimEdge) {
          baseCol.multiplyScalar(0.08);
        } else {
          baseCol.multiplyScalar(visibleRels.length > 300 ? 0.22 : 0.38);
        }

        for (let s = 0; s < SEGMENTS_PER_EDGE; s++) {
          const t0 = s / SEGMENTS_PER_EDGE;
          const t1 = (s + 1) / SEGMENTS_PER_EDGE;
          const inv0 = 1 - t0;
          _vec3.set(
            inv0 * inv0 * pA.x + 2 * inv0 * t0 * mid.x + t0 * t0 * pB.x,
            inv0 * inv0 * pA.y + 2 * inv0 * t0 * mid.y + t0 * t0 * pB.y,
            inv0 * inv0 * pA.z + 2 * inv0 * t0 * mid.z + t0 * t0 * pB.z,
          );
          const inv1 = 1 - t1;
          _vec3B.set(
            inv1 * inv1 * pA.x + 2 * inv1 * t1 * mid.x + t1 * t1 * pB.x,
            inv1 * inv1 * pA.y + 2 * inv1 * t1 * mid.y + t1 * t1 * pB.y,
            inv1 * inv1 * pA.z + 2 * inv1 * t1 * mid.z + t1 * t1 * pB.z,
          );
          linePositions.push(_vec3.x, _vec3.y, _vec3.z, _vec3B.x, _vec3B.y, _vec3B.z);
          lineColors.push(
            baseCol.r,
            baseCol.g,
            baseCol.b,
            baseCol.r,
            baseCol.g,
            baseCol.b,
          );
        }
      }

      if (linePositions.length >= 6) {
        const nextSynGeo = new LineSegmentsGeometry();
        nextSynGeo.setPositions(linePositions);
        nextSynGeo.setColors(lineColors);
        synLines.geometry = nextSynGeo;
        synGeo.dispose();
        synGeo = nextSynGeo;
        synLines.visible = true;
      } else {
        synLines.visible = false;
      }

      localWebMat.opacity = Math.max(0.08, 0.22 - explode * 0.14);
      pulseMesh.count = activeEdgeCurves.length;
    };

    let camTransition: {
      targetLook: THREE.Vector3;
      targetPos: THREE.Vector3;
      active: boolean;
    } = {
      targetLook: defaultTarget.clone(),
      targetPos: defaultCamPos.clone(),
      active: false,
    };

    const onControlStart = () => {
      camTransition.active = false;
    };
    controls.addEventListener('start', onControlStart);

    sceneApiRef.current = {
      rebuildDataLayers,
      focusOnPosition: (pos, distance = 2.75) => {
        const target = new THREE.Vector3(pos[0], pos[1], pos[2]);
        const dir = camera.position.clone().sub(controls.target).normalize();
        if (dir.lengthSq() < 0.01) dir.set(-0.85, 0.15, 0.45).normalize();
        camTransition = {
          targetLook: target,
          targetPos: target.clone().add(dir.multiplyScalar(distance)),
          active: true,
        };
      },
      resetCamera: () => {
        camTransition = {
          targetLook: defaultTarget.clone(),
          targetPos: defaultCamPos.clone(),
          active: true,
        };
      },
    };

    rebuildDataLayers();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    let pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointer, camera);
      const hits = raycaster.intersectObject(knMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const node = renderedNodes[hits[0].instanceId];
        if (node) {
          propsRef.current.onSelectNode(node.id);
          return;
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    let lastHoverCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointer, camera);
      const hits = raycaster.intersectObject(knMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const node = renderedNodes[hits[0].instanceId];
        if (node) {
          renderer.domElement.style.cursor = 'pointer';
          propsRef.current.onHoverNode?.(node, { x: e.clientX, y: e.clientY });
          return;
        }
      }
      renderer.domElement.style.cursor = 'grab';
      propsRef.current.onHoverNode?.(null, null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      guideMat.resolution.set(w, h);
      synMat.resolution.set(w, h);
    });
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      if (camTransition.active) {
        const alpha = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(camTransition.targetPos, alpha);
        controls.target.lerp(camTransition.targetLook, alpha);
        if (
          camera.position.distanceTo(camTransition.targetPos) < 0.02 &&
          controls.target.distanceTo(camTransition.targetLook) < 0.02
        ) {
          camTransition.active = false;
        }
      }

      if (haloMesh.visible) {
        haloMesh.lookAt(camera.position);
      }

      if (activeEdgeCurves.length > 0) {
        for (let i = 0; i < activeEdgeCurves.length; i++) {
          const curve = activeEdgeCurves[i];
          const t = (elapsed * 0.55 + i * 0.23) % 1;
          const inv = 1 - t;
          _vec3C.set(
            inv * inv * curve.start.x + 2 * inv * t * curve.mid.x + t * t * curve.end.x,
            inv * inv * curve.start.y + 2 * inv * t * curve.mid.y + t * t * curve.end.y,
            inv * inv * curve.start.z + 2 * inv * t * curve.mid.z + t * t * curve.end.z,
          );
          _scale.setScalar(1);
          _mat4.compose(_vec3C, _quat.identity(), _scale);
          pulseMesh.setMatrixAt(i, _mat4);
        }
        pulseMesh.instanceMatrix.needsUpdate = true;
      }

      if (propsRef.current.ambientMode) {
        brainGroup.rotation.y += dt * 0.16;
      } else if (Math.abs(brainGroup.rotation.y) > 0.001) {
        brainGroup.rotation.y *= Math.max(0, 1 - dt * 5);
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      guideGeo.dispose();
      guideMat.dispose();
      localWebGeo.dispose();
      localWebMat.dispose();
      starSprite.dispose();
      knGeo.dispose();
      knMat.dispose();
      knGlowGeo.dispose();
      knGlowMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      synGeo.dispose();
      synMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.rebuildDataLayers();
  }, [
    nodes,
    relationships,
    selectedNodeId,
    activeRegion,
    activeProjectId,
    activeMemory,
    highlightedNodeIds,
    explodeFactor,
    replayCutoffIso,
    colorByRegion,
    showGuideContour,
  ]);

  useEffect(() => {
    if (!selectedNodeId) return;
    const node = nodes.find((n) => n.id === selectedNodeId);
    if (node) {
      sceneApiRef.current?.focusOnPosition(node.position, 2.9);
    }
  }, [selectedNodeId, nodes]);

  useEffect(() => {
    if (activeRegion === 'all') return;
    const meta = BRAIN_REGIONS.find((r) => r.id === activeRegion);
    if (meta) {
      sceneApiRef.current?.focusOnPosition(meta.anchor, activeRegion === 'outer_universe' ? 6.5 : 3.6);
    }
  }, [activeRegion]);

  useEffect(() => {
    if (cameraResetSignal > 0) {
      sceneApiRef.current?.resetCamera();
    }
  }, [cameraResetSignal]);

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-black text-[#BDBDBD] p-8 text-center">
        <div className="max-w-md border border-[#262626] bg-[#151515] p-6">
          <p className="text-sm font-medium text-[#F5F5F5] mb-2">3D Neural Renderer Notice</p>
          <p className="text-xs text-[#BDBDBD] leading-relaxed">{webglError}</p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full relative outline-none bg-black" />;
}
