import type { NamespacePath, NamespacePathPolicy } from "../models/namespace-path";
import type {
  HydratedNeighbor,
  HydratedSourceMapHit,
  NeighborFilter,
} from "../models/neighbor-search-types";
import type { OntologyLabelInstance } from "../models/ontology-label";
import type {
  ContributorAttestation,
  MemoryProvenanceEvent,
  SourceMapBodyParts,
} from "../provenance/index";
import type { SearchAsOf } from "../search-asof";
import type { StateRootDiffEntry, StateTreeMutation } from "../state-tree";
import type { MemoryKind, SourceMap, TextFeatureExportRow } from "./row-schemas";

export type { StateRootDiffEntry, StateTreeMutation };

/** Derived projections queued by {@link MemoriesMutationCore.enqueueSearchIndexOutbox}. */
export type SearchIndexOutboxKind = "memory_search_meta" | "label_props";

export type SearchIndexOutboxItem = {
  id: string;
  namespace: NamespacePath;
  memoryKey: string;
  causeId?: string;
  kind: SearchIndexOutboxKind;
};

/** Audit commit object (ADR 0002); `commitId` is distinct from `stateRootHex`. */
export type MemoryAuditCommit = {
  commitId: string;
  parents: string[];
  stateRootHex: string;
  event: MemoryProvenanceEvent;
  tsCreatedMs: number;
  /** Linear provenance `root_hex` written in the same transaction, when the commit came from `appendProvenanceEvent`. */
  rootHex?: string;
};

/** Timestamp context for writes and validators that use `_ts_created`. */
export type MemoryOpContext = {
  now: number;
  contributor?: ContributorAttestation;
  intentSnapshotId?: string;
};

/**
 * Namespace display metadata for UI (path key + optional alias + description).
 * `alias` null means callers should show {@link namespace}.
 */
export type NamespaceMetadataInfo = {
  namespace: NamespacePath;
  alias: string | null;
  description: string;
  /** Exact-path flag from `namespace_metadata.suppressed` (not ancestor-inferred). */
  suppressed: boolean;
};

/** Options for graph / projection loaders that can surface suppressed memories. */
/** Node/edge totals for one primary namespace (graph-index counts). */
export type GraphNamespaceCounts = {
  nodeCount: number;
  edgeCount: number;
};

/** Feature inventory row for one source map (no text/vector payloads). */
export type SourceMapInventoryItem = {
  sourceKey: string;
  sourceMapId: string;
  contentHash?: string;
  createdAt: number;
  hasText: boolean;
  hasVector: boolean;
};

/** Newest-first provenance event row for timeline UIs. */
export type ProvenanceEventListItem = {
  id: string;
  rootHex: string;
  parentRootHex: string;
  eventType: string;
  createdAt: number;
  event: MemoryProvenanceEvent;
  intentSnapshotId?: string;
};

/** Compact chain tip for tip pickers (no full event blob). */
export type ProvenanceChainLink = {
  rootHex: string;
  parentRootHex: string;
  eventType: string;
  createdAt: number;
  id: string;
};

/** Lexical arm reconstructed as of a provenance tip. */
import type { TipGraphSnapshotV1 } from "../tip-outbox/graph-snapshot";

export type MemoryContentAtRootItem = {
  sourceKey: string;
  text: string;
};

export type MemoryGraphAtRoot = TipGraphSnapshotV1;

export type MemoryVectorAtRootItem = {
  sourceKey: string;
  vector: number[];
};

/**
 * Graph profiling stats for one primary namespace.
 * `labelKinds` histograms use the same visibility set as {@link GraphNamespaceCounts}
 * under `includeSuppressed`. Suppressed breakdown counts the suppressed subset in scope.
 */
export type GraphNamespaceStats = GraphNamespaceCounts & {
  suppressedNodeCount: number;
  suppressedEdgeCount: number;
  labelKinds: {
    nodes: Record<string, number>;
    edges: Record<string, number>;
  };
};

export type IncludeSuppressedOpts = {
  /**
   * When true, include suppressed memories and namespaces (and mark them).
   * Default excludes memory-level suppression and namespaces under a suppressed ancestor.
   */
  includeSuppressed?: boolean;
};

/** Graph edge summary (storage-agnostic shape). */
export type GraphEdgeLink = {
  edgeId: string;
  fromKey: string;
  toKey: string;
  labels: OntologyLabelInstance[];
  /**
   * JSON from the `edges` row (not label-assignment props; those are under {@link labels}).
   * Omitted or null when absent or empty.
   */
  properties?: Record<string, unknown> | null;
  /**
   * When true, visualization keeps `fromKey` → `toKey` (e.g. dash flow, no undirected merge).
   * Set when the stored edge is directed (e.g. merge-created links).
   */
  directed?: boolean;
  /**
   * When true, the edge memory and/or an endpoint node memory is suppressed.
   * Only set when loaders were called with `includeSuppressed: true`.
   */
  suppressed?: boolean;
};

