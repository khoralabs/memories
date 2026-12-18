import { boolFlag, type Flags, intFlag } from "../lib/argv.ts";
import { resolveDb } from "../lib/config.ts";
import { out } from "../lib/out.ts";
import { openStore } from "../lib/store.ts";

export async function handleProvenance(flags: Flags): Promise<void> {
  const limit = intFlag(flags, "limit") ?? 20;
  const { client, close } = openStore(resolveDb(flags), { mustExist: true });
  try {
    const p = client.persistence;
    const rootHex = (await p.getProvenanceHeadRootHex()) ?? null;
    const chain = (await p.listProvenanceChain?.({ limit })) ?? [];
    out(
      boolFlag(flags, "json"),
      { rootHex, chain },
      [`root ${rootHex ?? "(none)"}`, ...chain.map((l) => `${l.rootHex}\t${l.eventType}`)].join(
        "\n",
      ),
    );
  } finally {
    close();
  }
}
