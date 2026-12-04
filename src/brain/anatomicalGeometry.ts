import * as THREE from 'three';
import { BRAIN_REGIONS, type BrainRegionId } from '../shared/types.ts';

function pseudoRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Evaluates a point along the outer cortical envelope strictly for the optional
 * "Guide Contour" wireframe overlay (off by default).
 */
function sampleReferenceCortexPoint(index: number, side: -1 | 1): THREE.Vector3 {
  const u = pseudoRand(index * 1.31 + (side === 1 ? 17 : 91));
  const v = pseudoRand(index * 2.17 + (side === 1 ? 53 : 29));
  const theta = u * Math.PI * 2;
  const phi = Math.acos(2 * v - 1) - Math.PI / 2;

  let nx = Math.cos(phi) * Math.sin(theta);
  const ny = Math.sin(phi);
  const nz = Math.cos(phi) * Math.cos(theta);

  if (side === -1 && nx > 0) nx = -Math.abs(nx) * 0.25;
  if (side === 1 && nx < 0) nx = Math.abs(nx) * 0.25;

  let x = nx * 1.34 + side * 0.07;
  let y = ny * 1.15 + 0.12;
  const z = nz * 1.92;

  if (z > 0.55) {
    const f = (z - 0.55) / 1.37;
    x *= 1 - f * 0.24;
    y -= f * 0.16;
  }
  if (z < -0.65) {
    const o = (-0.65 - z) / 1.27;
    x *= 1 - o * 0.28;
    y -= o * 0.2;
  }

  const tempDist = Math.hypot(nz - 0.08, ny + 0.36);
  if (tempDist < 0.74 && Math.abs(nx) > 0.28) {
    const bulge = (1 - tempDist / 0.74) * 0.34;
    x += side * bulge;
    y -= bulge * 0.52;
  }

  if (y < -0.46) {
    y = -0.46 + (y + 0.46) * 0.42;
  }

  return new THREE.Vector3(x, y, z);
}

/**
 * Returns flat x,y,z line-segment vertex pairs for the anatomical brain guide contour
 * (compatible with both THREE.BufferGeometry and Three.js LineSegmentsGeometry for true pixel width).
 */
export function buildCorticalReferenceShellPositions(): number[] {
  const vertices: THREE.Vector3[] = [];
  const PER_HEMI = 96;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < PER_HEMI; i++) {
      vertices.push(sampleReferenceCortexPoint(i, side));
    }
  }

  const linePositions: number[] = [];
  const addedEdges = new Set<string>();
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const neighbors: Array<{ idx: number; dist: number }> = [];
    for (let j = 0; j < vertices.length; j++) {
      if (i === j) continue;
      const b = vertices[j];
      const sameSide = (a.x <= 0 && b.x <= 0) || (a.x >= 0 && b.x >= 0);
      const nearMidline = Math.abs(a.x) < 0.28 && Math.abs(b.x) < 0.28;
      if (!sameSide && !nearMidline) continue;
      const d = a.distanceToSquared(b);
      if (d < 0.92) neighbors.push({ idx: j, dist: d });
    }
    neighbors.sort((m, n) => m.dist - n.dist);
    for (let k = 0; k < Math.min(3, neighbors.length); k++) {
      const j = neighbors[k].idx;
      const key = i < j ? `${i}:${j}` : `${j}:${i}`;
      if (addedEdges.has(key)) continue;
      addedEdges.add(key);
      const b = vertices[j];
      linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }

  // Subtle cerebellum folia reference arcs so the lower posterior profile reads clearly
  for (const side of [-1, 1] as const) {
    for (let ring = 0; ring < 5; ring++) {
      const tY = (ring + 0.5) / 5;
      const y = -1.24 + tY * 0.48;
      const profile = Math.sin(tY * Math.PI);
      const rx = 0.28 + profile * 0.36;
      const rz = 0.32 + profile * 0.38;
      const steps = 10;
      for (let s = 0; s < steps; s++) {
        const a0 = -Math.PI * 0.8 + (s / steps) * Math.PI * 1.6;
        const a1 = -Math.PI * 0.8 + ((s + 1) / steps) * Math.PI * 1.6;
        const x0 = side * 0.36 + Math.sin(a0) * rx * 0.56 * side;
        const z0 = -1.04 + Math.cos(a0) * rz;
        const x1 = side * 0.36 + Math.sin(a1) * rx * 0.56 * side;
        const z1 = -1.04 + Math.cos(a1) * rz;
        linePositions.push(x0, y, z0, x1, y, z1);
      }
    }
  }

  return linePositions;
}

/**
 * Anatomical silhouette reference lines geometry (enabled by default as a readable guide contour).
 */
export function buildCorticalReferenceShellGeometry(): THREE.BufferGeometry {
  const linePositions = buildCorticalReferenceShellPositions();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates a crisp radial star-glow CanvasTexture for knowledge star points.
 */
export function createStarSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(0.55, 'rgba(220, 225, 235, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getRegionColorHex(regionId: BrainRegionId): string {
  return BRAIN_REGIONS.find((r) => r.id === regionId)?.color ?? '#F5F5F5';
}