/** Primary graph node for a memory (1:1 with `memories.key` in the reference store). */
export type GraphNode = {
  namespace: NamespacePath;
  memoryKey: string;
  /** Stable graph id (`ids.node(namespace, memoryKey)` in core). */
  nodeId: string;
  labels: OntologyLabelInstance[];
  /** Parsed `nodes.properties`; `null` when absent or empty. */
  properties: Record<string, unknown> | null;
  /** When true, the memory is suppressed. Set when loaded with `includeSuppressed: true`. */
  suppressed?: boolean;
};

/** Mean-pooled embedding per memory for layout (storage-agnostic shape). */
export type GraphMemoryEmbedding = {
  memoryKey: string;
  memoryId: string;
  embedding: number[];
  /** When true, the memory is suppressed. Set when loaded with `includeSuppressed: true`. */
  suppressed?: boolean;
};

export type EdgePreviewPayload = {
  edgeId: string;
  fromKey: string;
  toKey: string;
  labels: OntologyLabelInstance[];
  properties: Record<string, unknown> | null;
};

/**
 * Features the backend exposes for hybrid search and graph expansion.
 * Omitted keys default via {@link resolveMemoriesBackendCapabilities} (see {@link DEFAULT_MEMORIES_BACKEND_CAPABILITIES}).
 */
export type MemoriesBackendCapabilities = {
  lexicalSearch: boolean;
  vectorSearch: boolean;
  /** Exact / linear cosine vector search (`knn`). Backends must opt in. */
  vectorKnnSearch: boolean;
  /** Approximate vector index search (`ann`). Backends must opt in. */
  vectorAnnSearch: boolean;
  neighborIndex: boolean;
  /**
   * When `true`, {@link MemoriesGraphIndex} topology reads are available (edges, labels per namespace, incident edges).
   * When `false`, implementations return empty lists/maps from those methods.
   */
  graphIndex: boolean;
  /** When `true`, retrieval can filter `namespace IN (...)` in one call. When `false`, core merges per-namespace results (RRF). */
  multiNamespaceSearch: boolean;
  /** When `true`, retrieval can run without a namespace predicate (entire DB). Required for `searchEntireDatabase` on `SearchParams`. */
  unscopedSearch: boolean;
  /**
   * When `true`, hybrid search honors `SearchParams.asOf`
   * (memory `_ts_created` bounds). Backends that omit this key are treated as unsupported.
   */
  asOfTimestampMsSearch?: boolean;
  /**
   * When `true`, graph/vector/provenance TipOutbox replay at a provenance `rootHex` is available
   * (`getMemoryGraphAtRootHexAsync`, etc.). Content replay is always via unified TipOutbox.
   */
  tipReplayAtRootHex?: boolean;
  /**
   * When `true`, Prolly/MST state-tree snapshot ops are available (`stateRootHex`; ADR 0002).
   */
  stateRootHex?: boolean;
  /**
   * When `true`, audit uses commit-DAG objects instead of a sync global linear head (ADR 0002).
   */
  auditCommitDag?: boolean;
  /**
   * When `true`, derived search indexes may lag merge until a search-index outbox drain (ADR 0002).
   */
  asyncSearchProjection?: boolean;
};

/** Vector retrieval algorithm: exact (`knn`) or approximate index (`ann`). */
export type VectorSearchMethod = "knn" | "ann";

/** Rank-ordered vector search result; `vectorSearchMethod` omitted on noop. */
export type SearchVectorSourceMapIdsResult = {
  sourceMapIds: string[];
  vectorSearchMethod?: VectorSearchMethod;
};

/**
 * Resolve which vector method to run from an optional caller preference and capabilities.
 * Explicit selection noops when unsupported; omitted prefers ANN then KNN.
 */
export function resolveVectorSearchMethod(
  requested: VectorSearchMethod | undefined,
  caps: Pick<MemoriesBackendCapabilities, "vectorKnnSearch" | "vectorAnnSearch">,
): VectorSearchMethod | undefined {
  if (requested === "ann") return caps.vectorAnnSearch ? "ann" : undefined;
  if (requested === "knn") return caps.vectorKnnSearch ? "knn" : undefined;
  if (caps.vectorAnnSearch) return "ann";
  if (caps.vectorKnnSearch) return "knn";
  return undefined;
}

