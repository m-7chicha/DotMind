# ADR-001: Core Stack & Desktop Portability Evaluation

## Status
Accepted (with phased Web-Kernel -> Rust/Tauri 2 transition boundary)

## Context
DOT MIND targets Linux and Windows desktop execution with <2s cold start, SQLite + FTS5 persistence, Three.js 3D rendering, and strict local-first ownership.

## Decision & Alternatives Challenged
- **Desktop Shell**: Tauri 2 (Rust core + OS WebView) vs. Electron vs. native Slint/Qt6.
  - *Limitation*: WebKitGTK on Linux occasionally exhibits WebGL/Wayland driver variance compared to bundled Chromium in Electron.
  - *Portability Guard*: All domain logic sits behind typed REST/IPC contracts (`/api/*`), allowing the frontend to bind identically to a Tauri `invoke()` bridge or an Express sidecar without rewriting UI or graph logic.
- **Database**: SQLite (WAL + FTS5) over Neo4j/SurrealDB. SQLite provides single-file backups, zero background daemon overhead, and deterministic ACID semantics, paired with an in-memory adjacency index for multi-hop graph traversal.
