# Memory persistence implementor’s guide

This document describes the **operational contract** for [`MemoriesPersistence`](./core/persistence/types.ts). Method names and storage types live in `@khoralabs/memories-node`; behavior and ordering are specified here.

## Layout in this package

| Path | Role | Public export |
| ---- | ---- | ------------- |
| [`./core`](./core) | Shared types, Zod row schemas, ID helpers, provenance hashing, search-meta facade | `@khoralabs/memories-node/persistence`, `@khoralabs/memories-node/provenance` |
| [`./sqlite`](./sqlite) | Reference **sync** (Bun `bun:sqlite`) + async wrapper; schema/migrations; graph projections | `@khoralabs/memories-node/sqlite` |
| [`./libsql`](./libsql) | **Async** libSQL client backend; schema/migrations; graph projections | `@khoralabs/memories-node/libsql` |
| [`./turso-serverless`](./turso-serverless) | **Async** Turso serverless backend; schema/migrations (no projection helpers yet) | `@khoralabs/memories-node/turso-serverless` |
| [`./testing`](./testing) | Shared persistence + projections contract suites | `@khoralabs/memories-node/testing` |

The reference SQLite implementation is [`./sqlite/persistence/persistence.ts`](./sqlite/persistence/persistence.ts) (`createMemoriesPersistence`). Async factories: `createMemoriesPersistenceAsync` (SQLite), `createMemoriesLibsqlPersistence`, `createMemoriesTursoServerlessPersistence`. The wire model is also described in [`packages/spec`](../../../spec/model/persistence.smithy) (Smithy).

## Relational row shapes (Zod)

Canonical **table Zod schemas**, the composed document schema (`memoriesPersistenceDocumentSchema`), **row TypeScript types** (via `MemoriesPersistenceSchema`), helpers (`zId`, `defineSchema`, `documentValidator`), and **vector payload** rules (`zVectorPayload`, 512–3072 floats) live in **`@khoralabs/memories-node/persistence`** ([`./core/persistence`](./core/persistence)).

The reference SQLite strategy defines on-disk tables in [`./sqlite/persistence/schema.ts`](./sqlite/persistence/schema.ts) and applies them via [`./sqlite/persistence/migrations/`](./sqlite/persistence/migrations/); libSQL and Turso mirror the same logical schema in their own `schema.ts` / `migrations` modules. Insert-time `documentValidator` checks use persistence core for type alignment. TypeScript backends should import from `@khoralabs/memories-node/persistence` so storage rows and merge-time validation stay aligned with `mergeMemory` / `MemoriesPersistence`.

## Smithy capability modules

[`persistence.smithy`](../../../spec/model/persistence.smithy) defines **module** services (subsets of operations) plus a single aggregate **`MemoriesPersistenceService`** with the full operation list. Use modules to see what a minimal backend can omit; use the aggregate for a “full adapter” contract or codegen.

| Smithy service | Role | TypeScript (approx.) | When omitted / `MemoriesBackendCapabilities` |
| ---------------- | ---- | -------------------- | --------------------------------------------- |
| `MemoriesPersistenceCore` | Lexical mutation, catalog, edges, suppress flags, search-meta text path, lexical search, hydrate, `clearSourceMapFeatures`, content/graph facet outbox | [`MemoriesMutation`](./core/persistence/types.ts) (minus vector + optional label-props sync) + lexical half of [`MemoriesRetrieval`](./core/persistence/types.ts) | Baseline for any storage implementation. |
| `MemoriesPersistenceVector` | Vector features, meta-vector upsert, vector search, embedding dimensions | Vector methods on mutation/retrieval + `listVectorEmbeddingIndexDimensions` | Omit when `vectorSearch` is `false`. |
| `MemoriesPersistenceNeighbors` | Neighbor listing for search | [`MemoriesNeighborIndex`](./core/persistence/types.ts) | Omit when `neighborIndex` is `false`. |
| `MemoriesPersistenceLabelProps` | `SyncLabelPropsSearchFeatures` | Optional `syncLabelPropsSearchFeatures?` on mutation | Omit if label-props search chunks are unsupported. |
| `MemoriesPersistenceReads` | Prefetch / export reads + optional tipReplay | [`MemoriesPersistenceReads`](./core/persistence/types.ts) except `listVectorEmbeddingIndexDimensions` (that method is grouped under **Vector** in Smithy) | Thin stores may skip; tip graph/vector/event-json gated by `tipReplayAtRootHex`. |
| *(graph topology)* | Namespace edge lists, node labels/properties, incident edges; per-memory labels/properties; load edge by id; load full graph node; node/edge label writes | [`MemoriesGraph`](./core/persistence/types.ts) = [`MemoriesGraphIndex`](./core/persistence/types.ts) + [`MemoriesGraphMutation`](./core/persistence/types.ts) on [`MemoriesPersistence`](./core/persistence/types.ts) | Reads return empty when `graphIndex` is `false`. Per-entity reads: `loadNodeLabelsForMemory`, `loadNodePropertiesForMemory`, `loadGraphEdge`, [`loadGraphNode`](./core/persistence/types.ts). |