/**
 * Namespace / scope filter for {@link MemoriesRetrieval} hybrid search.
 *
 * - **`pathSubtree`:** each path is a prefix root on **primary** `memories.namespace` (equality or descendant path).
 * - **`scopeDag`:** each root is a **scope id**; a memory matches if it is attached to any scope `S`
 *   such that some query root `R` satisfies `(R, S)` in the transitive scope closure (ancestor → descendant).
 * - **`exactScope`:** memory matches only if attached to a scope id **equal** to one of the listed scopes (no DAG descent).
 */
export type SearchNamespaceScope =
  | { kind: "unscoped" }
  | { kind: "pathSubtree"; namespaces: readonly NamespacePath[] }
  | { kind: "scopeDag"; roots: readonly NamespacePath[] }
  | { kind: "exactScope"; scopes: readonly NamespacePath[] };

/** Default when {@link MemoriesPersistence.capabilities} is omitted (full-featured backend). */
export const DEFAULT_MEMORIES_BACKEND_CAPABILITIES: MemoriesBackendCapabilities = {
  lexicalSearch: true,
  vectorSearch: true,
  vectorKnnSearch: false,
  vectorAnnSearch: false,
  neighborIndex: true,
  graphIndex: true,
  multiNamespaceSearch: true,
  unscopedSearch: false,
  tipReplayAtRootHex: false,
  stateRootHex: false,
  auditCommitDag: false,
  asyncSearchProjection: false,
};

/** Resolve effective capabilities for merge/search logic. */
export function resolveMemoriesBackendCapabilities(persistence: {
  capabilities?: Partial<MemoriesBackendCapabilities>;
}): MemoriesBackendCapabilities {
  return { ...DEFAULT_MEMORIES_BACKEND_CAPABILITIES, ...persistence.capabilities };
}

/**
 * Transactional writes excluding the dedicated {@link MemoriesGraphMutation} surface (memory rows, features, search-meta, etc.).
 */
export interface MemoriesMutationCore {
  /**
   * Run `fn` inside a single transaction; commit on return, rollback on throw.
   * **Note:** Prefer one outer transaction per merge/delete; nesting depends on the driver.
   */
  withTransaction<T>(fn: () => T): T;

  /**
   * Delete all dependent rows for this memory subtree (features, maps, edges, labels, meta, etc.).
   * **Node:** clears incident graph edges (and thus any edge-attached memories referencing them).
   * **Edge:** clears indexed features and edge label assignments; keeps the `edges` row for merge replace via {@link insertEdge}.
   */
  clearMemorySubtree(
    op: MemoryOpContext,
    input:
      | { memoryKind: "node"; memoryId: string; nodeId: string }
      | { memoryKind: "edge"; memoryId: string; edgeId: string },
  ): void;

  /**
   * Delete features (text/FTS/vector/vec-index) and the source_maps row for one source map.
   * Idempotent when the map is already absent. Does not touch other arms or graph topology.
   */
  clearSourceMapFeatures(op: MemoryOpContext, sourceMapId: string): void;

  /** Upsert root memory row; returns stable ids and creation timestamp field used by validators. */
  upsertMemory(
    op: MemoryOpContext,
    input: {
      namespace: NamespacePath;
      key: string;
      kind?: MemoryKind;
      /** Required when `kind` is `edge` after the graph edge exists. */
      edgeId?: string | null;
    },
  ): { memoryId: string; _ts_created: number };

  /**
   * Resolve graph association for a logical key (`undefined` if no memory row).
   * Node memories infer `nodeId`; edge memories require stored `edge_id`.
   */
  findMemoryAssociation(
    namespace: NamespacePath,
    key: string,
  ):
    | { memoryId: string; kind: "node"; nodeId: string }
    | { memoryId: string; kind: "edge"; edgeId: string }
    | undefined;

  /** Insert a source map row for (memoryId, sourceKey); content items are one map each. */
  insertSourceMap(
    op: MemoryOpContext,
    input: { memoryId: string; sourceKey: string },
  ): { sourceMapId: string };

  /** Attach searchable text for lexical retrieval on a source map. */
  insertLexicalFeature(
    op: MemoryOpContext,
    input: { memoryId: string; sourceMapId: string; text: string },
  ): { textFeatureId: string };

  /** Attach a vector feature and index it for vector search (dimension must match query embeddings). */
  insertVectorFeature(
    op: MemoryOpContext,
    input: { memoryId: string; sourceMapId: string; vector: Float32Array },
  ): { vectorFeatureId: string };

  /** Resolve memory primary key by logical key, or `undefined` if absent. */
  findMemoryIdByKey(namespace: NamespacePath, key: string): string | undefined;

  /** Edge memory `key` for a graph edge id in a namespace, when present. */
  findMemoryKeyByEdgeId?(
    namespace: NamespacePath,
    edgeId: string,
  ): string | undefined | Promise<string | undefined>;

