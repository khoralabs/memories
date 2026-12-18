$version: "2"

namespace khora.memories

use smithy.api#Document
use smithy.api#Unit

@documentation("""
Lexical mutation + catalog + edges + search-meta (text path) + lexical retrieval + hydrate.
Minimum profile for a lexical-only backend: typically **Core** + **MemoriesPersistenceReads**.

Also includes suppress flag setters/readers (public Suppress*/Unsuppress*), ClearSourceMapFeatures
(for ReplaceMemoryFeature), and AppendGraphFacetOutbox (suppress/unsuppress tip snapshots).
**TS binding:** clear/delete subtree targets use `memoryKind: "node" | "edge"` instead of Smithy unions.
""")
service MemoriesPersistenceCore {
    version: "2026-11-24"
    operations: [
        WithTransaction
        ListNeighborMemoriesForNode
        ClearMemorySubtree
        ClearSourceMapFeatures
        UpsertMemory
        UpsertNodeForMemoryKey
        LoadMemoryNamespaceKey
        UpsertScope
        LinkScopes
        UnlinkScopeEdge
        ReplaceMemoryScopes
        ListScopesForMemory
        UpsertNamespaceMetadata
        DeleteNamespaceMetadata
        RenameNamespacePaths
        InsertSourceMap
        InsertLexicalFeature
        EnsureNodeLabel
        InsertNodeLabelAssignment
        FindMemoryIdByKey
        FindMemoryAssociation
        FindMemoryKeyByEdgeId
        NodeExists
        InsertEdge
        EnsureEdgeLabel
        InsertEdgeLabelAssignment
        SyncMemorySearchMeta
        BuildCanonicalMemorySearchMetaText
        DeleteMemoryRootRows
        IsMemorySuppressed
        SetMemorySuppressed
        IsNamespaceSuppressed
        FindClosestSuppressedNamespace
        SetNamespaceSuppressed
        GetProvenanceHeadRootHex
        AppendProvenanceEvent
        AppendContentOutbox
        AppendGraphFacetOutbox
        UpdateSourceMapContentHash
        SearchLexicalSourceMapIds
        HydrateSourceMapHits
    ]
}

@documentation("""
Vector features, hybrid meta vector upsert, vector search, and embedding-dimension introspection.
Omit entire module when `vectorSearch` is `false`.
""")
service MemoriesPersistenceVector {
    version: "2026-07-21"
    operations: [
        InsertVectorFeature
        UpsertMemorySearchMetaVector
        SearchVectorSourceMapIds
        ListVectorEmbeddingIndexDimensions
    ]
}

@documentation("""
Neighbor listing for search expansion and filters. Omit when `neighborIndex` is `false`.
""")
service MemoriesPersistenceNeighbors {
    version: "2026-07-21"
    operations: [
        ListNeighborsForMemory
        ListNeighborsForEdgeMemory
    ]
}

@documentation("""
Label-props lexical chunks for ontology props search. Optional; omit if unsupported.
""")
service MemoriesPersistenceLabelProps {
    version: "2026-07-21"
    operations: [
        SyncLabelPropsSearchFeatures
    ]
}

@documentation("""
Prefetch and export reads (not required for minimal in-process stores, but common for tooling).
TipReplay reads (**GetMemoryGraphAtRootHex**, **GetMemoryVectorAtRootHex**, **GetProvenanceEventJsonAtRootHex**)
are optional and gated by `tipReplayAtRootHex` (TS method names end in `Async`).
""")
service MemoriesPersistenceReads {
    version: "2026-11-24"
    operations: [
        ListMemoryNamespaces
        ListNamespacesWithMetadata
        ListNamespacesWithMetadataUnderPrefix
        NamespaceExistsUnderPrefix
        GetNamespaceMetadata
        ListMemoryKeysInNamespace
        ListSourceMapsForMemory
        ListSourceMapInventoryForMemory
        ListTextFeatureExportRowsForMemory
        GetSourceMapTextPreview
        GetSourceMapText
        GetSourceMapVector
        ResolveSourceMapMemory
        GetProvenanceTimestampMsForRootHex
        ListProvenanceEvents
        ListProvenanceChain
        GetMemoryContentAtRootHex
        GetMemoryGraphAtRootHex
        GetMemoryVectorAtRootHex
        GetProvenanceEventJsonAtRootHex
    ]
}

