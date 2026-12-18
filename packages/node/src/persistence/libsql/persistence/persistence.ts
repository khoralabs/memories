import type {
  GraphEdgeLink,
  GraphNamespaceCounts,
  GraphNamespaceStats,
  GraphNode,
  HydratedNeighbor,
  HydratedSourceMapHit,
  LabelPropsSearchFormatter,
  MemoriesBackendCapabilities,
  MemoryOpContext,
  NamespaceMetadataInfo,
  NamespacePathPolicy,
  NeighborFilter,
  OntologyLabelInstance,
  SearchAsOf,
  SearchNamespaceScope,
  StateTreeMutation,
} from "../../../persistence/core";
import { ids, sqlNamespaceEqualsOrUnderPrefix } from "../../../persistence/core";
import {
  namespacePath,
  resolveNamespacePathPolicy,
} from "../../../persistence/core/models/namespace-path";
import type {
  MemoriesPersistenceAsync,
  SourceMap,
  TextFeatureExportRow,
} from "../../../persistence/core/persistence";
import type { ContentBlobColdStore } from "../../../persistence/core/persistence/content-blob-cold-store";
import { DEFAULT_CONTENT_OUTBOX_RETENTION_TIPS } from "../../../persistence/core/persistence/content-blob-cold-store";
import {
  GENESIS_PARENT_HEX,
  type MemoryProvenanceEvent,
} from "../../../persistence/core/provenance";
import { SQL_STATE_SOURCE_MAP_HASH } from "../../../persistence/core/state-tree";
import { createLibsqlDatabase, execMultiple, queryAll, queryOne } from "./client";
import { type DbCtx, readCtx, writeCtx } from "./context";
import type { LibsqlDatabase } from "./db";
import { ctxExec, ctxQueryOne } from "./db";
import { VECTOR_FEATURES_ANN_INDEX_SQL } from "./libsql-schema";
import { migrateMemoriesLibsql } from "./migrations";
import { clearSourceMapFeatures as clearSourceMapFeaturesQuery } from "./models/clear-source-map-features";
import {
  appendDeleteOutboxEntry,
  appendMergeOutboxEntries,
  type ContentAtRootHit,
  evacuateContentBlobsOutsideHotWindow,
  getMemoryContentAtRootHex as getMemoryContentAtRootHexQuery,
  reconstructStoreAtRootHex as reconstructStoreAtRootHexQuery,
} from "./models/content-outbox";
import { insertEdgeLabelAssignment } from "./models/edge-label-assignments";
import { ensureEdgeLabel } from "./models/edge-labels";
import { insertEdge } from "./models/edges";
import {
  countGraphForNamespace as countGraphForNamespaceQuery,
  listIncidentGraphEdgesForMemory as listIncidentGraphEdgesQuery,
  listSuppressedNodeKeysForNamespace as listSuppressedNodeKeysForNamespaceQuery,
  loadGraphEdge as loadGraphEdgeQuery,
  loadGraphEdgesForNamespace as loadGraphEdgesQuery,
  loadGraphNode as loadGraphNodeQuery,
  loadNodeLabelsForMemory as loadNodeLabelsForMemoryQuery,
  loadNodeLabelsForNamespace as loadNodeLabelsQuery,
  loadNodePropertiesForMemory as loadNodePropertiesForMemoryQuery,
  loadNodePropertiesForNamespace as loadNodePropertiesQuery,
  statsGraphForNamespace as statsGraphForNamespaceQuery,
} from "./models/graph-index";
import { syncLabelPropsSearchFeatures as syncLabelPropsSearchFeaturesImpl } from "./models/label-props-search";
import { listSourceMapInventoryForMemory as listSourceMapInventoryForMemoryQuery } from "./models/list-source-map-inventory-for-memory";
import { listSourceMapsForMemory as listSourceMapsForMemoryQuery } from "./models/list-source-maps-for-memory";
import { listTextFeatureExportRowsForMemory as listTextFeatureExportRowsForMemoryQuery } from "./models/list-text-feature-export-rows";
import {
  findMemoryAssociation,
  findMemoryIdByKey,
  findMemoryKeyByEdgeId as findMemoryKeyByEdgeIdRow,
  isMemorySuppressed as isMemorySuppressedRow,
  loadMemoryNamespaceKey as loadMemoryNamespaceKeyRow,
  setMemorySuppressed as setMemorySuppressedRow,
  upsertMemory,
} from "./models/memories";
import {
  getProvenanceHeadRootHex,
  getProvenanceTimestampMsForRootHex as getProvenanceTsForRootHexQuery,
  appendProvenanceEvent as insertProvenanceRow,
  listProvenanceChain as listProvenanceChainQuery,
  listProvenanceEvents as listProvenanceEventsQuery,
} from "./models/memory-provenance";
import {
  buildCanonicalMemorySearchMetaText,
  listNeighborMemoriesForNode,
  syncMemorySearchMeta,
  upsertMemorySearchMetaVector,
} from "./models/memory-search-meta";
import { clearMemorySubtree } from "./models/memory-subtree";
import {
  findClosestSuppressedNamespace as findClosestSuppressedNamespaceQuery,
  isNamespaceSuppressed as isNamespaceSuppressedQuery,
  setNamespaceSuppressed as setNamespaceSuppressedQuery,
} from "./models/namespace-suppress";
import { insertNodeLabelAssignment } from "./models/node-label-assignments";
import { ensureNodeLabel } from "./models/node-labels";
import { nodeExists, upsertNodeForMemoryKey } from "./models/nodes";
import { renameNamespacePaths as renameNamespacePathsQuery } from "./models/rename-namespace";
import * as scale from "./models/scale";
import {
  linkScopes as linkScopesRow,
  listScopesForMemory as listScopesForMemoryRow,
  replaceMemoryScopes as replaceMemoryScopesRow,
  unlinkScopeEdge as unlinkScopeEdgeRow,
  upsertScope as upsertScopeRow,
} from "./models/scopes";
import {
  hydrateSourceMapHits,
  listNeighborsForEdgeMemory,
  listNeighborsForMemory,
  searchLexicalSourceMapIds,
  searchVectorSourceMapIds,
} from "./models/search";
import { insertSourceMap, updateSourceMapContentHash } from "./models/source-maps";
import { insertLexicalFeature } from "./models/text-features";
import {
  appendGraphFacetOutbox as appendGraphFacetOutboxRow,
  appendVectorFacetOutbox,
} from "./models/tip-outbox";
import {
  getMemoryGraphAtRootHexAsync as getMemoryGraphAtRootHexAsyncQuery,
  getMemoryVectorAtRootHexAsync as getMemoryVectorAtRootHexAsyncQuery,
  getProvenanceEventJsonAtRootHexAsync as getProvenanceEventJsonAtRootHexAsyncQuery,
} from "./models/tip-outbox-replay";
import { insertVectorFeature } from "./models/vector-features";
import { listVectorEmbeddingIndexDimensions as listVectorEmbeddingIndexDimensionsQuery } from "./models/vector-index-dimensions";
import { withWriteTransaction } from "./transactions";

