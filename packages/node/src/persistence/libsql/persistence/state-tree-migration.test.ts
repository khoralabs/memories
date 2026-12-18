import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeMemoryAsync } from "../../../core/index";
import { createLibsqlDatabase, execSql } from "./client";
import { migrateMemoriesLibsql } from "./migrations";
import { createMemoriesLibsqlPersistence } from "./persistence";

const merge = (
  persistence: Awaited<ReturnType<typeof createMemoriesLibsqlPersistence>>,
  key: string,
  text: string,
) =>
  mergeMemoryAsync(
    { persistence },
    { key, namespace: "ns", content: [{ key: "alpha", text }], labels: [] },
  );

test("0.11.0 libsql migration backfills the state tree from existing source maps", async () => {
  const dir = mkdtempSync(join(tmpdir(), "memories-libsql-backfill-"));
  const db = createLibsqlDatabase({ url: `file:${join(dir, "test.db")}` });
  const persistence = await createMemoriesLibsqlPersistence({ db });
  await merge(persistence, "one", "x");
  await merge(persistence, "two", "y");
  const expected = await persistence.getStateRootHex?.();
  expect(expected).toBeDefined();

  for (const table of [
    "memory_state_entries",
    "memory_state_bucket_roots",
    "memory_state_buckets",
    "memory_state_snapshots",
    "memory_audit_commits",
    "memory_search_index_outbox",
  ]) {
    await execSql(db.client, `DROP TABLE ${table}`);
  }
  await execSql(db.client, `DELETE FROM _schema_version WHERE version = '0.11.0'`);
  await migrateMemoriesLibsql(db);

  expect(await persistence.getStateRootHex?.()).toBe(expected);
});