@documentation("""
**Full persistence surface:** union of **MemoriesPersistenceCore**, **MemoriesPersistenceVector**,
**MemoriesPersistenceNeighbors**, **MemoriesPersistenceLabelProps**, and **MemoriesPersistenceReads**
(same operation shapes). Operation order is stable for diff-friendly specs. Use this service id for
“full adapter” or codegen that expect a single aggregate.

**Capability modules:** Implementors may conform to a subset; see the module services above. Hosts expose
optional **MemoriesBackendCapabilities** alongside operations (not modeled as RPC). TypeScript interfaces:
`MemoriesPersistence` (and capability slices) in `@khoralabs/memories-node`; public API in `@khoralabs/memories-node`.

**Capability matrix (modules ↔ `MemoriesBackendCapabilities`):**
- **MemoriesPersistenceCore** — baseline for merge/delete + lexical search + hydrate + suppress flags + ClearSourceMapFeatures.
- **MemoriesPersistenceVector** — omit when `vectorSearch` is `false`.
- **MemoriesPersistenceNeighbors** — omit when `neighborIndex` is `false`.
- **Graph topology reads** (`MemoriesGraphIndex` in TS on `MemoriesPersistence`) — **LoadGraphEdgesForNamespace**, **LoadNodeLabelsForNamespace**, **LoadNodePropertiesForNamespace**, **ListIncidentGraphEdges**, **LoadNodeLabelsForMemory**, **LoadNodePropertiesForMemory**, **LoadGraphEdge**, **LoadGraphNode**, **CountGraphForNamespace**, **StatsGraphForNamespace**, **ListSuppressedNodeKeysForNamespace** — omit when `graphIndex` is `false`.
- **MemoriesPersistenceLabelProps** — optional (`syncLabelPropsSearchFeatures?` in TS).
- **MemoriesPersistenceReads** — prefetch/export; commonly implemented with Core.
- **AppendContentOutbox** / **AppendGraphFacetOutbox** / **GetProvenanceTimestampMsForRootHex** / **ListProvenanceEvents** / **ListProvenanceChain** / **GetMemoryContentAtRootHex** / tipReplay reads — optional methods in TS (`?`).
- **tipReplayAtRootHex** — when true, **GetMemoryGraphAtRootHex**, **GetMemoryVectorAtRootHex**, **GetProvenanceEventJsonAtRootHex** are available (TS `*Async` names).
- **stateRootHex** — when true, **GetStateRootHex**, **ApplyStateTreeMutations**, **GetMemoryContentAtStateRootHex**, **DiffStateRoots** (Prolly/MST snapshot identity; ADR 0002).
- **auditCommitDag** — when true, **AppendAuditCommit**, **GetAuditCommit**, **GetAuditCommitHeadId**, **ListAuditCommitChildren** (non-linear audit alongside the linear `root_hex` chain).
- **asyncSearchProjection** — when true, **EnqueueSearchIndexOutbox** / **DrainSearchIndexOutbox**; merge need not sync `__mem_search_meta__` inline.

`multiNamespaceSearch`, `unscopedSearch`, and `asOfTimestampMsSearch` constrain search **behavior**, not operation membership.

**Transactions:** Prefer one outer transaction per merge/delete. Nesting depends on the driver.

**clearMemorySubtree** vs **DeleteMemoryRootRows:** subtree clear removes dependents while roots may remain until root delete. Both take a **node** vs **edge** discriminant (`memoryKind`). Delete is idempotent if already absent.

**Search-meta:** reserved `source_key` for hybrid meta chunk; **SyncMemorySearchMeta** rebuilds canonical text and optional vector.

**Label-props chunks (optional):** reserved `__mem_nl_props__*` / `__mem_edge_props__*` keys; **SyncLabelPropsSearchFeatures** runs after meta sync for invalidated keys when implemented.

**Async:** Mirror with Promise/async method signatures in language bindings.

**Read helpers:** **ListMemoryNamespaces**, **ListNamespacesWithMetadata**, **GetNamespaceMetadata**, **ListSourceMapsForMemory**, **ListTextFeatureExportRowsForMemory**, **GetSourceMapTextPreview**, **GetSourceMapText**, **GetSourceMapVector**, **ResolveSourceMapMemory**. **ListVectorEmbeddingIndexDimensions** returns empty when dimension metadata is unavailable or not applicable. Public **ReplaceMemoryFeature** (sibling-arm preserve) is modeled on `MemoriesPublic` and implemented in `@khoralabs/memories-node` / HTTP `POST /databases/source-map/replace`; provenance is recorded as **MERGE_MEMORY** (no separate event kind).

**Provenance + source-map digests (shipped):** **GetProvenanceHeadRootHex**, **AppendProvenanceEvent** (returns new `rootHex`), optional **AppendContentOutbox** (merge/delete), optional **AppendGraphFacetOutbox** (merge/delete/suppress), tipReplay reads, **GetProvenanceTimestampMsForRootHex**, **ListProvenanceEvents**, **ListProvenanceChain**, **GetMemoryContentAtRootHex**, and **UpdateSourceMapContentHash** back the **linear** SHA-256 mutation log (`memory_provenance`) and nullable **`source_maps.content_hash`** body commitments. Event shapes are **MemoryProvenanceEvent** with required in-JSON `kind`. Normative leaf/link hashing lives in `@khoralabs/memories-node/provenance`. Content-at-root is per-arm LWW; cold-evacuated bodies resolve when a cold store is configured.

**Scale target (ADR 0002):** Prolly/MST **stateRootHex** for order-independent snapshot identity, diff, and reconstruct; **audit commit DAG** (`parents[]` + `stateRootHex` + event) instead of a sync global linear head; **async search-index outbox** for `__mem_search_meta__` / FTS / vectors. Linear **AppendProvenanceEvent** remains until adapters advertise `stateRootHex` / `auditCommitDag` / `asyncSearchProjection`. Do not treat a Merkle rollup of linear partition heads as the public snapshot root.
""")
service MemoriesPersistenceService {
    version: "2026-11-24"
    operations: [
        WithTransaction
        ListNeighborMemoriesForNode
        ClearMemorySubtree
        ClearSourceMapFeatures
        UpsertMemory
        UpsertNodeForMemoryKey
        LoadMemoryNamespaceKey
        UpsertScope
        LinkScopes
        UnlinkScopeEdge
        ReplaceMemoryScopes
        ListScopesForMemory
        UpsertNamespaceMetadata
        DeleteNamespaceMetadata
        RenameNamespacePaths
        InsertSourceMap
        InsertLexicalFeature
        InsertVectorFeature
        EnsureNodeLabel
        InsertNodeLabelAssignment
        FindMemoryIdByKey
        FindMemoryAssociation
        FindMemoryKeyByEdgeId
        NodeExists
        InsertEdge
        EnsureEdgeLabel
        InsertEdgeLabelAssignment
        SyncMemorySearchMeta
        SyncLabelPropsSearchFeatures
        BuildCanonicalMemorySearchMetaText
        UpsertMemorySearchMetaVector
        DeleteMemoryRootRows
        IsMemorySuppressed
        SetMemorySuppressed
        IsNamespaceSuppressed
        FindClosestSuppressedNamespace
        SetNamespaceSuppressed
        GetProvenanceHeadRootHex
        AppendProvenanceEvent
        AppendContentOutbox
        AppendGraphFacetOutbox
        UpdateSourceMapContentHash
        SearchLexicalSourceMapIds
        SearchVectorSourceMapIds
        HydrateSourceMapHits
        ListNeighborsForMemory
        ListNeighborsForEdgeMemory
        ListMemoryNamespaces
        ListNamespacesWithMetadata
        ListNamespacesWithMetadataUnderPrefix
        NamespaceExistsUnderPrefix
        GetNamespaceMetadata
        ListMemoryKeysInNamespace
        ListSourceMapsForMemory
        ListSourceMapInventoryForMemory
        ListTextFeatureExportRowsForMemory
        GetSourceMapTextPreview
        GetSourceMapText
        GetSourceMapVector
        ResolveSourceMapMemory
        GetProvenanceTimestampMsForRootHex
        ListProvenanceEvents
        ListProvenanceChain
        GetMemoryContentAtRootHex
        GetMemoryGraphAtRootHex
        GetMemoryVectorAtRootHex
        GetProvenanceEventJsonAtRootHex
        ListVectorEmbeddingIndexDimensions
        LoadGraphEdgesForNamespace
        LoadNodeLabelsForNamespace
        LoadNodePropertiesForNamespace
        ListIncidentGraphEdges
        LoadNodeLabelsForMemory
        LoadNodePropertiesForMemory
        LoadGraphEdge
        LoadGraphNode
        ListSuppressedNodeKeysForNamespace
        CountGraphForNamespace
        StatsGraphForNamespace
        GetStateRootHex
        ApplyStateTreeMutations
        GetMemoryContentAtStateRootHex
        DiffStateRoots
        AppendAuditCommit
        GetAuditCommit
        GetAuditCommitHeadId
        ListAuditCommitChildren
        EnqueueSearchIndexOutbox
        DrainSearchIndexOutbox
    ]
}

@documentation("""
Prolly/MST state-tree snapshot ops. Omit unless `stateRootHex` capability is true (ADR 0002).
""")
service MemoriesPersistenceStateRoot {
    version: "2026-11-24"
    operations: [
        GetStateRootHex
        ApplyStateTreeMutations
        GetMemoryContentAtStateRootHex
        DiffStateRoots
    ]
}

@documentation("""
Non-linear audit commits (`parents` + `stateRootHex` + event). Omit unless `auditCommitDag` is true.
""")
service MemoriesPersistenceAuditCommits {
    version: "2026-11-24"
    operations: [
        AppendAuditCommit
        GetAuditCommit
        GetAuditCommitHeadId
        ListAuditCommitChildren
    ]
}

@documentation("""
Derived search-index outbox (not TipOutbox). Omit unless `asyncSearchProjection` is true.
""")
service MemoriesPersistenceSearchProjection {
    version: "2026-11-24"
    operations: [
        EnqueueSearchIndexOutbox
        DrainSearchIndexOutbox
    ]
}

@documentation("""
Host-native: run callback body in one ACID transaction; commit on success, rollback on error.
Not a serializable wire operation in v1.

In-process adapters implement this with their driver’s transaction primitive.
""")
operation WithTransaction {
    input: WithTransactionInput
    output: WithTransactionOutput
}

structure WithTransactionInput {}

structure WithTransactionOutput {
    committed: Boolean
}

structure NeighborMemoryRef {
    namespace: MemoryNamespace
    key: String
}

list NeighborMemoryRefList {
    member: NeighborMemoryRef
}

operation ListNeighborMemoriesForNode {
    input: ListNeighborMemoriesForNodeInput
    output: ListNeighborMemoriesForNodeOutput
}

structure ListNeighborMemoriesForNodeInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    nodeId: String
}

structure ListNeighborMemoriesForNodeOutput {
    neighbors: NeighborMemoryRefList
}

operation ClearMemorySubtree {
    input: ClearMemorySubtreeInput
    output: ClearMemorySubtreeOutput
}

/// Discriminated target: node (clears incident edges) vs edge (clears features; keeps edges row for replace).
union ClearMemorySubtreeTarget {
    node: ClearMemorySubtreeNodeTarget
    edge: ClearMemorySubtreeEdgeTarget
}

structure ClearMemorySubtreeNodeTarget {
    memoryId: String
    nodeId: String
}

structure ClearMemorySubtreeEdgeTarget {
    memoryId: String
    edgeId: String
}

structure ClearMemorySubtreeInput {
    op: MemoryOpContext
    target: ClearMemorySubtreeTarget
}

structure ClearMemorySubtreeOutput {}

@documentation("""
Delete features (text/FTS/vector/vec-index) and the source_maps row for one source map.
Idempotent when the map is already absent. Does not touch other arms or graph topology.
Used by public **ReplaceMemoryFeature**.
""")
operation ClearSourceMapFeatures {
    input: ClearSourceMapFeaturesInput
    output: ClearSourceMapFeaturesOutput
}

structure ClearSourceMapFeaturesInput {
    op: MemoryOpContext
    sourceMapId: String
}

structure ClearSourceMapFeaturesOutput {}

operation UpsertMemory {
    input: UpsertMemoryInput
    output: UpsertMemoryOutput
}

enum MemoryKind {
    @enumValue("node")
    NODE

    @enumValue("edge")
    EDGE
}

structure UpsertMemoryInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    key: String
    /// Defaults to `node` in storage when omitted.
    kind: MemoryKind
    /// Required when `kind` is `edge` after the graph edge exists.
    edgeId: String
}

structure UpsertMemoryOutput {
    memoryId: String
    _ts_created: Long
}

operation UpsertNodeForMemoryKey {
    input: UpsertNodeForMemoryKeyInput
    output: UpsertNodeForMemoryKeyOutput
}

structure UpsertNodeForMemoryKeyInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    memoryKey: String
    memoryId: String
    properties: Document
}

structure UpsertNodeForMemoryKeyOutput {
    nodeId: String
}

operation LoadMemoryNamespaceKey {
    input: LoadMemoryNamespaceKeyInput
    output: LoadMemoryNamespaceKeyOutput
}

structure LoadMemoryNamespaceKeyInput {
    memoryId: String
}

structure LoadMemoryNamespaceKeyOutput {
    namespace: MemoryNamespace
    key: String
}

operation UpsertScope {
    input: UpsertScopeInput
    output: UpsertScopeOutput
}

structure UpsertScopeInput {
    op: MemoryOpContext
    scopeId: MemoryNamespace
}

structure UpsertScopeOutput {}

operation UpsertNamespaceMetadata {
    input: UpsertNamespaceMetadataInput
    output: UpsertNamespaceMetadataOutput
}

structure UpsertNamespaceMetadataInput {
    @required
    namespace: MemoryNamespace
    /// Soft-rename label. Pass null to clear (UI uses key). Omit on update to leave unchanged.
    /// Wire field is `alias` (DB column remains `display_name`).
    alias: String
    description: String
}

structure UpsertNamespaceMetadataOutput {}

operation DeleteNamespaceMetadata {
    input: DeleteNamespaceMetadataInput
    output: DeleteNamespaceMetadataOutput
}

structure DeleteNamespaceMetadataInput {
    @required
    namespace: MemoryNamespace
}

structure DeleteNamespaceMetadataOutput {}

operation RenameNamespacePaths {
    input: RenameNamespacePathsInput
    output: RenameNamespacePathsOutput
}

structure RenameNamespacePathsInput {
    op: MemoryOpContext
    /// Old namespace path → new namespace path (TS: `ReadonlyMap<string, string>`).
    nsMap: StringStringMap
}

structure RenameNamespacePathsOutput {
    renamedMemories: Integer
}

operation LinkScopes {
    input: LinkScopesInput
    output: LinkScopesOutput
}

structure LinkScopesInput {
    op: MemoryOpContext
    parentScopeId: MemoryNamespace
    childScopeId: MemoryNamespace
}

structure LinkScopesOutput {}

operation UnlinkScopeEdge {
    input: UnlinkScopeEdgeInput
    output: UnlinkScopeEdgeOutput
}

structure UnlinkScopeEdgeInput {
    op: MemoryOpContext
    parentScopeId: MemoryNamespace
    childScopeId: MemoryNamespace
}

structure UnlinkScopeEdgeOutput {}

operation ReplaceMemoryScopes {
    input: ReplaceMemoryScopesInput
    output: ReplaceMemoryScopesOutput
}

structure ReplaceMemoryScopesInput {
    op: MemoryOpContext
    memoryId: String
    scopeIds: MemoryNamespaceList
}

structure ReplaceMemoryScopesOutput {}

operation ListScopesForMemory {
    input: ListScopesForMemoryInput
    output: ListScopesForMemoryOutput
}

structure ListScopesForMemoryInput {
    memoryId: String
}

structure ListScopesForMemoryOutput {
    scopes: MemoryNamespaceList
}

operation InsertSourceMap {
    input: InsertSourceMapInput
    output: InsertSourceMapOutput
}

structure InsertSourceMapInput {
    op: MemoryOpContext
    memoryId: String
    sourceKey: String
}

structure InsertSourceMapOutput {
    sourceMapId: String
}

@documentation("""
Attach searchable text for lexical retrieval on the source map.
""")
operation InsertLexicalFeature {
    input: InsertLexicalFeatureInput
    output: InsertLexicalFeatureOutput
}

structure InsertLexicalFeatureInput {
    op: MemoryOpContext
    memoryId: String
    sourceMapId: String
    text: String
}

structure InsertLexicalFeatureOutput {
    textFeatureId: String
}

@documentation("""
Attach an embedding vector and index it for similarity search (dimension must match query vectors).
""")
operation InsertVectorFeature {
    input: InsertVectorFeatureInput
    output: InsertVectorFeatureOutput
}

structure InsertVectorFeatureInput {
    op: MemoryOpContext
    memoryId: String
    sourceMapId: String
    vector: DoubleList
}

structure InsertVectorFeatureOutput {
    vectorFeatureId: String
}

operation EnsureNodeLabel {
    input: EnsureNodeLabelInput
    output: EnsureNodeLabelOutput
}

structure EnsureNodeLabelInput {
    op: MemoryOpContext
    kind: String
    description: String
    /// Serialized JSON Schema (Draft 2020-12) for assignment `props`, or empty when unset.
    schemaJson: String
}

structure EnsureNodeLabelOutput {
    labelId: String
}

operation InsertNodeLabelAssignment {
    input: InsertNodeLabelAssignmentInput
    output: InsertNodeLabelAssignmentOutput
}

structure InsertNodeLabelAssignmentInput {
    op: MemoryOpContext
    nodeId: String
    labelId: String
    props: Document
}

structure InsertNodeLabelAssignmentOutput {}

operation FindMemoryIdByKey {
    input: FindMemoryIdByKeyInput
    output: FindMemoryIdByKeyOutput
}

structure FindMemoryIdByKeyInput {
    namespace: MemoryNamespace
    key: String
}

structure FindMemoryIdByKeyOutput {
    memoryId: String
}