export type MemoriesLibsqlOptions = {
  url?: string;
  authToken?: string;
  encryptionKey?: string;
  db?: LibsqlDatabase;
  autoMigrate?: boolean;
  labelPropsSearchFormatter?: LabelPropsSearchFormatter;
  namespacePathPolicy?: NamespacePathPolicy;
  contentOutboxRetentionTips?: number;
  contentBlobColdStore?: ContentBlobColdStore;
  /** When true and no cold store, evacuate drops hot bodies (default false = no-op). */
  allowDropWithoutColdStore?: boolean;
};

export class MemoriesLibsqlPersistence {
  readonly capabilities: MemoriesBackendCapabilities;
  readonly namespacePathPolicy: NamespacePathPolicy;

  private readonly inTransaction = { current: false };
  private txCtx: DbCtx | undefined;
  private pendingContentBlobEvacuate = false;
  private readonly contentOutboxRetentionTips: number;
  private readonly contentBlobColdStore: ContentBlobColdStore | undefined;
  private readonly allowDropWithoutColdStore: boolean;

  constructor(
    readonly db: LibsqlDatabase,
    private readonly labelPropsSearchFormatter?: LabelPropsSearchFormatter,
    vectorAnnSearch = false,
    namespacePathPolicy?: NamespacePathPolicy,
    contentOutboxRetentionTips?: number,
    contentBlobColdStore?: ContentBlobColdStore,
    allowDropWithoutColdStore?: boolean,
  ) {
    this.namespacePathPolicy = resolveNamespacePathPolicy(namespacePathPolicy);
    this.contentOutboxRetentionTips =
      contentOutboxRetentionTips ?? DEFAULT_CONTENT_OUTBOX_RETENTION_TIPS;
    this.contentBlobColdStore = contentBlobColdStore;
    this.allowDropWithoutColdStore = allowDropWithoutColdStore === true;
    this.capabilities = {
      lexicalSearch: true,
      vectorSearch: true,
      vectorKnnSearch: true,
      vectorAnnSearch,
      neighborIndex: true,
      graphIndex: true,
      multiNamespaceSearch: true,
      unscopedSearch: true,
      asOfTimestampMsSearch: true,
      tipReplayAtRootHex: true,
      stateRootHex: true,
      auditCommitDag: true,
      asyncSearchProjection: true,
    };
  }

  private ctx(op: MemoryOpContext): DbCtx {
    return writeCtx(this.db, op.now);
  }