  /** Whether a node row exists (used to validate edge targets). */
  nodeExists(nodeId: string): boolean;

  /**
   * Rebuild search-meta canonical text (and optional vector) for a memory key.
   * **Post:** Meta chunk participates in hybrid search when lexical/vector features exist.
   */
  syncMemorySearchMeta(
    op: MemoryOpContext,
    input: { namespace: NamespacePath; memoryKey: string; metaVector?: Float32Array },
  ): void;

  /**
   * Rebuild lexical label-property chunks for ontology props (node assignments + incident edges).
   * Optional: backends that only support topology meta may omit; the reference persistence implements this.
   */
  syncLabelPropsSearchFeatures?(
    op: MemoryOpContext,
    input: { namespace: NamespacePath; memoryKey: string },
  ): void;

  /** Build canonical meta text for a memory (read during sync). */
  buildCanonicalMemorySearchMetaText(
    op: MemoryOpContext,
    namespace: NamespacePath,
    memoryKey: string,
  ): string;

  /** Upsert vector for the search-meta source map only (batch path after merge). */
  upsertMemorySearchMetaVector(
    op: MemoryOpContext,
    input: { namespace: NamespacePath; memoryKey: string; vector: Float32Array },
  ): void;

  /**
   * Delete root rows after subtree clear.
   * **Node:** memory + primary node.
   * **Edge:** delete the graph `edges` row (CASCADE removes the memory row and features).
   */
  deleteMemoryRootRows(
    input:
      | { memoryKind: "node"; memoryId: string; nodeId: string }
      | { memoryKind: "edge"; edgeId: string },
  ): void;

  /** Whether the memory row is currently suppressed (`false` if absent). */
  isMemorySuppressed(memoryId: string): boolean;

  /** Set or clear the materialized suppression flag (does not append provenance). */
  setMemorySuppressed(op: MemoryOpContext, input: { memoryId: string; suppressed: boolean }): void;

  /**
   * Whether `namespace` is suppressed via its own metadata row or any ancestor path.
   * Creates no rows.
   */
  isNamespaceSuppressed(namespace: NamespacePath): boolean;

  /**
   * Closest covering suppressed namespace for `namespace` (self or ancestor).
   * Longest matching suppressed `namespace_metadata._id`, or `null` when none.
   */
  findClosestSuppressedNamespace(namespace: NamespacePath): string | null;

  /**
   * Ensure a metadata row exists and set/clear its exact-path suppression flag
   * (does not append provenance; does not fan out to children).
   */
  setNamespaceSuppressed(
    op: MemoryOpContext,
    input: { namespace: NamespacePath; suppressed: boolean },
  ): void;

  /** Queue search projection work (needs `asyncSearchProjection`). Same tx as the mutation. */
  enqueueSearchIndexOutbox?(
    op: MemoryOpContext,
    input: {
      namespace: NamespacePath;
      memoryKey: string;
      causeId?: string;
      kinds: readonly SearchIndexOutboxKind[];
    },
  ): { enqueuedIds: string[] };

  /** Apply up to `limit` queued projections; `remaining` counts what is still queued. */
  drainSearchIndexOutbox?(
    op: MemoryOpContext,
    input?: { limit?: number },
  ): { drained: SearchIndexOutboxItem[]; remaining: number };

  /** Replace/upsert user-content leaves in the state tree; returns the new root (needs `stateRootHex`). */
  applyStateTreeMutations?(
    op: MemoryOpContext,
    mutations: readonly StateTreeMutation[],
  ): { stateRootHex?: string };

  /**
   * Append an audit commit row (needs `auditCommitDag`). Same tx as the mutation.
   * `rootHex` pairs the commit with the linear provenance row it was recorded alongside.
   */
  appendAuditCommit?(
    op: MemoryOpContext,
    input: {
      parents: readonly string[];
      stateRootHex: string;
      event: MemoryProvenanceEvent;
      rootHex?: string;
    },
  ): { commitId: string };

  /** Latest provenance chain head (`root_hex`), or `undefined` if empty. */
  getProvenanceHeadRootHex(): string | undefined;

  /**
   * Append one provenance row advancing the linear chain. Must run inside {@link withTransaction}.
   * Stores canonical JSON of `event` in `memory_provenance.event_json`.
   * Returns the new chain head `root_hex`, which is always the linear chain link
   * (`nextProvenanceRoot`). With `auditCommitDag`, adapters also append an audit commit that
   * records this `root_hex`; the commit id is never stored as `root_hex` (ADR 0002).
   */
  appendProvenanceEvent(op: MemoryOpContext, event: MemoryProvenanceEvent): { root_hex: string };