@documentation("""
Resolve graph association for a logical key (`undefined` / omitted output when no memory row).
Node memories infer `nodeId`; edge memories require stored `edge_id`.
""")
operation FindMemoryAssociation {
    input: FindMemoryAssociationInput
    output: FindMemoryAssociationOutput
}

structure FindMemoryAssociationInput {
    namespace: MemoryNamespace
    key: String
}

union MemoryAssociation {
    node: MemoryAssociationNode
    edge: MemoryAssociationEdge
}

structure MemoryAssociationNode {
    memoryId: String
    nodeId: String
}

structure MemoryAssociationEdge {
    memoryId: String
    edgeId: String
}

structure FindMemoryAssociationOutput {
    /// Omitted when no memory exists for the key.
    association: MemoryAssociation
}

@documentation("""
Edge memory `key` for a graph edge id in a namespace, when present.
Optional on implementors (`findMemoryKeyByEdgeId?` in TS).
""")
operation FindMemoryKeyByEdgeId {
    input: FindMemoryKeyByEdgeIdInput
    output: FindMemoryKeyByEdgeIdOutput
}

structure FindMemoryKeyByEdgeIdInput {
    namespace: MemoryNamespace
    edgeId: String
}

structure FindMemoryKeyByEdgeIdOutput {
    /// Omitted when no edge memory exists for the edge id.
    key: String
}

operation NodeExists {
    input: NodeExistsInput
    output: NodeExistsOutput
}

structure NodeExistsInput {
    nodeId: String
}

structure NodeExistsOutput {
    exists: Boolean
}

operation InsertEdge {
    input: InsertEdgeInput
    output: InsertEdgeOutput
}

structure InsertEdgeInput {
    op: MemoryOpContext
    fromNodeId: String
    toNodeId: String
    properties: Document
    idParts: InsertEdgeIdParts
}

structure InsertEdgeOutput {
    edgeId: String
}

operation EnsureEdgeLabel {
    input: EnsureEdgeLabelInput
    output: EnsureEdgeLabelOutput
}

structure EnsureEdgeLabelInput {
    op: MemoryOpContext
    kind: String
    description: String
    schemaJson: String
}

structure EnsureEdgeLabelOutput {
    labelId: String
}

operation InsertEdgeLabelAssignment {
    input: InsertEdgeLabelAssignmentInput
    output: InsertEdgeLabelAssignmentOutput
}

structure InsertEdgeLabelAssignmentInput {
    op: MemoryOpContext
    edgeId: String
    labelId: String
    props: Document
}

structure InsertEdgeLabelAssignmentOutput {}

operation SyncMemorySearchMeta {
    input: SyncMemorySearchMetaInput
    output: SyncMemorySearchMetaOutput
}

structure SyncMemorySearchMetaInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    memoryKey: String
    metaVector: DoubleList
}

structure SyncMemorySearchMetaOutput {}

@documentation("""
Optional on implementors (omit on backends that only support topology meta).

Remove prior label-props source_map rows for the memory, then insert fresh lexical chunks from ontology props.
""")
operation SyncLabelPropsSearchFeatures {
    input: SyncLabelPropsSearchFeaturesInput
    output: SyncLabelPropsSearchFeaturesOutput
}

structure SyncLabelPropsSearchFeaturesInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    memoryKey: String
}

structure SyncLabelPropsSearchFeaturesOutput {}

operation BuildCanonicalMemorySearchMetaText {
    input: BuildCanonicalMemorySearchMetaTextInput
    output: BuildCanonicalMemorySearchMetaTextOutput
}

structure BuildCanonicalMemorySearchMetaTextInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    memoryKey: String
}

structure BuildCanonicalMemorySearchMetaTextOutput {
    text: String
}

operation UpsertMemorySearchMetaVector {
    input: UpsertMemorySearchMetaVectorInput
    output: UpsertMemorySearchMetaVectorOutput
}

structure UpsertMemorySearchMetaVectorInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    memoryKey: String
    vector: DoubleList
}

structure UpsertMemorySearchMetaVectorOutput {}

operation DeleteMemoryRootRows {
    input: DeleteMemoryRootRowsInput
    output: DeleteMemoryRootRowsOutput
}

/// Node: delete memory + primary node. Edge: delete graph `edges` row (CASCADE removes memory + features).
union DeleteMemoryRootRowsTarget {
    node: DeleteMemoryRootRowsNodeTarget
    edge: DeleteMemoryRootRowsEdgeTarget
}

structure DeleteMemoryRootRowsNodeTarget {
    memoryId: String
    nodeId: String
}

structure DeleteMemoryRootRowsEdgeTarget {
    edgeId: String
}

structure DeleteMemoryRootRowsInput {
    target: DeleteMemoryRootRowsTarget
}

structure DeleteMemoryRootRowsOutput {}

operation IsMemorySuppressed {
    input: IsMemorySuppressedInput
    output: IsMemorySuppressedOutput
}

structure IsMemorySuppressedInput {
    memoryId: String
}

structure IsMemorySuppressedOutput {
    /// `false` if the memory is absent.
    suppressed: Boolean
}

operation SetMemorySuppressed {
    input: SetMemorySuppressedInput
    output: SetMemorySuppressedOutput
}

structure SetMemorySuppressedInput {
    op: MemoryOpContext
    memoryId: String
    suppressed: Boolean
}

structure SetMemorySuppressedOutput {}

operation IsNamespaceSuppressed {
    input: IsNamespaceSuppressedInput
    output: IsNamespaceSuppressedOutput
}

structure IsNamespaceSuppressedInput {
    namespace: MemoryNamespace
}

structure IsNamespaceSuppressedOutput {
    /// True when the namespace or any ancestor path is suppressed.
    suppressed: Boolean
}

operation FindClosestSuppressedNamespace {
    input: FindClosestSuppressedNamespaceInput
    output: FindClosestSuppressedNamespaceOutput
}

structure FindClosestSuppressedNamespaceInput {
    namespace: MemoryNamespace
}

structure FindClosestSuppressedNamespaceOutput {
    /// Longest matching suppressed `namespace_metadata` path, or omitted when none.
    namespace: MemoryNamespace
}

operation SetNamespaceSuppressed {
    input: SetNamespaceSuppressedInput
    output: SetNamespaceSuppressedOutput
}

structure SetNamespaceSuppressedInput {
    op: MemoryOpContext
    namespace: MemoryNamespace
    suppressed: Boolean
}

structure SetNamespaceSuppressedOutput {}

@documentation("Returns rank-ordered source_map ids (best first); RRF consumes rank only, not scores.")
operation SearchLexicalSourceMapIds {
    input: SearchLexicalSourceMapIdsInput
    output: SearchLexicalSourceMapIdsOutput
}

structure SearchLexicalSourceMapIdsInput {
    scope: SearchNamespaceScope
    text: String
    limit: Integer
    memoryIds: StringList
    /// Bounds on `memories._ts_created` (backend-dependent).
    asOf: SearchAsOf
    /// When true, include suppressed memories/namespaces. Default excludes.
    includeSuppressed: Boolean
}

structure SearchLexicalSourceMapIdsOutput {
    sourceMapIds: StringList
}

@documentation("Returns rank-ordered source_map ids (best first).")
operation SearchVectorSourceMapIds {
    input: SearchVectorSourceMapIdsInput
    output: SearchVectorSourceMapIdsOutput
}

structure SearchVectorSourceMapIdsInput {
    scope: SearchNamespaceScope
    vector: DoubleList
    limit: Integer
    memoryIds: StringList
    /// Distance upper bound; omit = top-k without a distance cutoff.
    maxVectorDistance: Double
    /// Bounds on `memories._ts_created` (backend-dependent).
    asOf: SearchAsOf
    /// Resolved method from core (`knn` or `ann`). Unsupported → empty ids.
    method: VectorSearchMethod
    /// When true, include suppressed memories/namespaces. Default excludes.
    includeSuppressed: Boolean
}