  private readDbCtx(): DbCtx {
    return readCtx(this.db);
  }

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    this.pendingContentBlobEvacuate = false;
    try {
      const result = await withWriteTransaction(this.db.client, this.inTransaction, async (tx) => {
        this.txCtx = writeCtx(this.db, Date.now(), tx);
        try {
          return await fn();
        } finally {
          this.txCtx = undefined;
        }
      });
      if (this.pendingContentBlobEvacuate) {
        this.pendingContentBlobEvacuate = false;
        await this.evacuateContentBlobs();
      }
      return result;
    } catch (err) {
      this.pendingContentBlobEvacuate = false;
      throw err;
    }
  }

  private activeCtx(op: MemoryOpContext): DbCtx {
    return this.txCtx ? { ...this.txCtx, now: op.now } : this.ctx(op);
  }

  async listNeighborMemoriesForNode(
    op: MemoryOpContext,
    namespace: string,
    nodeId: string,
  ): Promise<ReadonlyArray<{ namespace: string; key: string }>> {
    return listNeighborMemoriesForNode(this.activeCtx(op), namespace, nodeId);
  }

  async loadMemoryNamespaceKey(
    memoryId: string,
  ): Promise<{ namespace: string; key: string } | undefined> {
    return loadMemoryNamespaceKeyRow(this.readDbCtx(), memoryId);
  }

  async upsertScope(op: MemoryOpContext, input: { scopeId: string }): Promise<void> {
    await upsertScopeRow(this.activeCtx(op), input);
  }

  async upsertNamespaceMetadata(
    op: MemoryOpContext,
    input: {
      namespace: string;
      alias?: string | null;
      description?: string;
    },
  ): Promise<void> {
    const ns = namespacePath(input.namespace);
    const existing = await queryOne<{ alias: string | null; description: string }>(
      this.db.client,
      `SELECT display_name AS alias, description FROM namespace_metadata WHERE _id = ?`,
      [ns],
    );
    const aliasPatch = input.alias !== undefined ? input.alias : undefined;
    const alias = aliasPatch !== undefined ? aliasPatch : (existing?.alias ?? null);
    const description =
      input.description !== undefined ? input.description : (existing?.description ?? "");
    if (existing) {
      await ctxExec(
        this.activeCtx(op),
        `UPDATE namespace_metadata SET display_name = ?, description = ?, _ts_updated = ? WHERE _id = ?`,
        [alias, description, op.now, ns],
      );
      return;
    }
    await ctxExec(
      this.activeCtx(op),
      `INSERT INTO namespace_metadata (_id, display_name, description, _ts_created, _ts_updated)
       VALUES (?, ?, ?, ?, ?)`,
      [ns, alias, description, op.now, op.now],
    );
  }

  async deleteNamespaceMetadata(op: MemoryOpContext, namespace: string): Promise<void> {
    const ns = namespacePath(namespace);
    await ctxExec(this.activeCtx(op), `DELETE FROM namespace_metadata WHERE _id = ?`, [ns]);
  }

  async renameNamespacePaths(
    op: MemoryOpContext,
    input: { nsMap: ReadonlyMap<string, string> },
  ): Promise<{ renamedMemories: number }> {
    return renameNamespacePathsQuery(this.activeCtx(op), input.nsMap);
  }

  async linkScopes(
    op: MemoryOpContext,
    input: { parentScopeId: string; childScopeId: string },
  ): Promise<void> {
    await linkScopesRow(this.activeCtx(op), input);
  }

  async unlinkScopeEdge(
    op: MemoryOpContext,
    input: { parentScopeId: string; childScopeId: string },
  ): Promise<void> {
    await unlinkScopeEdgeRow(this.activeCtx(op), input);
  }

  async replaceMemoryScopes(
    op: MemoryOpContext,
    input: { memoryId: string; scopeIds: readonly string[] },
  ): Promise<void> {
    await replaceMemoryScopesRow(this.activeCtx(op), input);
  }

  async listScopesForMemory(memoryId: string): Promise<string[]> {
    return listScopesForMemoryRow(this.readDbCtx(), memoryId);
  }

  async clearMemorySubtree(
    op: MemoryOpContext,
    input:
      | { memoryKind: "node"; memoryId: string; nodeId: string }
      | { memoryKind: "edge"; memoryId: string; edgeId: string },
  ): Promise<void> {
    if (input.memoryKind === "node" && this.capabilities.stateRootHex) {
      await scale.removeIncidentEdgeMemoryLeaves(this.activeCtx(op), input.nodeId);
    }
    await clearMemorySubtree(this.activeCtx(op), input);
  }

  async clearSourceMapFeatures(op: MemoryOpContext, sourceMapId: string): Promise<void> {
    await clearSourceMapFeaturesQuery(this.activeCtx(op), sourceMapId);
  }

  async findMemoryAssociation(
    namespace: string,
    key: string,
  ): Promise<
    | { memoryId: string; kind: "node"; nodeId: string }
    | { memoryId: string; kind: "edge"; edgeId: string }
    | undefined
  > {
    return findMemoryAssociation(this.readDbCtx(), namespace, key);
  }

  async upsertMemory(
    op: MemoryOpContext,
    input: {
      namespace: string;
      key: string;
      kind?: "node" | "edge";
      edgeId?: string | null;
    },
  ): Promise<{ memoryId: string; _ts_created: number }> {
    return upsertMemory(this.activeCtx(op), input);
  }

  async upsertNodeForMemoryKey(
    op: MemoryOpContext,
    input: {
      namespace: string;
      memoryKey: string;
      memoryId: string;
      properties?: Record<string, unknown>;
    },
  ): Promise<{ nodeId: string }> {
    return upsertNodeForMemoryKey(this.activeCtx(op), input);
  }

  async insertSourceMap(
    op: MemoryOpContext,
    input: { memoryId: string; sourceKey: string },
  ): Promise<{ sourceMapId: string }> {
    return insertSourceMap(this.activeCtx(op), input);
  }

  async getProvenanceHeadRootHex(): Promise<string | undefined> {
    return getProvenanceHeadRootHex(this.db);
  }

  async getProvenanceTimestampMsForRootHex(rootHex: string): Promise<number | undefined> {
    return getProvenanceTsForRootHexQuery(this.db, rootHex);
  }

  async appendProvenanceEvent(
    op: MemoryOpContext,
    event: MemoryProvenanceEvent,
  ): Promise<{ root_hex: string }> {
    const ctx = this.activeCtx(op);
    const { root_hex } = await insertProvenanceRow(ctx, event);
    if (this.capabilities.auditCommitDag) {
      const parent = await scale.getAuditCommitHeadId(ctx);
      await this.appendAuditCommit(op, {
        parents: parent ? [parent] : [],
        stateRootHex: (await this.getStateRootHex()) ?? GENESIS_PARENT_HEX,
        event,
        rootHex: root_hex,
      });
    }
    return { root_hex };
  }

  async enqueueSearchIndexOutbox(
    op: MemoryOpContext,
    input: { namespace: string; memoryKey: string; causeId?: string; kinds: readonly string[] },
  ) {
    return scale.enqueueSearchIndexOutbox(this.activeCtx(op), input);
  }

  async drainSearchIndexOutbox(op: MemoryOpContext, input?: { limit?: number }) {
    return scale.drainSearchIndexOutbox(this.activeCtx(op), input?.limit, (item) =>
      item.kind === "label_props"
        ? this.syncLabelPropsSearchFeatures(op, item)
        : this.syncMemorySearchMeta(op, item),
    );
  }

  async applyStateTreeMutations(op: MemoryOpContext, mutations: readonly StateTreeMutation[]) {
    return scale.applyStateTreeMutations(this.activeCtx(op), mutations);
  }

  /** Tx-aware read ctx (state tree rows written in the open tx must be visible). */
  private get stateCtx(): DbCtx {
    return this.txCtx ?? this.readDbCtx();
  }

  async getStateRootHex(): Promise<string | undefined> {
    return scale.getStateRootHex(this.stateCtx);
  }

  async getMemoryContentAtStateRootHex(
    stateRootHex: string,
    namespace?: string,
    memoryKey?: string,
  ) {
    const entries = await scale.listStateEntriesAtStateRootHex(
      this.stateCtx,
      stateRootHex,
      namespace,
      memoryKey,
    );
    const out: Array<{ sourceKey: string; text: string }> = [];
    for (const e of entries) {
      const smId = ids.sourceMap(ids.memory(e.namespace, e.memoryKey), e.sourceKey);
      const row = await ctxQueryOne<{ contentHash: string | null }>(
        this.stateCtx,
        SQL_STATE_SOURCE_MAP_HASH,
        [smId],
      );
      const text = row?.contentHash === e.valueHash ? await this.getSourceMapText(smId) : null;
      if (text !== null) out.push({ sourceKey: e.sourceKey, text });
    }
    return out;
  }

  async diffStateRoots(fromStateRootHex: string, toStateRootHex: string) {
    return scale.diffStateRoots(this.stateCtx, fromStateRootHex, toStateRootHex);
  }

  async appendAuditCommit(
    op: MemoryOpContext,
    input: {
      parents: readonly string[];
      stateRootHex: string;
      event: MemoryProvenanceEvent;
      rootHex?: string;
    },
  ) {
    return scale.appendAuditCommit(this.activeCtx(op), input);
  }

  async getAuditCommit(commitId: string) {
    return scale.getAuditCommit(this.stateCtx, commitId);
  }

  async getAuditCommitHeadId() {
    return scale.getAuditCommitHeadId(this.stateCtx);
  }

  async listAuditCommitChildren(parentCommitId: string) {
    return scale.listAuditCommitChildren(this.stateCtx, parentCommitId);
  }

  async appendContentOutbox(
    op: MemoryOpContext,
    input: {
      root_hex: string;
      event_type: "MERGE_MEMORY" | "DELETE_MEMORY";
      namespace: string;
      memoryKey: string;
      entries: ReadonlyArray<{ sourceKey: string; text?: string; vector?: Float32Array }>;
    },
  ): Promise<void> {
    const ctx = this.activeCtx(op);
    if (input.event_type === "DELETE_MEMORY") {
      await appendDeleteOutboxEntry(ctx, {
        root_hex: input.root_hex,
        namespace: input.namespace,
        memoryKey: input.memoryKey,
      });
    } else {
      await appendMergeOutboxEntries(ctx, {
        root_hex: input.root_hex,
        namespace: input.namespace,
        memoryKey: input.memoryKey,
        entries: input.entries,
      });
    }
    await appendGraphFacetOutboxRow(ctx, {
      root_hex: input.root_hex,
      event_type: input.event_type,
      namespace: input.namespace,
      memoryKey: input.memoryKey,
    });
    await appendVectorFacetOutbox(ctx, {
      root_hex: input.root_hex,
      event_type: input.event_type,
      namespace: input.namespace,
      memoryKey: input.memoryKey,
      entries: input.entries,
    });
    if (this.txCtx) {
      this.pendingContentBlobEvacuate = true;
    } else {
      await this.evacuateContentBlobs();
    }
  }

  async appendGraphFacetOutbox(
    op: MemoryOpContext,
    input: {
      root_hex: string;
      event_type: "MERGE_MEMORY" | "DELETE_MEMORY" | "SUPPRESS_MEMORY" | "UNSUPPRESS_MEMORY";
      namespace: string;
      memoryKey: string;
      edgeId?: string | null;
    },
  ): Promise<void> {
    await appendGraphFacetOutboxRow(this.activeCtx(op), input);
  }

  /**
   * Reconstruct text as of a provenance tip (hot blob; cold when store configured).
   * Thin outbox rows are kept indefinitely; at extreme tip counts, scale by tiered
   * thinning of the outbox itself—not implemented here.
   */
  async getMemoryContentAtRootHex(
    rootHex: string,
    namespace: string,
    memoryKey: string,
  ): Promise<ContentAtRootHit[]> {
    return getMemoryContentAtRootHexQuery(
      this.db,
      rootHex,
      namespace,
      memoryKey,
      this.contentBlobColdStore,
    );
  }

  async getMemoryGraphAtRootHexAsync(rootHex: string, namespace: string, memoryKey: string) {
    if (!this.capabilities.tipReplayAtRootHex) return null;
    return getMemoryGraphAtRootHexAsyncQuery(
      this.db,
      rootHex,
      namespace,
      memoryKey,
      this.contentBlobColdStore,
    );
  }

  async getMemoryVectorAtRootHexAsync(rootHex: string, namespace: string, memoryKey: string) {
    if (!this.capabilities.tipReplayAtRootHex) return [];
    return getMemoryVectorAtRootHexAsyncQuery(
      this.db,
      rootHex,
      namespace,
      memoryKey,
      this.contentBlobColdStore,
    );
  }

  async getProvenanceEventJsonAtRootHexAsync(rootHex: string) {
    if (!this.capabilities.tipReplayAtRootHex) return null;
    return getProvenanceEventJsonAtRootHexAsyncQuery(this.db, rootHex, this.contentBlobColdStore);
  }

  async reconstructStoreAtRootHex(rootHex: string): Promise<ContentAtRootHit[]> {
    return reconstructStoreAtRootHexQuery(this.db, rootHex, this.contentBlobColdStore);
  }

  async evacuateContentBlobs(): Promise<void> {
    await evacuateContentBlobsOutsideHotWindow(this.db, {
      retentionTips: this.contentOutboxRetentionTips,
      coldStore: this.contentBlobColdStore,
      allowDropWithoutColdStore: this.allowDropWithoutColdStore,
    });
  }

  async updateSourceMapContentHash(
    op: MemoryOpContext,
    input: { sourceMapId: string; text?: string; vector?: Float32Array },
  ): Promise<void> {
    await updateSourceMapContentHash(this.activeCtx(op), input);
  }

  async insertLexicalFeature(
    op: MemoryOpContext,
    input: { memoryId: string; sourceMapId: string; text: string },
  ): Promise<{ textFeatureId: string }> {
    return insertLexicalFeature(this.activeCtx(op), input);
  }

  async insertVectorFeature(
    op: MemoryOpContext,
    input: { memoryId: string; sourceMapId: string; vector: Float32Array },
  ): Promise<{ vectorFeatureId: string }> {
    return insertVectorFeature(this.activeCtx(op), input);
  }

  async ensureNodeLabel(
    op: MemoryOpContext,
    input: { kind: string; description?: string; schemaJson?: string | null },
  ): Promise<string> {
    return ensureNodeLabel(this.activeCtx(op), input);
  }

  async insertNodeLabelAssignment(
    op: MemoryOpContext,
    input: { nodeId: string; labelId: string; props: Record<string, unknown> },
  ): Promise<void> {
    await insertNodeLabelAssignment(this.activeCtx(op), input);
  }

  async findMemoryIdByKey(namespace: string, key: string): Promise<string | undefined> {
    return findMemoryIdByKey(this.readDbCtx(), namespace, key);
  }

  async findMemoryKeyByEdgeId(namespace: string, edgeId: string): Promise<string | undefined> {
    return findMemoryKeyByEdgeIdRow(this.readDbCtx(), namespace, edgeId);
  }

  async nodeExists(nodeId: string): Promise<boolean> {
    return nodeExists(this.readDbCtx(), nodeId);
  }

  async insertEdge(
    op: MemoryOpContext,
    input: {
      fromNodeId: string;
      toNodeId: string;
      properties?: Record<string, unknown>;
      idParts: { label: string; fromMemoryId: string; toMemoryId: string };
    },
  ): Promise<{ edgeId: string }> {
    return insertEdge(this.activeCtx(op), input);
  }

  async ensureEdgeLabel(
    op: MemoryOpContext,
    input: { kind: string; description?: string; schemaJson?: string | null },
  ): Promise<string> {
    return ensureEdgeLabel(this.activeCtx(op), input);
  }

  async insertEdgeLabelAssignment(
    op: MemoryOpContext,
    input: { edgeId: string; labelId: string; props: Record<string, unknown> },
  ): Promise<void> {
    await insertEdgeLabelAssignment(this.activeCtx(op), input);
  }

  async syncMemorySearchMeta(
    op: MemoryOpContext,
    input: { namespace: string; memoryKey: string; metaVector?: Float32Array },
  ): Promise<void> {
    await syncMemorySearchMeta(this.activeCtx(op), input);
  }

  async syncLabelPropsSearchFeatures(
    op: MemoryOpContext,
    input: { namespace: string; memoryKey: string },
  ): Promise<void> {
    await syncLabelPropsSearchFeaturesImpl(this.activeCtx(op), {
      ...input,
      formatLabelProps: this.labelPropsSearchFormatter,
    });
  }

  async buildCanonicalMemorySearchMetaText(
    op: MemoryOpContext,
    namespace: string,
    memoryKey: string,
  ): Promise<string> {
    return buildCanonicalMemorySearchMetaText(this.activeCtx(op), namespace, memoryKey);
  }

  async upsertMemorySearchMetaVector(
    op: MemoryOpContext,
    input: { namespace: string; memoryKey: string; vector: Float32Array },
  ): Promise<void> {
    if (
      await scale.hasPendingSearchIndexOutbox(this.activeCtx(op), input.namespace, input.memoryKey)
    ) {
      for (;;) {
        const { drained, remaining } = await this.drainSearchIndexOutbox(op);
        if (remaining === 0 || drained.length === 0) break;
      }
    }
    await upsertMemorySearchMetaVector(this.activeCtx(op), input);
  }

  async deleteMemoryRootRows(
    input:
      | { memoryKind: "node"; memoryId: string; nodeId: string }
      | { memoryKind: "edge"; edgeId: string },
  ): Promise<void> {
    const ctx = this.txCtx ?? this.readDbCtx();
    if (input.memoryKind === "node") {
      await ctxExec(ctx, `DELETE FROM memories WHERE _id = ?`, [input.memoryId]);
      await ctxExec(ctx, `DELETE FROM nodes WHERE _id = ?`, [input.nodeId]);
      return;
    }
    await ctxExec(ctx, `DELETE FROM edges WHERE _id = ?`, [input.edgeId]);
  }

  async isMemorySuppressed(memoryId: string): Promise<boolean> {
    return isMemorySuppressedRow(this.txCtx ?? this.readDbCtx(), memoryId);
  }

  async setMemorySuppressed(
    op: MemoryOpContext,
    input: { memoryId: string; suppressed: boolean },
  ): Promise<void> {
    await setMemorySuppressedRow(this.activeCtx(op), input);
  }

  async isNamespaceSuppressed(namespace: string): Promise<boolean> {
    return isNamespaceSuppressedQuery(this.db, namespace);
  }

  async findClosestSuppressedNamespace(namespace: string): Promise<string | null> {
    return findClosestSuppressedNamespaceQuery(this.db, namespace);
  }

  async setNamespaceSuppressed(
    op: MemoryOpContext,
    input: { namespace: string; suppressed: boolean },
  ): Promise<void> {
    await setNamespaceSuppressedQuery(this.activeCtx(op), op, input);
  }

  async searchLexicalSourceMapIds(input: {
    scope: SearchNamespaceScope;
    text: string;
    limit: number;
    memoryIds?: string[];
    asOf?: SearchAsOf;
    includeSuppressed?: boolean;
  }): Promise<string[]> {
    return searchLexicalSourceMapIds(this.readDbCtx(), input);
  }

  async searchVectorSourceMapIds(input: {
    scope: SearchNamespaceScope;
    vector: number[];
    limit: number;
    memoryIds?: string[];
    maxVectorDistance?: number;
    asOf?: SearchAsOf;
    method: "knn" | "ann";
    includeSuppressed?: boolean;
  }): Promise<{ sourceMapIds: string[]; vectorSearchMethod?: "knn" | "ann" }> {
    if (input.method === "ann" && !this.capabilities.vectorAnnSearch) {
      return { sourceMapIds: [] };
    }
    if (input.method === "knn" && !this.capabilities.vectorKnnSearch) {
      return { sourceMapIds: [] };
    }
    return searchVectorSourceMapIds(this.readDbCtx(), input);
  }

  async hydrateSourceMapHits(sourceMapIds: readonly string[]): Promise<HydratedSourceMapHit[]> {
    return hydrateSourceMapHits(this.readDbCtx(), sourceMapIds);
  }

  async listNeighborsForMemory<
    EDGE_LABEL extends string = string,
    NODE_LABEL extends string = string,
  >(input: {
    namespace: string;
    key: string;
    filters?: NeighborFilter<EDGE_LABEL, NODE_LABEL>;
    includeSuppressed?: boolean;
  }): Promise<HydratedNeighbor[]> {
    return listNeighborsForMemory<EDGE_LABEL, NODE_LABEL>(this.readDbCtx(), input);
  }

  async listNeighborsForEdgeMemory<
    EDGE_LABEL extends string = string,
    NODE_LABEL extends string = string,
  >(input: {
    namespace: string;
    edgeId: string;
    filters?: NeighborFilter<EDGE_LABEL, NODE_LABEL>;
    includeSuppressed?: boolean;
  }): Promise<HydratedNeighbor[]> {
    return listNeighborsForEdgeMemory<EDGE_LABEL, NODE_LABEL>(this.readDbCtx(), input);
  }

  async listMemoryNamespaces(): Promise<string[]> {
    const rows = await queryAll<{ namespace: string }>(
      this.db.client,
      `SELECT DISTINCT namespace FROM memories ORDER BY namespace`,
    );
    const out: string[] = [];
    for (const row of rows) {
      if (await isNamespaceSuppressedQuery(this.db, row.namespace)) continue;
      out.push(row.namespace);
    }
    return out;
  }

  async listNamespacesWithMetadata(opts?: {
    includeSuppressed?: boolean;
  }): Promise<NamespaceMetadataInfo[]> {
    const include = opts?.includeSuppressed === true;
    const byKey = new Map<string, NamespaceMetadataInfo>();
    for (const row of await queryAll<{ namespace: string }>(
      this.db.client,
      `SELECT DISTINCT namespace FROM memories`,
    )) {
      if (!include && (await isNamespaceSuppressedQuery(this.db, row.namespace))) continue;
      byKey.set(row.namespace, {
        namespace: row.namespace,
        alias: null,
        description: "",
        suppressed: false,
      });
    }
    for (const row of await queryAll<{
      id: string;
      alias: string | null;
      description: string;
      suppressed: number;
    }>(
      this.db.client,
      `SELECT _id AS id, display_name AS alias, description, suppressed FROM namespace_metadata`,
    )) {
      if (!include && (await isNamespaceSuppressedQuery(this.db, row.id))) continue;
      byKey.set(row.id, {
        namespace: row.id,
        alias: row.alias,
        description: row.description,
        suppressed: row.suppressed !== 0,
      });
    }
    return [...byKey.values()].sort((a, b) => a.namespace.localeCompare(b.namespace));
  }

  async listNamespacesWithMetadataUnderPrefix(
    prefix: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<NamespaceMetadataInfo[]> {
    const root = namespacePath(prefix);
    const include = opts?.includeSuppressed === true;
    const byKey = new Map<string, NamespaceMetadataInfo>();
    for (const row of await queryAll<{ namespace: string }>(
      this.db.client,
      `SELECT DISTINCT namespace FROM memories
       WHERE ${sqlNamespaceEqualsOrUnderPrefix("namespace")}`,
      [root, root, root],
    )) {
      if (!include && (await isNamespaceSuppressedQuery(this.db, row.namespace))) continue;
      byKey.set(row.namespace, {
        namespace: row.namespace,
        alias: null,
        description: "",
        suppressed: false,
      });
    }
    for (const row of await queryAll<{
      id: string;
      alias: string | null;
      description: string;
      suppressed: number;
    }>(
      this.db.client,
      `SELECT _id AS id, display_name AS alias, description, suppressed FROM namespace_metadata
       WHERE ${sqlNamespaceEqualsOrUnderPrefix("_id")}`,
      [root, root, root],
    )) {
      if (!include && (await isNamespaceSuppressedQuery(this.db, row.id))) continue;
      byKey.set(row.id, {
        namespace: row.id,
        alias: row.alias,
        description: row.description,
        suppressed: row.suppressed !== 0,
      });
    }
    return [...byKey.values()].sort((a, b) => a.namespace.localeCompare(b.namespace));
  }

  async namespaceExistsUnderPrefix(
    prefix: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<boolean> {
    const root = namespacePath(prefix);
    const include = opts?.includeSuppressed === true;
    for (const row of await queryAll<{ namespace: string }>(
      this.db.client,
      `SELECT DISTINCT namespace FROM memories
       WHERE ${sqlNamespaceEqualsOrUnderPrefix("namespace")}`,
      [root, root, root],
    )) {
      if (include || !(await isNamespaceSuppressedQuery(this.db, row.namespace))) return true;
    }
    for (const row of await queryAll<{ id: string }>(
      this.db.client,
      `SELECT _id AS id FROM namespace_metadata
       WHERE ${sqlNamespaceEqualsOrUnderPrefix("_id")}`,
      [root, root, root],
    )) {
      if (include || !(await isNamespaceSuppressedQuery(this.db, row.id))) return true;
    }
    return false;
  }

  async getNamespaceMetadata(namespace: string): Promise<NamespaceMetadataInfo | undefined> {
    const ns = namespacePath(namespace);
    const row = await queryOne<{
      id: string;
      alias: string | null;
      description: string;
      suppressed: number;
    }>(
      this.db.client,
      `SELECT _id AS id, display_name AS alias, description, suppressed FROM namespace_metadata WHERE _id = ?`,
      [ns],
    );
    return row
      ? {
          namespace: row.id,
          alias: row.alias,
          description: row.description,
          suppressed: row.suppressed !== 0,
        }
      : undefined;
  }

  async listMemoryKeysInNamespace(namespace: string): Promise<string[]> {
    const ns = namespacePath(namespace);
    const rows = await queryAll<{ key: string }>(
      this.db.client,
      `SELECT key FROM memories WHERE namespace = ?`,
      [ns],
    );
    return rows.map((r) => r.key);
  }

  async listSourceMapsForMemory(memoryId: string, limit: number): Promise<SourceMap[]> {
    return listSourceMapsForMemoryQuery(this.readDbCtx(), memoryId, limit);
  }

  async listSourceMapInventoryForMemory(memoryId: string, limit: number) {
    return listSourceMapInventoryForMemoryQuery(this.readDbCtx(), memoryId, limit);
  }

  async listTextFeatureExportRowsForMemory(memoryId: string): Promise<TextFeatureExportRow[]> {
    return listTextFeatureExportRowsForMemoryQuery(this.readDbCtx(), memoryId);
  }

  async getSourceMapTextPreview(sourceMapId: string, maxChars = 8000): Promise<string | null> {
    const joined = await this.getSourceMapText(sourceMapId);
    if (joined === null) return null;
    if (joined.length <= maxChars) return joined;
    return `${joined.slice(0, Math.max(0, maxChars - 1))}…`;
  }

  async getSourceMapText(sourceMapId: string): Promise<string | null> {
    const rows = await queryAll<{ text: string }>(
      this.db.client,
      `SELECT tf.text AS text
       FROM text_features tf
       WHERE tf.source_map_id = ?
       ORDER BY tf._ts_created ASC, tf._id ASC`,
      [sourceMapId],
    );
    if (rows.length === 0) return null;
    return rows.map((row) => row.text).join("\n\n");
  }

  async getSourceMapVector(sourceMapId: string): Promise<Float32Array | null> {
    const row = await queryOne<{ vector_json: string }>(
      this.db.client,
      `SELECT vector_extract(vector) AS vector_json
       FROM vector_features
       WHERE source_map_id = ?
       ORDER BY _ts_created DESC, _id DESC
       LIMIT 1`,
      [sourceMapId],
    );
    if (!row?.vector_json) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.vector_json);
    } catch {
      return null;
    }
    if (
      !Array.isArray(parsed) ||
      !parsed.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      return null;
    }
    return new Float32Array(parsed as number[]);
  }

  async resolveSourceMapMemory(
    sourceMapId: string,
  ): Promise<{ namespace: string; key: string } | null> {
    const row = await queryOne<{ namespace: string; key: string }>(
      this.db.client,
      `SELECT m.namespace AS namespace, m.key AS key
       FROM source_maps sm
       JOIN memories m ON m._id = sm.memory_id
       WHERE sm._id = ?
       LIMIT 1`,
      [sourceMapId],
    );
    if (!row) return null;
    return { namespace: row.namespace, key: row.key };
  }

  async listVectorEmbeddingIndexDimensions(): Promise<number[]> {
    return listVectorEmbeddingIndexDimensionsQuery(this.db);
  }

  async listProvenanceEvents(input: {
    namespace?: string;
    key?: string;
    edgeId?: string;
    edgeMemoryKey?: string;
    limit: number;
    before?: { createdAt: number; id: string };
  }) {
    return listProvenanceEventsQuery(this.db, input);
  }

  async listProvenanceChain(input: { limit: number; beforeRootHex?: string }) {
    return listProvenanceChainQuery(this.db, input);
  }

  async loadGraphEdgesForNamespace(
    namespace: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphEdgeLink[]> {
    if (!this.capabilities.graphIndex) return [];
    return loadGraphEdgesQuery(this.db, namespace, opts);
  }

  async loadNodeLabelsForNamespace(
    namespace: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<Map<string, OntologyLabelInstance[]>> {
    if (!this.capabilities.graphIndex) return new Map();
    return loadNodeLabelsQuery(this.db, namespace, opts);
  }

  async loadNodePropertiesForNamespace(
    namespace: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<Map<string, Record<string, unknown> | null>> {
    if (!this.capabilities.graphIndex) return new Map();
    return loadNodePropertiesQuery(this.db, namespace, opts);
  }

  async listIncidentGraphEdges(
    namespace: string,
    memoryKey: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphEdgeLink[]> {
    if (!this.capabilities.graphIndex) return [];
    return listIncidentGraphEdgesQuery(this.db, namespace, memoryKey, opts);
  }

  async loadNodeLabelsForMemory(namespace: string, memoryKey: string) {
    if (!this.capabilities.graphIndex) return [];
    return loadNodeLabelsForMemoryQuery(this.db, namespace, memoryKey);
  }

  async loadNodePropertiesForMemory(
    namespace: string,
    memoryKey: string,
  ): Promise<Record<string, unknown> | null> {
    if (!this.capabilities.graphIndex) return null;
    return loadNodePropertiesForMemoryQuery(this.db, namespace, memoryKey);
  }

  async loadGraphEdge(
    namespace: string,
    edgeId: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphEdgeLink | null> {
    if (!this.capabilities.graphIndex) return null;
    return loadGraphEdgeQuery(this.db, namespace, edgeId, opts);
  }

  async loadGraphNode(
    namespace: string,
    memoryKey: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphNode | null> {
    if (!this.capabilities.graphIndex) return null;
    return loadGraphNodeQuery(this.db, namespace, memoryKey, opts);
  }

  async listSuppressedNodeKeysForNamespace(namespace: string): Promise<string[]> {
    if (!this.capabilities.graphIndex) return [];
    return listSuppressedNodeKeysForNamespaceQuery(this.db, namespace);
  }

  async countGraphForNamespace(
    namespace: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphNamespaceCounts> {
    if (!this.capabilities.graphIndex) return { nodeCount: 0, edgeCount: 0 };
    return countGraphForNamespaceQuery(this.db, namespace, opts);
  }

  async statsGraphForNamespace(
    namespace: string,
    opts?: { includeSuppressed?: boolean },
  ): Promise<GraphNamespaceStats> {
    if (!this.capabilities.graphIndex) {
      return {
        nodeCount: 0,
        edgeCount: 0,
        suppressedNodeCount: 0,
        suppressedEdgeCount: 0,
        labelKinds: { nodes: {}, edges: {} },
      };
    }
    return statsGraphForNamespaceQuery(this.db, namespace, opts);
  }
}

export async function createMemoriesLibsqlPersistence(
  options: MemoriesLibsqlOptions,
): Promise<MemoriesPersistenceAsync> {
  const db =
    options.db ??
    (() => {
      if (!options.url) {
        throw new Error("createMemoriesLibsqlPersistence: url is required when db is omitted");
      }
      return createLibsqlDatabase({
        url: options.url,
        authToken: options.authToken,
        encryptionKey: options.encryptionKey,
      });
    })();
  if (options.autoMigrate !== false) {
    await migrateMemoriesLibsql(db);
  }
  let vectorAnnSearch = false;
  try {
    await execMultiple(db.client, VECTOR_FEATURES_ANN_INDEX_SQL);
    vectorAnnSearch = true;
  } catch {
    // Local libSQL may reject ANN indexes on generic BLOB vector columns.
  }
  const instance = new MemoriesLibsqlPersistence(
    db,
    options.labelPropsSearchFormatter,
    vectorAnnSearch,
    options.namespacePathPolicy,
    options.contentOutboxRetentionTips,
    options.contentBlobColdStore,
    options.allowDropWithoutColdStore,
  );
  // Proxy so extracted optional methods (e.g. syncLabelPropsSearchFeatures) keep `this`.
  return new Proxy(instance, {
    get(target, prop, receiver) {
      if (prop === "capabilities") {
        return Reflect.get(target, "capabilities", receiver);
      }
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(target, args);
    },
  }) as unknown as MemoriesPersistenceAsync;
}

export { migrateMemoriesLibsql };