  /**
   * Write raw content to the append-only outbox so point-in-time reconstruction is possible.
   * Must be called inside the same transaction as {@link appendProvenanceEvent}, immediately after.
   * For `MERGE_MEMORY` pass one entry per user content item. For `DELETE_MEMORY` pass `entries: []`.
   * Also appends graph facet snapshots for merge/delete when implemented.
   * Suppress/unsuppress use {@link appendGraphFacetOutbox} directly.
   */
  appendContentOutbox?(
    op: MemoryOpContext,
    input: {
      root_hex: string;
      event_type: "MERGE_MEMORY" | "DELETE_MEMORY";
      namespace: string;
      memoryKey: string;
      entries: ReadonlyArray<{ sourceKey: string; text?: string; vector?: Float32Array }>;
    },
  ): void;

  /** Append graph facet snapshot at the current provenance tip (merge/delete/suppress). */
  appendGraphFacetOutbox?(
    op: MemoryOpContext,
    input: {
      root_hex: string;
      event_type: "MERGE_MEMORY" | "DELETE_MEMORY" | "SUPPRESS_MEMORY" | "UNSUPPRESS_MEMORY";
      namespace: string;
      memoryKey: string;
      edgeId?: string | null;
    },
  ): void;

  /**
   * Persist {@link computeSourceMapContentHash} for one source map row (merge transaction).
   */
  updateSourceMapContentHash(
    op: MemoryOpContext,
    input: { sourceMapId: string } & SourceMapBodyParts,
  ): void;

  /** Primary namespace + logical key for a memory row, if it exists. */
  loadMemoryNamespaceKey(memoryId: string): { namespace: NamespacePath; key: string } | undefined;

  /** Ensure a scope row exists (scope id = namespace-shaped path string). */
  upsertScope(op: MemoryOpContext, input: { scopeId: NamespacePath }): void;

  /** Add DAG edge parent → child; rejects cycles. Rebuilds scope closure. */
  linkScopes(
    op: MemoryOpContext,
    input: { parentScopeId: NamespacePath; childScopeId: NamespacePath },
  ): void;

  /** Remove one scope edge; rebuilds closure. */
  unlinkScopeEdge(
    op: MemoryOpContext,
    input: { parentScopeId: NamespacePath; childScopeId: NamespacePath },
  ): void;

  /** Replace all scope attachments for a memory (dedupe enforced by storage). */
  replaceMemoryScopes(
    op: MemoryOpContext,
    input: { memoryId: string; scopeIds: readonly NamespacePath[] },
  ): void;

  /** Distinct scope ids attached to this memory. */
  listScopesForMemory(memoryId: string): NamespacePath[];

  /**
   * Upsert display metadata for a namespace path (may exist before any memories).
   * Omit `alias` to leave unchanged on update; pass `null` to clear (use key in UI).
   * Omit `description` to leave unchanged on update; default `""` on insert.
   */
  upsertNamespaceMetadata(
    op: MemoryOpContext,
    input: {
      namespace: NamespacePath;
      alias?: string | null;
      description?: string;
    },
  ): void;

  /** Remove namespace metadata row; idempotent if missing. */
  deleteNamespaceMetadata(op: MemoryOpContext, namespace: NamespacePath): void;

  /**
   * Rematerialize memory/node/edge ids and metadata for a path rewrite (`oldNs → newNs` map).
   * Must run inside {@link withTransaction}. Does not append provenance.
   */
  renameNamespacePaths(
    op: MemoryOpContext,
    input: { nsMap: ReadonlyMap<string, string> },
  ): { renamedMemories: number };
}

/** Graph node/edge catalog writes (merge-time). Combined with {@link MemoriesGraphIndex} as {@link MemoriesGraph}. */
export interface MemoriesGraphMutation {
  /**
   * Neighboring memories linked by a graph edge to this node (any primary namespace).
   * Used when syncing search-meta across endpoints after merge.
   */
  listNeighborMemoriesForNode(
    op: MemoryOpContext,
    namespace: NamespacePath,
    nodeId: string,
  ): ReadonlyArray<{ namespace: NamespacePath; key: string }>;

  /** Upsert the primary graph node for a memory key; optional JSON properties on the node. */
  upsertNodeForMemoryKey(
    op: MemoryOpContext,
    input: {
      namespace: NamespacePath;
      memoryKey: string;
      memoryId: string;
      properties?: Record<string, unknown>;
    },
  ): { nodeId: string };

  /** Get or create a catalog row for a node label **kind**; optional JSON Schema text for assignment props. */
  ensureNodeLabel(
    op: MemoryOpContext,
    input: { kind: string; description?: string; schemaJson?: string | null },
  ): string;