structure SearchVectorSourceMapIdsOutput {
    sourceMapIds: StringList
    /// Method that ran; omit when noop (unsupported method).
    vectorSearchMethod: VectorSearchMethod
}

operation HydrateSourceMapHits {
    input: HydrateSourceMapHitsInput
    output: HydrateSourceMapHitsOutput
}

structure HydrateSourceMapHitsInput {
    sourceMapIds: StringList
}

structure HydrateSourceMapHitsOutput {
    hits: HydratedSourceMapHitList
}

operation ListNeighborsForMemory {
    input: ListNeighborsForMemoryInput
    output: ListNeighborsForMemoryOutput
}

structure ListNeighborsForMemoryInput {
    namespace: MemoryNamespace
    key: String
    filters: NeighborFilter
    /// When true, include suppressed neighbor memories/edges. Default excludes.
    includeSuppressed: Boolean
}

structure ListNeighborsForMemoryOutput {
    neighbors: HydratedNeighborList
}

@documentation("""
Endpoint node memories for a graph edge (neighbor expansion when the search root is an edge memory).
""")
operation ListNeighborsForEdgeMemory {
    input: ListNeighborsForEdgeMemoryInput
    output: ListNeighborsForEdgeMemoryOutput
}

structure ListNeighborsForEdgeMemoryInput {
    namespace: MemoryNamespace
    edgeId: String
    filters: NeighborFilter
    /// When true, include suppressed neighbor memories/edges. Default excludes.
    includeSuppressed: Boolean
}

structure ListNeighborsForEdgeMemoryOutput {
    neighbors: HydratedNeighborList
}

operation ListMemoryNamespaces {
    input: Unit
    output: ListMemoryNamespacesOutput
}

structure ListMemoryNamespacesOutput {
    /// Distinct primary memory namespaces, sorted for stable UI.
    namespaces: MemoryNamespaceList
}

operation ListNamespacesWithMetadata {
    input: ListNamespacesWithMetadataInput
    output: ListNamespacesWithMetadataOutput
}

structure ListNamespacesWithMetadataInput {
    includeSuppressed: Boolean
}

structure ListNamespacesWithMetadataOutput {
    /// Union of namespaces with memories and/or metadata rows, sorted by path.
    namespaces: NamespaceMetadataList
}

operation ListNamespacesWithMetadataUnderPrefix {
    input: ListNamespacesWithMetadataUnderPrefixInput
    output: ListNamespacesWithMetadataUnderPrefixOutput
}

structure ListNamespacesWithMetadataUnderPrefixInput {
    @required
    prefix: MemoryNamespace
    includeSuppressed: Boolean
}

structure ListNamespacesWithMetadataUnderPrefixOutput {
    namespaces: NamespaceMetadataList
}

operation NamespaceExistsUnderPrefix {
    input: NamespaceExistsUnderPrefixInput
    output: NamespaceExistsUnderPrefixOutput
}

structure NamespaceExistsUnderPrefixInput {
    @required
    prefix: MemoryNamespace
    includeSuppressed: Boolean
}

structure NamespaceExistsUnderPrefixOutput {
    exists: Boolean
}

operation GetNamespaceMetadata {
    input: GetNamespaceMetadataInput
    output: GetNamespaceMetadataOutput
}

structure GetNamespaceMetadataInput {
    @required
    namespace: MemoryNamespace
}

structure GetNamespaceMetadataOutput {
    metadata: NamespaceMetadata
}

operation ListMemoryKeysInNamespace {
    input: ListMemoryKeysInNamespaceInput
    output: ListMemoryKeysInNamespaceOutput
}

structure ListMemoryKeysInNamespaceInput {
    @required
    namespace: MemoryNamespace
}

structure ListMemoryKeysInNamespaceOutput {
    keys: StringList
}

operation ListSourceMapsForMemory {
    input: ListSourceMapsForMemoryInput
    output: ListSourceMapsForMemoryOutput
}

structure ListSourceMapsForMemoryInput {
    memoryId: String
    limit: Integer
}

structure ListSourceMapsForMemoryOutput {
    /// Most recent first (`_ts_created DESC`).
    sourceMaps: SourceMapRowList
}

@documentation("""
Feature inventory for a memory (newest first, capped at `limit`): ids, hashes, and
text/vector presence — no payloads.
""")
operation ListSourceMapInventoryForMemory {
    input: ListSourceMapInventoryForMemoryInput
    output: ListSourceMapInventoryForMemoryOutput
}

structure ListSourceMapInventoryForMemoryInput {
    memoryId: String
    limit: Integer
}

structure SourceMapInventoryItem {
    sourceKey: String
    sourceMapId: String
    contentHash: String
    createdAt: Long
    hasText: Boolean
    hasVector: Boolean
}

list SourceMapInventoryItemList {
    member: SourceMapInventoryItem
}

structure ListSourceMapInventoryForMemoryOutput {
    items: SourceMapInventoryItemList
}

operation ListTextFeatureExportRowsForMemory {
    input: ListTextFeatureExportRowsForMemoryInput
    output: ListTextFeatureExportRowsForMemoryOutput
}

structure ListTextFeatureExportRowsForMemoryInput {
    memoryId: String
}

structure ListTextFeatureExportRowsForMemoryOutput {
    rows: TextFeatureExportRowList
}

@documentation("Display text attached to one source map row, truncated to `maxChars` when supplied.")
operation GetSourceMapTextPreview {
    input: GetSourceMapTextPreviewInput
    output: GetSourceMapTextPreviewOutput
}

structure GetSourceMapTextPreviewInput {
    sourceMapId: String
    maxChars: Integer
}

structure GetSourceMapTextPreviewOutput {
    /// Omitted / null when no text is attached.
    text: String
}

@documentation("""
Full joined text for one source map (all text_features, `\\n\\n`-joined, no truncation).
Null when there are no text features.
""")
operation GetSourceMapText {
    input: GetSourceMapTextInput
    output: GetSourceMapTextOutput
}

structure GetSourceMapTextInput {
    @required
    sourceMapId: String
}

structure GetSourceMapTextOutput {
    /// Omitted / null when no text is attached.
    text: String
}

@documentation("""
Vector payload for one source map (newest vector_features row), or null when absent.
Used by replace-feature to preserve the sibling arm.
""")
operation GetSourceMapVector {
    input: GetSourceMapVectorInput
    output: GetSourceMapVectorOutput
}

structure GetSourceMapVectorInput {
    @required
    sourceMapId: String
}

structure GetSourceMapVectorOutput {
    /// Omitted / null when no vector is attached.
    vector: DoubleList
}

@documentation("""
Owning memory coordinates for a source map id (null if unknown).
HTTP uses this to authorize source-map text reads against the real namespace.
""")
operation ResolveSourceMapMemory {
    input: ResolveSourceMapMemoryInput
    output: ResolveSourceMapMemoryOutput
}

structure ResolveSourceMapMemoryInput {
    @required
    sourceMapId: String
}

structure ResolveSourceMapMemoryOutput {
    /// Omitted when the source map is unknown.
    namespace: MemoryNamespace
    key: String
}

@documentation("""
Timestamp (`memory_provenance._ts_created`) for a chain link `root_hex`, when known.
Optional on implementors (`getProvenanceTimestampMsForRootHex?` in TS).
""")
operation GetProvenanceTimestampMsForRootHex {
    input: GetProvenanceTimestampMsForRootHexInput
    output: GetProvenanceTimestampMsForRootHexOutput
}

