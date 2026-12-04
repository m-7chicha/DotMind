# ADR-002: Hybrid 3D Anatomical Neural Brain Rendering

## Status
Accepted

## Decision
Render the brain as a composite procedural anatomical `THREE.Group` (bilateral cerebral hemispheres, corpus callosum, cerebellum, brainstem, limbic core) combined with `THREE.InstancedMesh` cortical points, deterministic region-anchored knowledge nodes, and `LineSegments` synaptic pathways.

## Alternatives Considered
- Pure force-directed 3D sphere (rejected: loses anatomical orientation and visual identity).
- Individual `THREE.Mesh` per node (rejected: draw-call explosion past ~2,000 nodes).
- WebGPU-only renderer (rejected for baseline: Linux WebKitGTK / headless WebGL environments require reliable WebGL2 fallback; WebGPU remains an opt-in progressive tier).