  /** Assign props for one node label kind (upserts the single row per node + kind). */
  insertNodeLabelAssignment(
    op: MemoryOpContext,
    input: { nodeId: string; labelId: string; props: Record<string, unknown> },
  ): void;

  /** Insert a directed edge between two nodes; `idParts` encode deduplication identity. */
  insertEdge(
    op: MemoryOpContext,
    input: {
      fromNodeId: string;
      toNodeId: string;
      properties?: Record<string, unknown>;
      idParts: { label: string; fromMemoryId: string; toMemoryId: string };
    },
  ): { edgeId: string };

  ensureEdgeLabel(
    op: MemoryOpContext,
    input: { kind: string; description?: string; schemaJson?: string | null },
  ): string;

  insertEdgeLabelAssignment(
    op: MemoryOpContext,
    input: { edgeId: string; labelId: string; props: Record<string, unknown> },
  ): void;
}

/** Full merge/delete mutation surface: {@link MemoriesMutationCore} plus {@link MemoriesGraphMutation}. */
export type MemoriesMutation = MemoriesMutationCore & MemoriesGraphMutation;

/**
 * Lexical + vector retrieval and hydration for hybrid search.
 * Return lists are **rank-ordered** `source_map` ids (best first); scores are not supplied—RRF uses rank.
 */
export interface MemoriesRetrieval {
  searchLexicalSourceMapIds(input: {
    scope: SearchNamespaceScope;
    text: string;
    limit: number;
    memoryIds?: string[];
    /** Bounds on `memories._ts_created` (backend-dependent). */
    asOf?: SearchAsOf;
    /** When true, include suppressed memories/namespaces in discovery. Default excludes. */
    includeSuppressed?: boolean;
  }): string[];

  searchVectorSourceMapIds(input: {
    scope: SearchNamespaceScope;
    vector: number[];
    limit: number;
    memoryIds?: string[];
    /** Distance upper bound; omit = return top‑k without a distance cutoff. */
    maxVectorDistance?: number;
    /** Bounds on `memories._ts_created` (backend-dependent). */
    asOf?: SearchAsOf;
    /** Resolved method from core; unsupported → empty `sourceMapIds`. */
    method: VectorSearchMethod;
    /** When true, include suppressed memories/namespaces in discovery. Default excludes. */
    includeSuppressed?: boolean;
  }): SearchVectorSourceMapIdsResult;

  hydrateSourceMapHits(sourceMapIds: readonly string[]): HydratedSourceMapHit[];
}

/** Graph neighbor listing for search expansion and filters. */
export interface MemoriesNeighborIndex {
  listNeighborsForMemory<
    EDGE_LABEL extends string = string,
    NODE_LABEL extends string = string,
  >(input: {
    namespace: NamespacePath;
    key: string;
    filters?: NeighborFilter<EDGE_LABEL, NODE_LABEL>;
    /** When true, include suppressed neighbor memories/edges. Default excludes. */
    includeSuppressed?: boolean;
  }): HydratedNeighbor[];

  /** Endpoint node memories for a graph edge (for neighbor expansion when the search root is an edge memory). */
  listNeighborsForEdgeMemory<
    EDGE_LABEL extends string = string,
    NODE_LABEL extends string = string,
  >(input: {
    namespace: NamespacePath;
    edgeId: string;
    filters?: NeighborFilter<EDGE_LABEL, NODE_LABEL>;
    /** When true, include suppressed neighbor memories/edges. Default excludes. */
    includeSuppressed?: boolean;
  }): HydratedNeighbor[];
}

/**
 * Prefetch / export reads (aligned with Smithy persistence ops).
 * {@link listVectorEmbeddingIndexDimensions} returns `[]` when the store cannot infer dimensions (unknown or not applicable).
 */
export interface MemoriesPersistenceReads {
  /**
   * Path-only helper: distinct primary namespaces that currently have memories.
   * Prefer {@link listNamespacesWithMetadata} for UI/catalog listing (alias/description).
   */
  listMemoryNamespaces(): NamespacePath[];

  /**
   * Primary catalog list: union of namespaces that have memories and/or metadata rows, sorted by path.
   * Memory-only keys appear with `alias: null` and empty `description`.
   * Use {@link namespacePathsFromMetadata} when algorithms need path strings only.
   */
  listNamespacesWithMetadata(opts?: IncludeSuppressedOpts): NamespaceMetadataInfo[];

  /**
   * Catalog rows under a path-boundary prefix (`= prefix` or nested under `prefix/`).
   * Same row shape and suppression rules as {@link listNamespacesWithMetadata}.
   */
  listNamespacesWithMetadataUnderPrefix(
    prefix: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): NamespaceMetadataInfo[];