structure GetProvenanceTimestampMsForRootHexInput {
    rootHex: String
}

structure GetProvenanceTimestampMsForRootHexOutput {
    /// Omitted when the root is unknown.
    timestampMs: Long
}

@documentation("""
Newest-first provenance events, optionally filtered by memory `namespace` / `key`
via `event_json`. `key` requires `namespace`. Implementations hard-cap `limit` (typical max 100).
Optional on implementors (`listProvenanceEvents?` in TS).

**Naming:** public/HTTP wire uses `key` for memory identity. Persistence TS method parameters
may still be named `memoryKey` when adjacent to `sourceKey`; adapters map wire `key` → that arg.
""")
operation ListProvenanceEvents {
    input: ListProvenanceEventsInput
    output: ListProvenanceEventsOutput
}

/// Nested keyset cursor for provenance events (matches HTTP `before` / `nextBefore`).
structure ProvenanceEventsBeforeCursor {
    createdAt: Long
    id: String
}

structure ListProvenanceEventsInput {
    namespace: String
    /// Wire/HTTP field name is `key` (same meaning as memory key).
    key: String
    /// When set (with `namespace`), matches events for this edge id.
    edgeId: String
    /// Alternate edge filter by edge memory key (TS `edgeMemoryKey`).
    edgeMemoryKey: String
    limit: Integer
    before: ProvenanceEventsBeforeCursor
}

structure ProvenanceEventListItem {
    id: String
    rootHex: String
    parentRootHex: String
    eventType: String
    createdAt: Long
    event: MemoryProvenanceEvent
    intentSnapshotId: String
}

list ProvenanceEventListItemList {
    member: ProvenanceEventListItem
}

structure ListProvenanceEventsOutput {
    events: ProvenanceEventListItemList
    /// Present when the page is full; pass as the next request's `before`.
    nextBefore: ProvenanceEventsBeforeCursor
}

@documentation("""
Newest-first chain tip links (no full event blob). Page older than `beforeRootHex` when set.
Implementations hard-cap `limit` (typical max 100).
Optional on implementors (`listProvenanceChain?` in TS).
""")
operation ListProvenanceChain {
    input: ListProvenanceChainInput
    output: ListProvenanceChainOutput
}

structure ListProvenanceChainInput {
    limit: Integer
    beforeRootHex: String
}

structure ProvenanceChainLink {
    rootHex: String
    parentRootHex: String
    eventType: String
    createdAt: Long
    id: String
}

list ProvenanceChainLinkList {
    member: ProvenanceChainLink
}

structure ListProvenanceChainOutput {
    links: ProvenanceChainLinkList
}

@documentation("""
Lexical source arms as of a provenance tip (per-arm LWW). Empty when tip unknown,
memory deleted at tip, or bodies unavailable (evacuated and not resolvable — e.g. cold miss,
or permanently dropped when `allowDropWithoutColdStore` was used). Without a cold store,
evacuate is a no-op by default (hot bodies retained).
Optional on implementors (`getMemoryContentAtRootHex?` in TS).
**Binding:** cold resolution may require an async path (sqlite exposes sync hot-only plus
`getMemoryContentAtRootHexAsync`; libsql/turso fold cold into the async method).
""")
operation GetMemoryContentAtRootHex {
    input: GetMemoryContentAtRootHexInput
    output: GetMemoryContentAtRootHexOutput
}

structure GetMemoryContentAtRootHexInput {
    rootHex: String
    namespace: String
    /// Wire/HTTP field name is `key` (same meaning as memory key). Persistence TS
    /// often takes a `memoryKey` parameter and maps from this wire field.
    key: String
}

structure MemoryContentAtRootItem {
    sourceKey: String
    text: String
}

list MemoryContentAtRootItemList {
    member: MemoryContentAtRootItem
}

structure GetMemoryContentAtRootHexOutput {
    content: MemoryContentAtRootItemList
}

@documentation("""
Graph snapshot (labels, properties, suppression) as of a provenance tip.
Optional; requires `tipReplayAtRootHex`. TS: `getMemoryGraphAtRootHexAsync?`.
""")
operation GetMemoryGraphAtRootHex {
    input: GetMemoryGraphAtRootHexInput
    output: GetMemoryGraphAtRootHexOutput
}

structure GetMemoryGraphAtRootHexInput {
    rootHex: String
    namespace: String
    key: String
}

structure TipGraphSnapshotV1 {
    v: Integer
    kind: String
    namespace: String
    memoryKey: String
    edgeId: String
    suppressed: Boolean
    labels: OntologyLabelInstanceList
    properties: Document
    endpoints: TipGraphEndpoints
}

structure TipGraphEndpoints {
    fromKey: String
    toKey: String
}

structure GetMemoryGraphAtRootHexOutput {
    graph: TipGraphSnapshotV1
}

@documentation("""
Vector embedding arms as of a provenance tip (per-arm LWW).
Optional; requires `tipReplayAtRootHex`. TS: `getMemoryVectorAtRootHexAsync?`.
""")
operation GetMemoryVectorAtRootHex {
    input: GetMemoryVectorAtRootHexInput
    output: GetMemoryVectorAtRootHexOutput
}

structure GetMemoryVectorAtRootHexInput {
    rootHex: String
    namespace: String
    key: String
}

structure MemoryVectorAtRootItem {
    sourceKey: String
    vector: DoubleList
}

list MemoryVectorAtRootItemList {
    member: MemoryVectorAtRootItem
}

structure GetMemoryVectorAtRootHexOutput {
    vectors: MemoryVectorAtRootItemList
}

@documentation("""
Canonical provenance event JSON at a tip (TipOutbox `provenance` facet).
Optional; requires `tipReplayAtRootHex`. TS: `getProvenanceEventJsonAtRootHexAsync?`.
""")
operation GetProvenanceEventJsonAtRootHex {
    input: GetProvenanceEventJsonAtRootHexInput
    output: GetProvenanceEventJsonAtRootHexOutput
}

structure GetProvenanceEventJsonAtRootHexInput {
    rootHex: String
}

structure GetProvenanceEventJsonAtRootHexOutput {
    /// Omitted when unknown or unavailable.
    eventJson: String
}

@documentation("""
Distinct embedding widths for vector indexes present in the store.
Return empty `dimensions` when there are no indexed vectors or the backend cannot report widths.
""")
operation ListVectorEmbeddingIndexDimensions {
    input: ListVectorEmbeddingIndexDimensionsInput
    output: ListVectorEmbeddingIndexDimensionsOutput
}

structure ListVectorEmbeddingIndexDimensionsInput {}

structure ListVectorEmbeddingIndexDimensionsOutput {
    dimensions: IntegerList
}

// --- Graph topology reads (`MemoriesGraphIndex` in TS); omit when `graphIndex` is false. ---

@documentation("All edges whose endpoint memories lie in `namespace`.")
operation LoadGraphEdgesForNamespace {
    input: LoadGraphEdgesForNamespaceInput
    output: LoadGraphEdgesForNamespaceOutput
}

structure LoadGraphEdgesForNamespaceInput {
    namespace: MemoryNamespace
    includeSuppressed: Boolean
}

structure LoadGraphEdgesForNamespaceOutput {
    edges: GraphEdgeLinkList
}

@documentation("Ontology node labels per memory key in a namespace (bulk).")
operation LoadNodeLabelsForNamespace {
    input: LoadNodeLabelsForNamespaceInput
    output: LoadNodeLabelsForNamespaceOutput
}