**`loadGraphNode`** is the preferred single-call read for one memory’s graph node (labels, parsed `nodes.properties`, and stable `nodeId`). The split helpers `loadNodeLabelsForMemory` / `loadNodePropertiesForMemory` remain for narrow call sites that only need one piece.

Graph topology is part of **`MemoriesPersistence`** (not a separate core interface). UMAP layout inputs and text/edge previews are backend projection helpers; see [Graph projections (optional)](#graph-projections-optional) below.

## ID conventions

Stable string primary keys are derived in [`./core/models/ids.ts`](./core/models/ids.ts). The logic layer uses:

- `ids.memory(namespace, key)` and `ids.node(namespace, key)` for the primary memory row and its graph node.
- `ids.nodeLabel(kind)` / `ids.edgeLabel(kind)` hash the **catalog kind string only** (not assignment props).
- `ids.nodeLabelAssignment(nodeId, labelId)` and `ids.edgeLabelAssignment(edgeId, labelId)` are stable under **one assignment row per (node, label)** and **(edge, label)**.

Implementations must use the same derivation if they need to match the reference store.

## Ontology labels: catalog vs assignments

- **Catalog** (`node_labels`, `edge_labels`): one row per **label kind**. Columns: **`kind`**, **`description`**, optional **`schema`** (JSON text: JSON Schema for that kind’s `props`, often exported from Zod via `z.toJSONSchema()`).
- **Assignments** (`node_label_assignments`, `edge_label_assignments`): one row per **(entity, catalog label)**; store **`props`** as JSON (object). Upserts replace props on re-merge.

Merge callers pass structured `{ kind, props }` (see [`MergeMemoryParams`](../core/api/merge-memory.ts)); the reference stores **optionally** validate `props` with **Ajv** against the catalog `schema` when `schema` is non-null (root `$schema` from Zod is stripped before compile—see each backend’s `models/validate-props.ts`).

## Transactions: `withTransaction`

- **Purpose:** All merge and delete mutations run inside a single transaction.
- **Reference (SQLite):** Implemented as `db.transaction(fn)()`. On uncaught exception, SQLite rolls back the transaction.
- **libSQL / Turso:** Async `withTransaction`; nested calls throw `NestedTransactionError`.
- **Nested calls:** Avoid nesting `withTransaction` unless your driver documents safe re-entrancy; the reference path does not nest.
- **Async / remote:** For backends that need asynchronous commits, see [`MemoriesPersistenceAsync`](./core/persistence/async-types.ts) and async entry points (`mergeMemoryAsync`, `searchAsync`, `deleteMemoryAsync`, `MemoriesClientAsync`).

## `clearMemorySubtree` vs `deleteMemoryRootRows`

- **`clearMemorySubtree`:** Removes dependent data for a memory (source maps, text/vector features, FTS rows, vector index rows, label assignments, search-meta rows, **`memory_scopes`** rows, etc.). **Node** memories also delete incident **edges** (and any **edge-attached** `memories` rows whose `edge_id` references those edges). **Edge** memories clear indexed features and edge label assignments for that edge without deleting neighbor nodes’ topology beyond what edge deletion implies.
- **`deleteMemoryRootRows`:** For **node** memories, deletes the root `memories` and `nodes` rows. For **edge** memories, deletes the owning memory row and the **`edges`** row (same merge identity).
- **Idempotency:** `deleteMemory` should be safe if the memory was already absent (reference clears then deletes roots).

## Content: source maps and features

- One **source map** per merge content item `key` (user `source_key`).
- **Text:** `insertLexicalFeature` ties searchable text to that source map; lexical search returns `source_map` ids.
- **Vector:** `insertVectorFeature` stores a `Float32Array`; **query vectors in search must use the same dimensionality** as stored vectors for the vector arm to return hits.
- **Inventory:** `listSourceMapInventoryForMemory` returns ids + `hasText` / `hasVector` (no payloads). `getSourceMapText` returns full joined text; `getSourceMapTextPreview` truncates.
- **Single-arm replace:** `replaceMemoryFeature` clears/reinserts one `sourceMapId` while **preserving the sibling text/vector arm** when only one is supplied, and leaves other sourceKeys and graph topology intact. Full merge still uses `clearMemorySubtree`.
- If `MemoriesBackendCapabilities.vectorSearch` is `false`, the logic layer rejects merge/replace items that include `vector` and skips the vector search arm (see capabilities below).

## Memory provenance chain + `source_maps.content_hash`

- **`memory_provenance`:** Append-only linear chain over **merge**, **delete**, **suppress** / **unsuppress**, and **rename**. Each row stores `parent_root_hex`, `root_hex`, `event_type`, canonical **`event_json`**, and optional `intent_snapshot_id`. The head is the latest `root_hex` by `_ts_created` (then `_id`). **Genesis parent** for the first link is the fixed 32-byte zero pattern (`00…00` hex), not SQL `NULL`.
- **Leaf + link:** Implemented in `@khoralabs/memories-node/provenance` ([`./core/provenance`](./core/provenance)): event leaf `SHA-256(MEMORIES_EVENT_LEAF_v1 || NUL || UTF-8(canonical_json(event)))`; chain link `SHA-256(parent_32 || leaf_32)` with parent decoded from lowercase hex (or zero bytes at genesis).
- **`mergeMemory` / `deleteMemory`:** After successful KG mutations in one transaction, **`appendProvenanceEvent`** records **`MERGE_MEMORY`** or **`DELETE_MEMORY`** respectively. **Idempotent delete:** if the memory row is already absent, **do not** append a provenance row (avoids duplicate-delete spam).
- **`suppressMemory` / `unsuppressMemory`:** Soft-hide without deleting rows. Sets materialized `memories.suppressed` and appends **`SUPPRESS_MEMORY`** / **`UNSUPPRESS_MEMORY`**. Idempotent when already in the target state (no tip advance). Discovery (search, neighbors, graph layout) excludes suppressed memories and edge memories incident to a suppressed node; load-by-key still works. Does **not** write the content outbox (PIT reconstruction stays content-intact).
- **Contributor attribution:** `MemoryOpContext.contributor` is optional. When present, core includes the signed contributor envelope in `event_json`; storage implementations do not verify it, but must store the canonical event unchanged so the attribution is part of the hash chain. `MemoryOpContext.intentSnapshotId` is optional; when present, core includes `intent_snapshot_id` in the event and persistence stores the same value in the query-friendly `memory_provenance.intent_snapshot_id` column.
- **`content_hash`:** Nullable column on **`source_maps`**, lowercase 64-char hex. After inserting text and/or vector features for that map, **`updateSourceMapContentHash`** sets `SHA-256(MEMORIES_SOURCE_BODY_v1 || NUL || UTF-8(canonical_json(descriptor)))` where the descriptor references `text_sha256` / `vector_sha256` of the materialized payloads (see `computeSourceMapContentHash` in persistence core). Merge provenance events may include optional **`content_hashes`** keyed by `source_key` for audit without re-reading blobs.
- **Rollbacks:** Provenance and content-hash writes participate in the same **`withTransaction`** boundary as merge/delete; a failing append rolls back the whole mutation.

### Content at tip (TipOutbox `content` facet)

All content append, LWW replay, and blob evacuation use unified **`memory_tip_outbox`** (`facet='content'`) and **`memory_tip_blobs`**. Legacy `memory_content_outbox` / `memory_content_blobs` are migrated into tip tables at **0.9.0** / **0.9.1**, then **DROPped** at schema **0.10.0**. Runtime code reads and writes tip tables only.

- **Thin outbox:** one row per `(root_hex, source_key)` MERGE or DELETE tombstone; rows store **`payload_sha256`** only.
- **Blobs:** content-addressed UTF-8 bodies in `memory_tip_blobs` (`hot` | `cold` | `dropped`).
- **Reconstruction (LWW):** per `(namespace, memory_key, source_key)` at-or-before target tip; DELETE clears the memory. Hot blob → cold store fetch (verify sha) → else omit.
- **Hot tip window:** `contentOutboxRetentionTips` (default **256**); evacuate targets `memory_tip_blobs` for content facet pointers outside the window.

### TipOutbox (unified tip replay — 0.7.7+)

All tip-bound replay (content, graph, vectors, provenance payloads) uses one **`TipOutbox`** abstraction in persistence core (`packages/node/src/persistence/core/tip-outbox/`).

- **Ordering spine:** `memory_provenance` remains the append-only hash chain (`root_hex`, `event_type`, `intent_snapshot_id`). Mutations append a chain link, then append facet payloads keyed by that `root_hex`.
- **Thin outbox:** `memory_tip_outbox` rows are `(root_hex, facet, event_type, key dimensions…, payload_sha256)`. Thin rows are kept indefinitely.
- **Blobs:** `memory_tip_blobs` stores content-addressed payloads (`hot` | `cold` | `dropped`). Binary-safe (UTF-8 text, JSON graph snapshots, float32 vectors, canonical `event_json`).
- **Facets** (LWW replay per facet config):
  - `content` — `(namespace, memory_key, source_key)` → text
  - `graph` — `(namespace, memory_key | edge_id)` → labels, properties, endpoints, suppressed
  - `vector` — `(namespace, memory_key, source_key)` → embedding bytes
  - `provenance` — `(root_hex)` → canonical event JSON (chain row may hold `payload_sha256` only)
- **Evacuation:** One `evacuateOutsideHotWindow()` for all facets; `contentOutboxRetentionTips` (default 256) + optional `ContentBlobColdStore` (Bun S3).
- **Suppress:** `SUPPRESS_MEMORY` / `UNSUPPRESS_MEMORY` append `graph` facet snapshots (not content outbox today).
- **W3C PROV:** Storage records hash-chained mutations + tip payloads. Hosts assemble interoperable PROV bundles; optional export maps chain events to PROV-O. Native PROV is not the write format.

#### Adapter matrix (SQL backends)

| Concern | sqlite | libsql | turso-serverless |
| ------- | ------ | ------ | ---------------- |
| `tipReplayAtRootHex` | `true` | `true` | `true` |
| Graph/vector/provenance-json at tip | `getMemory*AtRootHexAsync` | same | same |
| Content at tip | sync hot-only + `getMemoryContentAtRootHexAsync` for cold | single async method (optional cold store) | same as libsql |
| Lexical FTS cleanup in `clearSourceMapFeatures` | `text_features_fts` + per-dim vec indexes | FTS + bulk vector delete | no FTS table (column `fts_match`); text + vector rows |
| Graph snapshot during merge tx | `ctx.db` visible in Bun transaction | **must** load graph via `DbCtx` / tx (not outer client) | same as libsql |

Upgrade path: **0.9.0** / **0.9.1** copy `memory_content_*` into TipOutbox `content` facet rows; **0.10.0** drops the legacy tables.

### Scale features (ADR 0002) — shipped in schema 0.11.0

sqlite, libsql, and turso-serverless advertise `stateRootHex`, `auditCommitDag`, and `asyncSearchProjection`. Tables: `memory_search_index_outbox`, `memory_state_{entries,bucket_roots,buckets,snapshots}`, `memory_audit_commits`.

1. **`stateRootHex`** (`applyStateTreeMutations?`, `getStateRootHex?`, `getMemoryContentAtStateRootHex?`, `diffStateRoots?`) — bucketed Merkle map (MST-lite): 256 buckets by the first byte of `sha256(namespace NUL memoryKey NUL sourceKey)`, leaf = `source_maps.content_hash` for **user content only** (search-meta / label-props and suppress state are not leaves). Bucket bodies are content-addressed, so diff skips equal buckets and any snapshot's leaves can be listed. `getMemoryContentAtStateRootHex` only returns arms whose body still matches live storage; use tip replay for older bodies. Migration 0.11.0 backfills leaves from existing `source_maps.content_hash` rows, so a migrated store has the same root as a fresh store holding the same content. Clearing a node memory also drops the leaves of edge memories that cascade-delete with it. Suppress/unsuppress do not change the root.
2. **Audit commit DAG** (`appendAuditCommit?`, `getAuditCommit?`, `getAuditCommitHeadId?`, `listAuditCommitChildren?`) — `commitId = SHA-256(MEMORIES_AUDIT_COMMIT_v1 NUL canonical({ parents, stateRootHex, event }))`. `appendProvenanceEvent` still writes the linear `root_hex` (`nextProvenanceRoot`) to `memory_provenance` and the tip outbox, so stored pins keep their meaning. It then appends an audit commit in the same transaction whose `rootHex` field records that linear `root_hex`; merge/delete/suppress/rename all produce commits. The commit's parent is the previous audit commit (`getAuditCommitHeadId`). Writers are still serialized by the write lock (no multi-parent forks yet).
3. **Async search projection** (`enqueueSearchIndexOutbox?`, `drainSearchIndexOutbox?`) — merge enqueues `memory_search_meta` / `label_props` per touched key in the tx (cause = provenance `root_hex`) and drains after commit, so search is fresh when merge returns. `upsertMemorySearchMetaVector` drains pending work for its key first.

Backends without these capabilities keep the linear `memory_provenance` chain + in-tx search-meta sync.

Still out of scope: Verkle trees, sparse Merkle non-membership proofs, and ZK reasoning over the KG. Do **not** treat a Merkle rollup of linear partition heads as the public snapshot root.

## Edges

- **`insertEdge`:** `idParts.label` is the **edge label kind** (string); **`fromMemoryId`** / **`toMemoryId`** are the endpoint memories’ stable ids (`ids.memory(...)`). `ids.edge(fromNodeId, toNodeId, label, fromMemoryId, toMemoryId)` dedupes the directed link. Endpoints may live in **different primary namespaces**.
- After inserting an edge, callers **`ensureEdgeLabel`** (catalog) then **`insertEdgeLabelAssignment`** with **`props`** for that kind on that edge.

## DAG scopes (search visibility)

- **Tables:** `scopes`, `scope_edges`, `scope_closure`, `memory_scopes` (see Zod `memoriesPersistenceDocumentSchema`). Scope ids reuse **`MemoryNamespace`** path syntax.
- **`linkScopes`:** inserts `parent → child`; **rejects cycles**. Reference impl rebuilds **`scope_closure`** (all `(ancestor, descendant)` pairs including self) after each link/unlink.
- **`replaceMemoryScopes`:** merge replaces attachments for the focal memory; **primary namespace is always included** alongside optional `attachScopes`.
- **Search:** `SearchNamespaceScope` adds **`scopeDag`** (roots expand through closure → attached memories) and **`exactScope`** (no descent). **`pathSubtree`** keeps prefix semantics on each row’s primary `memories.namespace` (strategy-private indexing; SQL backends use `sqlNamespaceEqualsOrUnderPrefix` / substr path-boundary match — not `LIKE` wildcards).

## Namespace metadata (alias / soft rename)

- **Table:** `namespace_metadata` (`_id` = namespace path, optional `display_name`, `description`, `_ts_created` / `_ts_updated`). Wire/API field is **`alias`** (maps to `display_name`); path remains identity.
- **`upsertNamespaceMetadata`:** may create metadata before any memories exist. `alias: null` means UI should show the path key.
- **`deleteNamespaceMetadata`:** remove one metadata row (idempotent if missing).
- **`listMemoryKeysInNamespace`:** keys for one primary namespace.
- **`listNamespacesWithMetadata`:** **primary catalog list** — union of distinct `memories.namespace` and metadata keys (memory-only → `alias: null`, empty description). Prefer this for UI/agents.
- **`listMemoryNamespaces`:** path-only helper — namespaces that currently have memories (algorithms/filters), not the UI catalog. Use `namespacePathsFromMetadata(listNamespacesWithMetadata())` when you need paths from the catalog union.
- **`getNamespaceMetadata`:** single row or missing.
- Distinct from scope DAG metadata — keyed to primary memory namespaces, not `scopes` rows.
- **Namespace delete (core API):** `deleteNamespace` / `deleteNamespaceAsync` removes memories under a path (default recursive via prefix), then metadata rows. Uses per-memory `deleteMemory` provenance. Orphaned scope DAG rows may remain (best-effort; not required for correctness).
- **Literal path rename:** `renameNamespace` / `renameNamespacePaths` rematerializes memory/node/edge ids under a new path (destructive; separate from alias). One `RENAME_NAMESPACE` provenance event; history is not rewritten. Collisions on `(newNamespace, key)` fail. `maxNamespaces` applies only to net-new paths after the rewrite.

## Namespace path constraints

- Segment charset and slash rules are fixed: non-empty path, no leading/trailing `/`, no `//`, each segment `[a-z0-9_-]+`.
- **Write policy** (host-configurable): default max depth **`NAMESPACE_MAX_DEPTH` (6)** and max length **`NAMESPACE_MAX_PATH_LENGTH` (512)**. Hosts/service may raise or lower via `NamespacePathPolicy` / HTTP `maxNamespaceDepth` + `maxNamespacePathLength`. Values are clamped to absolute ceilings **`NAMESPACE_ABSOLUTE_MAX_DEPTH` (32)** and **`NAMESPACE_ABSOLUTE_MAX_PATH_LENGTH` (2048)**.
- **Writes** use `assertNamespacePath` / `namespacePath` with the host policy. **Reads** / stored-row hydration use `parseNamespaceSyntax` / `namespacePathFromStored` (absolute ceilings only) so a raised host depth does not break readers still on default policy.
- Policy violations throw **`NamespaceConstraintError`** (`invalid_path` | `max_depth`).
- Optional **max distinct namespaces** (memories ∪ metadata) is enforced by hosts/service (`maxNamespaces`); introducing a new path when at the cap throws `NamespaceConstraintError` with code `max_namespaces`.

## Search arms and ranking

- `searchLexicalSourceMapIds` returns an **ordered list** of `source_map` ids (best-first).
- `searchVectorSourceMapIds` takes a resolved **`method: "knn" | "ann"`** and returns `{ sourceMapIds; vectorSearchMethod? }`. Unsupported methods are a **noop** (`sourceMapIds: []`, no method). There is **no separate score contract**: `fuseRrf` in `@khoralabs/memories-node` (search API) uses **rank position** and configured arm weights only.
- Public `SearchParams.options.vectorSearchMethod` may be `"knn"`, `"ann"`, or omitted. Core resolves via [`resolveVectorSearchMethod`](./core/persistence/types.ts): explicit selection noops when the capability is off; omitted prefers **ANN then KNN**. `SearchOutput.vectorSearchMethod` reports the method that ran.
- **Namespace scope:** Both methods take **`scope: SearchNamespaceScope`**:
  - `{ kind: "pathSubtree"; namespaces }` — prefix match on primary **`memories.namespace`** (canonical overlapping roots; SQL: equality or `LIKE root || '/%'`).
  - `{ kind: "scopeDag"; roots }` — scope ids; match memories in **`memory_scopes`** whose scope is a **descendant** of some root in **`scope_closure`**.
  - `{ kind: "exactScope"; scopes }` — match attachments where **`scope_id`** is exactly one of the listed scope ids.
  - `{ kind: "unscoped" }` — entire DB (requires `unscopedSearch`).
- Optional **`memoryIds`** allowlist is **intersected** with scope predicates when both apply.
- **Hydration:** `hydrateSourceMapHits` expands ids to full [`HydratedSourceMapHit`](./core/models/neighbor-search-types.ts) rows: **`labels`** are node assignments when `graph` is **node**, edge assignments when `graph` is **edge**; **`graph`** discriminates attachment (`MemoryGraphAssociation`).

## Neighbors

- `listNeighborsForMemory` returns graph neighbors for a memory `key`, optionally filtered by [`NeighborFilter`](./core/models/neighbor-search-types.ts) (edge kinds, directions, node-label kinds on the neighbor). Neighbors may live in **any primary namespace** (`nodes.memory_id` → `memories`).
- Each row includes **`labels`** as structured instances and **`edge.label`** as a single `{ kind, props }` for the chosen incident edge label (when multiple kinds exist on one edge, the reference filters/picks per constraint).
- When `neighborIndex` capability is `false`, search **ignores** neighbor expansion (treats `neighbors` option as off).
- Neighbor **sub-search** reuses the same lexical/vector arms, scoped to neighbor memory ids.

## Backend capabilities

Optional property on the persistence object:

```ts
capabilities?: Partial<MemoriesBackendCapabilities>;
```

[`resolveMemoriesBackendCapabilities`](./core/persistence/types.ts) merges with [`DEFAULT_MEMORIES_BACKEND_CAPABILITIES`](./core/persistence/types.ts) (lexical, vector, neighbor, and multi-namespace search on; **unscoped** off; **`vectorKnnSearch` / `vectorAnnSearch` off** — backends must opt in). Set flags to declare MVP backends:

| Flag | When `false`, logic layer … |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `lexicalSearch`         | Skips lexical arm; merge with text-only content may still run if you implement FTS no-ops. |
| `vectorSearch`          | Skips vector arm; **rejects** merge content items with `vector`; vector-only search returns empty hits. |
| `vectorKnnSearch`       | Exact cosine path unavailable; explicit `knn` is a noop. |
| `vectorAnnSearch`       | Approximate index path unavailable; explicit `ann` is a noop. |
| `neighborIndex`         | Skips neighbor listing and expansion in search.                                            |
| `graphIndex`            | Graph topology reads (`loadGraphEdgesForNamespace`, `loadNodeLabelsForNamespace`, `loadNodePropertiesForNamespace`, `listIncidentGraphEdges`, `loadGraphNode`, …) return **empty** / **null** as documented. |
| `multiNamespaceSearch` | For hybrid search with **multiple** namespaces in `scope`, runs **separate** per-namespace retrieval calls and merges with RRF in core (no need to implement `IN` lists yourself). |
| `unscopedSearch`        | **`searchEntireDatabase`** on `SearchParams` throws; `scope: { kind: "unscoped" }` is not used. |

Thin adapters that only support one namespace per query should set **`multiNamespaceSearch: false`**; core still works via the fallback path.

Reference backends ship with lexical/vector/neighbor/graph/multi-namespace on; **KNN** on; **ANN** when the driver/vector extension is available (SQLite detects at open; libSQL/Turso take an option, default off).

## Search-meta (hybrid chunk)

- Reserved `source_key`: [`MEMORY_SEARCH_META_SOURCE_KEY`](./core/search-meta-constants.ts) (`__mem_search_meta__`).
- `syncMemorySearchMeta` rebuilds canonical text for the meta chunk from **node label kinds** and **incident edge kinds** (topology line); optional `metaVector` on the primary memory during merge.
- Merge pipeline: [`upsertMemorySearchMetaVector`](./core/persistence/facade.ts) updates vectors for multiple keys in a transaction. The `@khoralabs/memories-node/helpers` function `mergeLogicalMemoryWithMergeSlice` **skips** this batch entirely when `vectorSearch` is `false` (no embed RPC). If you need vectors stored without vector retrieval, extend the caller. Reference SQLite expects vector search for meta retrieval.

## Label-props search chunks (optional)

- **Purpose:** Lexical index for **ontology `props`** on node and edge label **assignments** without stuffing raw JSON into the topology meta line. Topology meta (`node:…` / `edge …`) still lists **kinds** only.
- **Reserved keys:** [`memoryNodeLabelPropsSourceKey`](./core/search-meta-constants.ts) (`__mem_nl_props__/…`) per `node_label_assignments._id`, and [`memoryEdgeLabelPropsSourceKey`](./core/search-meta-constants.ts) (`__mem_edge_props__/…`) per **`edge_label_assignments._id`** (one chunk per assignment with non-empty props), on **each** endpoint memory.
- **Contract:** [`syncLabelPropsSearchFeatures?`](./core/persistence/types.ts) runs after `syncMemorySearchMeta` for each memory key in the merge invalidation set (see `mergeMemory`). It should **remove** prior `__mem_nl_props__*` / `__mem_edge_props__*` `source_map` rows for that memory, then insert fresh `text_features` (+ FTS) from **`kind` + `props`** on assignment rows (join catalog for `kind` if stored only by `label_id`).
- **Human-readable text:** Use [`formatLabelPropsForSearch`](./core/models/label-props-search-text.ts) with an optional per-app [`LabelPropsSearchFormatter`](./core/models/label-props-search-text.ts). Reference backends pass an optional formatter from `createMemoriesPersistence` / `createMemoriesLibsqlPersistence` / `createMemoriesTursoServerlessPersistence` options.
- **Vectors:** Not indexed on these chunks in v1 (optional follow-up).

## Graph projections (optional)

Persistence-agnostic layout/source types live in **`@khoralabs/memories-node/projections`**. Backend strategies:

- **SQLite:** `@khoralabs/memories-node/sqlite` — `createSqliteGraphProjectionSource`, `buildNamespaceGraphLayout`, `collectSqliteProjectionInput`, `createMemoriesVisualization`, …
- **libSQL:** `@khoralabs/memories-node/libsql` — `createLibsqlGraphProjectionSource`, async layout helpers, `createLibsqlMemoriesVisualization`, …

UMAP layout, mean-pooled embeddings, and UI preview helpers are **not** part of the persistence contract; implementors may omit them.

## Async persistence

[`MemoriesPersistenceAsync`](./core/persistence/async-types.ts) mirrors the sync interface with `Promise`-returning methods and `withTransaction(fn: () => Promise<T>): Promise<T>`. Use `MemoriesClientAsync` and `mergeMemoryAsync` / `searchAsync` / `deleteMemoryAsync` when implementing remote or non-blocking stores.

**Note:** [`wrapSyncMemoriesPersistenceAsAsync`](./core/persistence/wrap-sync-as-async.ts) does not support a real async transaction—use native async backends (or SQLite’s `createMemoriesPersistenceAsync`) for `mergeMemoryAsync` inside `withTransaction`.

## Conformance tests

New backends should run the shared suite from `@khoralabs/memories-node/testing`:

```ts
import { runMemoriesPersistenceContractTests } from "@khoralabs/memories-node/testing";

runMemoriesPersistenceContractTests("my-backend", () => openMyPersistence());
```

Projection strategies can additionally run `runMemoriesProjectionsContractTests` from the same export.

The harness is async-first (`MemoriesPersistenceAsync` + `mergeMemoryAsync` / `searchAsync` / `deleteMemoryAsync`). Capability-gated suites skip when `MemoriesBackendCapabilities` reports a feature off. Keep SQL/schema/driver unit tests next to the implementation (see each backend’s `contract.test.ts`).