  /**
   * True when at least one catalog path exists under the path-boundary prefix
   * (after the same suppression filter as {@link listNamespacesWithMetadata}).
   */
  namespaceExistsUnderPrefix(prefix: NamespacePath, opts?: IncludeSuppressedOpts): boolean;

  /** Metadata row for one namespace, or `undefined` if none. */
  getNamespaceMetadata(namespace: NamespacePath): NamespaceMetadataInfo | undefined;

  /** Memory keys in one primary namespace (unordered). */
  listMemoryKeysInNamespace(namespace: NamespacePath): string[];

  /** Source map rows for a memory, newest first, capped at `limit`. */
  listSourceMapsForMemory(memoryId: string, limit: number): SourceMap[];

  /**
   * Feature inventory for a memory (newest first, capped at `limit`): ids, hashes, and
   * text/vector presence — no payloads.
   */
  listSourceMapInventoryForMemory(memoryId: string, limit: number): SourceMapInventoryItem[];

  /** Text lines joined with source keys for JSONL sync and similar export paths. */
  listTextFeatureExportRowsForMemory(memoryId: string): TextFeatureExportRow[];

  /** Display text attached to one source map row, truncated to `maxChars` when supplied. */
  getSourceMapTextPreview(sourceMapId: string, maxChars?: number): string | null;

  /**
   * Full joined text for one source map (all text_features, `\n\n`-joined, no truncation).
   * Returns `null` when there are no text features.
   */
  getSourceMapText(sourceMapId: string): string | null;

  /**
   * Vector payload for one source map (newest vector_features row), or `null` when absent.
   * Used by {@link replaceMemoryFeature} to preserve the sibling arm.
   */
  getSourceMapVector(sourceMapId: string): Float32Array | null;

  /**
   * Owning memory coordinates for a source map id (`null` if the map is unknown).
   * Used by HTTP to authorize source-map text reads against the real namespace.
   */
  resolveSourceMapMemory(sourceMapId: string): { namespace: string; key: string } | null;

  /**
   * Distinct embedding widths present in the store's vector indexes (one entry per width in use).
   * Return `[]` when there are no indexed vectors or dimension metadata is unavailable.
   */
  listVectorEmbeddingIndexDimensions(): number[];

  /** Timestamp (`memory_provenance._ts_created`) for a chain link `root_hex`, when known. */
  getProvenanceTimestampMsForRootHex?(rootHex: string): number | undefined;

  /**
   * Newest-first provenance events, optionally filtered by memory `namespace` / `key`
   * via `event_json`. `key` requires `namespace`. Hard-caps `limit` (typical max 100).
   */
  listProvenanceEvents?(input: {
    namespace?: string;
    key?: string;
    edgeId?: string;
    edgeMemoryKey?: string;
    limit: number;
    before?: { createdAt: number; id: string };
  }): ProvenanceEventListItem[];

  /**
   * Newest-first chain tip links (no full `event_json`). Page older than `beforeRootHex`
   * when set. Hard-caps `limit` (typical max 100).
   */
  listProvenanceChain?(input: { limit: number; beforeRootHex?: string }): ProvenanceChainLink[];

  /**
   * Lexical source arms as of a provenance tip (per-arm LWW). Empty when tip unknown,
   * memory deleted at tip, or bodies unavailable (evacuated and not resolvable — e.g. cold miss,
   * or permanently dropped when `allowDropWithoutColdStore` was used).
   */
  getMemoryContentAtRootHex?(
    rootHex: string,
    namespace: string,
    memoryKey: string,
  ): MemoryContentAtRootItem[];

  /** Current state-tree root, or `undefined` when empty (needs `stateRootHex`). */
  getStateRootHex?(): string | undefined;

  /** User content arms at a state root whose bodies still match live storage. */
  getMemoryContentAtStateRootHex?(
    stateRootHex: string,
    namespace?: string,
    memoryKey?: string,
  ): MemoryContentAtRootItem[];

  /** Leaf diff between two state roots; equal buckets are skipped. */
  diffStateRoots?(fromStateRootHex: string, toStateRootHex: string): StateRootDiffEntry[];

  getAuditCommit?(commitId: string): MemoryAuditCommit | undefined;

  /** Latest audit commit id, or `undefined` when no commits exist (needs `auditCommitDag`). */
  getAuditCommitHeadId?(): string | undefined;

  listAuditCommitChildren?(parentCommitId: string): MemoryAuditCommit[];

  /** Graph snapshot as of a provenance tip (TipOutbox `graph` facet). */
  getMemoryGraphAtRootHexAsync?(
    rootHex: string,
    namespace: string,
    memoryKey: string,
  ): Promise<MemoryGraphAtRoot | null>;