structure LoadNodeLabelsForNamespaceInput {
    namespace: MemoryNamespace
    includeSuppressed: Boolean
}

structure LoadNodeLabelsForNamespaceOutput {
    entries: MemoryKeyNodeLabelsEntryList
}

@documentation("Node JSON properties per memory key (bulk).")
operation LoadNodePropertiesForNamespace {
    input: LoadNodePropertiesForNamespaceInput
    output: LoadNodePropertiesForNamespaceOutput
}

structure LoadNodePropertiesForNamespaceInput {
    namespace: MemoryNamespace
    includeSuppressed: Boolean
}

structure LoadNodePropertiesForNamespaceOutput {
    entries: MemoryKeyNodePropertiesEntryList
}

@documentation("Edges incident to `memoryKey` within `namespace`.")
operation ListIncidentGraphEdges {
    input: ListIncidentGraphEdgesInput
    output: ListIncidentGraphEdgesOutput
}

structure ListIncidentGraphEdgesInput {
    namespace: MemoryNamespace
    memoryKey: String
    includeSuppressed: Boolean
}

structure ListIncidentGraphEdgesOutput {
    edges: GraphEdgeLinkList
}

@documentation("Ontology labels for a single memory’s graph node.")
operation LoadNodeLabelsForMemory {
    input: LoadNodeLabelsForMemoryInput
    output: LoadNodeLabelsForMemoryOutput
}

structure LoadNodeLabelsForMemoryInput {
    namespace: MemoryNamespace
    memoryKey: String
}

structure LoadNodeLabelsForMemoryOutput {
    labels: OntologyLabelInstanceList
}

union LoadNodePropertiesForMemoryResult {
    notFound: Unit
    properties: Document
}

@documentation("Parsed `nodes.properties` for one memory, or notFound when absent/unknown.")
operation LoadNodePropertiesForMemory {
    input: LoadNodePropertiesForMemoryInput
    output: LoadNodePropertiesForMemoryOutput
}

structure LoadNodePropertiesForMemoryInput {
    namespace: MemoryNamespace
    memoryKey: String
}

structure LoadNodePropertiesForMemoryOutput {
    result: LoadNodePropertiesForMemoryResult
}

union LoadGraphEdgeResult {
    notFound: Unit
    edge: GraphEdgeLink
}

@documentation("One edge by id within `namespace`, or notFound.")
operation LoadGraphEdge {
    input: LoadGraphEdgeInput
    output: LoadGraphEdgeOutput
}

structure LoadGraphEdgeInput {
    namespace: MemoryNamespace
    edgeId: String
    includeSuppressed: Boolean
}

structure LoadGraphEdgeOutput {
    result: LoadGraphEdgeResult
}

union LoadGraphNodeResult {
    notFound: Unit
    node: GraphNode
}

@documentation("Full graph node for one memory (labels + properties + ids), or notFound when no memory row exists.")
operation LoadGraphNode {
    input: LoadGraphNodeInput
    output: LoadGraphNodeOutput
}

structure LoadGraphNodeInput {
    namespace: MemoryNamespace
    memoryKey: String
    includeSuppressed: Boolean
}

structure LoadGraphNodeOutput {
    result: LoadGraphNodeResult
}

@documentation("Node memory keys in `namespace` that are currently suppressed.")
operation ListSuppressedNodeKeysForNamespace {
    input: ListSuppressedNodeKeysForNamespaceInput
    output: ListSuppressedNodeKeysForNamespaceOutput
}

structure ListSuppressedNodeKeysForNamespaceInput {
    namespace: MemoryNamespace
}

structure ListSuppressedNodeKeysForNamespaceOutput {
    keys: StringList
}

@documentation("""
Efficient node/edge totals for one primary namespace (not subtree).
Visibility matches LoadGraphEdgesForNamespace / node loaders.
""")
operation CountGraphForNamespace {
    input: CountGraphForNamespaceInput
    output: CountGraphForNamespaceOutput
}

structure CountGraphForNamespaceInput {
    namespace: MemoryNamespace
    includeSuppressed: Boolean
}

structure CountGraphForNamespaceOutput {
    nodeCount: Integer
    edgeCount: Integer
}

@documentation("""
Counts plus suppressed breakdown and ontology label-kind histograms for one primary namespace.
""")
operation StatsGraphForNamespace {
    input: StatsGraphForNamespaceInput
    output: StatsGraphForNamespaceOutput
}

structure StatsGraphForNamespaceInput {
    namespace: MemoryNamespace
    includeSuppressed: Boolean
}

map LabelKindCountMap {
    key: String
    value: Integer
}

structure GraphLabelKindHistograms {
    nodes: LabelKindCountMap
    edges: LabelKindCountMap
}

structure StatsGraphForNamespaceOutput {
    nodeCount: Integer
    edgeCount: Integer
    suppressedNodeCount: Integer
    suppressedEdgeCount: Integer
    labelKinds: GraphLabelKindHistograms
}

@documentation("""
Latest committed provenance chain head (`memory_provenance.root_hex`), or absent when the table is empty.
""")
operation GetProvenanceHeadRootHex {
    input: GetProvenanceHeadRootHexInput
    output: GetProvenanceHeadRootHexOutput
}

structure GetProvenanceHeadRootHexInput {}

structure GetProvenanceHeadRootHexOutput {
    rootHex: String
}

@documentation("""
Append one row advancing the **linear** chain (shipped path). Must run inside **WithTransaction**.
`event` is stored as canonical JSON in `memory_provenance.event_json`; implementations derive `root_hex`
per `@khoralabs/memories-node/provenance`. Returns the new chain head.

`rootHex` is always the linear chain link, so stored pins keep their meaning. When `auditCommitDag`
is true, the same call also appends an audit commit recording this `rootHex` (ADR 0002).
""")
operation AppendProvenanceEvent {
    input: AppendProvenanceEventInput
    output: AppendProvenanceEventOutput
}

structure AppendProvenanceEventInput {
    op: MemoryOpContext
    event: MemoryProvenanceEvent
}

structure AppendProvenanceEventOutput {
    rootHex: String
}

@documentation("""
Write content (+ typically graph/vector facets via adapter orchestration) to the tip outbox
so point-in-time reconstruction is possible.
Must run in the same transaction as **AppendProvenanceEvent**, immediately after.
**TS:** `event_type` is only `MERGE_MEMORY` | `DELETE_MEMORY`. For suppress/unsuppress use
**AppendGraphFacetOutbox** instead. Optional (`appendContentOutbox?`).
Content facet stores text; `vector` on entries is accepted for hash/orchestration and may be
written to the vector facet by the adapter.
""")
operation AppendContentOutbox {
    input: AppendContentOutboxInput
    output: AppendContentOutboxOutput
}

enum ContentOutboxEventType {
    @enumValue("MERGE_MEMORY")
    MERGE_MEMORY

    @enumValue("DELETE_MEMORY")
    DELETE_MEMORY
}

enum GraphFacetOutboxEventType {
    @enumValue("MERGE_MEMORY")
    MERGE_MEMORY

    @enumValue("DELETE_MEMORY")
    DELETE_MEMORY

    @enumValue("SUPPRESS_MEMORY")
    SUPPRESS_MEMORY

    @enumValue("UNSUPPRESS_MEMORY")
    UNSUPPRESS_MEMORY
}

/// Full provenance event_type vocabulary (chain rows / facet provenance).
enum ProvenanceEventType {
    @enumValue("MERGE_MEMORY")
    MERGE_MEMORY

    @enumValue("DELETE_MEMORY")
    DELETE_MEMORY

