import { runStandardHybridMemorySearch } from "@khoralabs/memories-node/helpers/agent";
import { boolFlag, type Flags, intFlag } from "../lib/argv.ts";
import { requireFlag, resolveDb, resolveNamespace } from "../lib/config.ts";
import { out } from "../lib/out.ts";
import { openStore } from "../lib/store.ts";

export async function handleSearch(flags: Flags): Promise<void> {
  const topK = intFlag(flags, "top-k");
  const { client, close } = openStore(resolveDb(flags), { mustExist: true });
  try {
    const hits = await runStandardHybridMemorySearch(client, {
      namespace: resolveNamespace(flags),
      query: requireFlag(flags, "query"),
      ...(topK !== undefined ? { topK } : {}),
    });
    out(
      boolFlag(flags, "json"),
      hits,
      hits.map((h) => `${h.score.toFixed(3)}\t${h.namespace}\t${h.memory_key}`).join("\n"),
    );
  } finally {
    close();
  }
}