  /** Vector arms as of a provenance tip (TipOutbox `vector` facet). */
  getMemoryVectorAtRootHexAsync?(
    rootHex: string,
    namespace: string,
    memoryKey: string,
  ): Promise<MemoryVectorAtRootItem[]>;

  /** Canonical provenance event JSON at a tip (TipOutbox `provenance` facet). */
  getProvenanceEventJsonAtRootHexAsync?(rootHex: string): Promise<string | null>;
}

/**
 * Graph topology reads (optional module; gate with {@link MemoriesBackendCapabilities.graphIndex}).
 * Prefer per-entity methods when querying a single key or edge id; use namespace-wide loaders for bulk.
 * UMAP / text previews / embedding means for layout live in SQLite-only visualization helpers, not here.
 */
export interface MemoriesGraphIndex {
  /** All edges whose endpoints are memories in `namespace` (see storage docs for direction semantics). */
  loadGraphEdgesForNamespace(
    namespace: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): GraphEdgeLink[];

  loadNodeLabelsForNamespace(
    namespace: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): Map<string, OntologyLabelInstance[]>;

  /** Node JSON properties from stored graph nodes (null when absent or empty). */
  loadNodePropertiesForNamespace(
    namespace: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): Map<string, Record<string, unknown> | null>;

  /** Edges incident to the memory key (either endpoint matches). */
  listIncidentGraphEdges(
    namespace: NamespacePath,
    memoryKey: string,
    opts?: IncludeSuppressedOpts,
  ): GraphEdgeLink[];

  /** Ontology labels for one memory’s node; `[]` if none or unknown key. */
  loadNodeLabelsForMemory(namespace: NamespacePath, memoryKey: string): OntologyLabelInstance[];

  /** Parsed JSON from `nodes.properties`; `null` if absent, empty, or unknown memory key. */
  loadNodePropertiesForMemory(
    namespace: NamespacePath,
    memoryKey: string,
  ): Record<string, unknown> | null;

  /** One edge by id; `null` if missing or endpoints are not both in `namespace`. */
  loadGraphEdge(
    namespace: NamespacePath,
    edgeId: string,
    opts?: IncludeSuppressedOpts,
  ): GraphEdgeLink | null;

  /**
   * Full graph node for one memory (labels + properties + ids). Preferred over separate
   * `loadNodeLabelsForMemory` / `loadNodePropertiesForMemory` when you need the whole node.
   * `null` if no memory row exists for `memoryKey` in `namespace`.
   */
  loadGraphNode(
    namespace: NamespacePath,
    memoryKey: string,
    opts?: IncludeSuppressedOpts,
  ): GraphNode | null;

  /** Node memory keys in `namespace` that are currently suppressed. */
  listSuppressedNodeKeysForNamespace(namespace: NamespacePath): string[];

  /**
   * Efficient node/edge totals for one primary namespace (not subtree).
   * Visibility matches {@link loadGraphEdgesForNamespace} / node loaders.
   */
  countGraphForNamespace(
    namespace: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): GraphNamespaceCounts;

  /**
   * Counts plus suppressed breakdown and ontology label-kind histograms
   * for one primary namespace (not subtree).
   */
  statsGraphForNamespace(
    namespace: NamespacePath,
    opts?: IncludeSuppressedOpts,
  ): GraphNamespaceStats;
}

/** Graph topology reads + graph writes ({@link MemoriesGraphIndex} & {@link MemoriesGraphMutation}). */
export type MemoriesGraph = MemoriesGraphIndex & MemoriesGraphMutation;

/**
 * Core storage: {@link MemoriesMutationCore} + {@link MemoriesRetrieval} + {@link MemoriesNeighborIndex} + {@link MemoriesPersistenceReads} + {@link MemoriesGraph}.
 * Equivalent to {@link MemoriesMutation} & … & {@link MemoriesGraphIndex} (same flat method set as before).
 * Optional {@link MemoriesBackendCapabilities} declares MVP subsets.
 */
export type MemoriesPersistence = MemoriesMutationCore &
  MemoriesRetrieval &
  MemoriesNeighborIndex &
  MemoriesPersistenceReads &
  MemoriesGraph & {
    capabilities?: MemoriesBackendCapabilities;
    /**
     * Host write policy for namespace path depth/length.
     * Defaults apply when omitted ({@link DEFAULT_NAMESPACE_PATH_POLICY}).
     */
    namespacePathPolicy?: NamespacePathPolicy;
  };

/** Core persistence passed to merge / search / delete APIs. */
export type MemoriesRuntimeCtx = { persistence: MemoriesPersistence };