    @enumValue("SUPPRESS_MEMORY")
    SUPPRESS_MEMORY

    @enumValue("UNSUPPRESS_MEMORY")
    UNSUPPRESS_MEMORY

    @enumValue("RENAME_NAMESPACE")
    RENAME_NAMESPACE

    @enumValue("SUPPRESS_NAMESPACE")
    SUPPRESS_NAMESPACE

    @enumValue("UNSUPPRESS_NAMESPACE")
    UNSUPPRESS_NAMESPACE
}

structure ContentOutboxEntry {
    sourceKey: String
    text: String
    vector: DoubleList
}

list ContentOutboxEntryList {
    member: ContentOutboxEntry
}

structure AppendContentOutboxInput {
    op: MemoryOpContext
    rootHex: String
    eventType: ContentOutboxEventType
    namespace: String
    memoryKey: String
    entries: ContentOutboxEntryList
}

structure AppendContentOutboxOutput {}

@documentation("""
Append a graph facet snapshot at the current provenance tip (merge/delete/suppress/unsuppress).
Optional on implementors (`appendGraphFacetOutbox?` in TS). Suppress/unsuppress call this
directly without **AppendContentOutbox**.
""")
operation AppendGraphFacetOutbox {
    input: AppendGraphFacetOutboxInput
    output: AppendGraphFacetOutboxOutput
}

structure AppendGraphFacetOutboxInput {
    op: MemoryOpContext
    rootHex: String
    eventType: GraphFacetOutboxEventType
    namespace: String
    memoryKey: String
    edgeId: String
}

structure AppendGraphFacetOutboxOutput {}

@documentation("""
Persist **content_hash** for one source map after lexical and/or vector features exist (`SHA-256(MEMORIES_SOURCE_BODY_v1 …)` over a canonical descriptor). Merge pipelines call this once per content item in the same transaction. `text` and `vector` are both optional (at least the parts that exist for that content item).
""")
operation UpdateSourceMapContentHash {
    input: UpdateSourceMapContentHashInput
    output: UpdateSourceMapContentHashOutput
}

structure UpdateSourceMapContentHashInput {
    op: MemoryOpContext
    sourceMapId: String
    text: String
    vector: DoubleList
}

structure UpdateSourceMapContentHashOutput {}

@documentation("""
Latest Prolly/MST state root for the store, or absent when empty. Gated by `stateRootHex`.
""")
operation GetStateRootHex {
    input: GetStateRootHexInput
    output: GetStateRootHexOutput
}

structure GetStateRootHexInput {}

structure GetStateRootHexOutput {
    stateRootHex: String
}

@documentation("""
Replace/upsert user-content leaves (`source_key` → `content_hash`) in the state tree and return the new root.
`replace` (default true) drops the memory's leaves not listed. Must run inside **WithTransaction**. Gated by `stateRootHex`.
""")
operation ApplyStateTreeMutations {
    input: ApplyStateTreeMutationsInput
    output: ApplyStateTreeMutationsOutput
}

structure ApplyStateTreeMutationsInput {
    op: MemoryOpContext
    mutations: StateTreeMutationList
}

structure ApplyStateTreeMutationsOutput {
    /// Absent when the tree is empty after the mutations.
    stateRootHex: String
}

list StateTreeMutationList {
    member: StateTreeMutation
}

structure StateTreeMutation {
    @required
    namespace: MemoryNamespace
    @required
    memoryKey: String
    @required
    contentHashes: StringStringMap
    replace: Boolean
}

@documentation("""
Per-arm content at a **state** root (tree materialization), not linear tip-outbox LWW.
Gated by `stateRootHex`. Optional `namespace` + `memoryKey` scope the read.
""")
operation GetMemoryContentAtStateRootHex {
    input: GetMemoryContentAtStateRootHexInput
    output: GetMemoryContentAtStateRootHexOutput
}

structure GetMemoryContentAtStateRootHexInput {
    @required
    stateRootHex: String
    namespace: String
    memoryKey: String
}

structure GetMemoryContentAtStateRootHexOutput {
    content: MemoryContentAtRootItemList
}

@documentation("""
Structural diff between two state roots (skip equal subtrees). Gated by `stateRootHex`.
""")
operation DiffStateRoots {
    input: DiffStateRootsInput
    output: DiffStateRootsOutput
}

structure DiffStateRootsInput {
    @required
    fromStateRootHex: String
    @required
    toStateRootHex: String
}

structure DiffStateRootsOutput {
    entries: StateRootDiffEntryList
}

@documentation("""
Append an audit commit with zero or more parents and a committed `stateRootHex`.
Must run inside **WithTransaction** with the KG mutation. Gated by `auditCommitDag`.
""")
operation AppendAuditCommit {
    input: AppendAuditCommitInput
    output: AppendAuditCommitOutput
}

structure AppendAuditCommitInput {
    op: MemoryOpContext
    /// Empty at genesis; concurrent tips use the observed parent set.
    parents: StringList
    @required
    stateRootHex: String
    @required
    event: MemoryProvenanceEvent
    /// Linear provenance `root_hex` written in the same transaction, if any.
    rootHex: String
}

structure AppendAuditCommitOutput {
    commitId: String
}

@documentation("""
Load one audit commit by id. Gated by `auditCommitDag`.
""")
operation GetAuditCommit {
    input: GetAuditCommitInput
    output: GetAuditCommitOutput
}

structure GetAuditCommitInput {
    @required
    commitId: String
}

structure GetAuditCommitOutput {
    commit: MemoryAuditCommit
}

@documentation("""
Latest audit commit id (parent for the next commit), or absent when no commits exist. Gated by `auditCommitDag`.
""")
operation GetAuditCommitHeadId {
    input: GetAuditCommitHeadIdInput
    output: GetAuditCommitHeadIdOutput
}

structure GetAuditCommitHeadIdInput {}

structure GetAuditCommitHeadIdOutput {
    commitId: String
}

@documentation("""
List direct child commits of a parent (DAG edges). Gated by `auditCommitDag`.
""")
operation ListAuditCommitChildren {
    input: ListAuditCommitChildrenInput
    output: ListAuditCommitChildrenOutput
}

structure ListAuditCommitChildrenInput {
    @required
    parentCommitId: String
}

structure ListAuditCommitChildrenOutput {
    children: MemoryAuditCommitList
}

list MemoryAuditCommitList {
    member: MemoryAuditCommit
}

@documentation("""
Enqueue derived search-index work for one memory key. Same transaction as the mutation when possible.
Gated by `asyncSearchProjection`.
""")
operation EnqueueSearchIndexOutbox {
    input: EnqueueSearchIndexOutboxInput
    output: EnqueueSearchIndexOutboxOutput
}

structure EnqueueSearchIndexOutboxInput {
    op: MemoryOpContext
    @required
    namespace: String
    @required
    memoryKey: String
    causeId: String
    kinds: SearchIndexOutboxKindList
}

list SearchIndexOutboxKindList {
    member: SearchIndexOutboxKind
}

structure EnqueueSearchIndexOutboxOutput {
    enqueuedIds: StringList
}

@documentation("""
Drain up to `limit` search-index outbox items (rebuild meta/FTS/vector projections).
Gated by `asyncSearchProjection`. Hosts may call after merge or from a worker.
""")
operation DrainSearchIndexOutbox {
    input: DrainSearchIndexOutboxInput
    output: DrainSearchIndexOutboxOutput
}

structure DrainSearchIndexOutboxInput {
    op: MemoryOpContext
    limit: Integer
}

structure DrainSearchIndexOutboxOutput {
    drained: SearchIndexOutboxItemList
    remaining: Integer
}
