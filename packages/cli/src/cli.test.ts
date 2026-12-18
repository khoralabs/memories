import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CLI = path.join(import.meta.dir, "cli.ts");
const run = (...args: string[]) =>
  Bun.spawnSync(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe" });

test("help and --version", () => {
  expect(run("help").stdout.toString()).toContain("integrate-plan");
  expect(run("--version").stdout.toString().trim()).toMatch(/^\d+\.\d+\.\d+/);
});

test("write → search → get → provenance round trip", () => {
  const db = path.join(mkdtempSync(path.join(tmpdir(), "memories-cli-")), "m.db");
  const base = ["--db", db, "--namespace", "ns"];
  expect(run("write", ...base, "--key", "k1", "--text", "zebra crossing").exitCode).toBe(0);
  const hits = JSON.parse(run("search", ...base, "--query", "zebra", "--json").stdout.toString());
  expect(hits[0].memory_key).toBe("k1");
  expect(run("get", ...base, "--key", "k1").stdout.toString()).toContain("zebra crossing");
  const plan = path.join(path.dirname(db), "plan.json");
  writeFileSync(
    plan,
    JSON.stringify({
      nodeLabels: { Memory: {} },
      edges: [{ References: {}, memory: "k1", direction: "out" }],
    }),
  );
  const ip = run("integrate-plan", ...base, "--key", "k2", "--plan", plan, "--text", "zebra herd");
  expect(ip.exitCode, ip.stderr.toString()).toBe(0);
  const prov = JSON.parse(run("provenance", "--db", db, "--json").stdout.toString());
  expect(prov).toHaveProperty("rootHex");
});

const tempDb = () => path.join(mkdtempSync(path.join(tmpdir(), "memories-cli-")), "m.db");

test("get omits system search-meta entries unless --all", () => {
  const base = ["--db", tempDb(), "--namespace", "ns"];
  expect(run("write", ...base, "--key", "k1", "--text", "zebra crossing").exitCode).toBe(0);
  const keys = (...extra: string[]) =>
    JSON.parse(
      run("get", ...base, "--key", "k1", "--json", ...extra).stdout.toString(),
    ).sources.map((s: { sourceKey: string }) => s.sourceKey);
  expect(keys()).toEqual(["text"]);
  expect(keys("--all")).toContain("__mem_search_meta__");
  expect(
    run("get", ...base, "--key", "k1")
      .stdout.toString()
      .trim(),
  ).toBe("zebra crossing");
});

test("integrate-plan without --text reuses the stored text entry", () => {
  const db = tempDb();
  const base = ["--db", db, "--namespace", "ns"];
  expect(run("write", ...base, "--key", "k1", "--text", "zebra crossing").exitCode).toBe(0);
  const plan = path.join(path.dirname(db), "plan.json");
  writeFileSync(plan, JSON.stringify({ nodeLabels: { Memory: {} }, edges: [] }));
  const ip = run("integrate-plan", ...base, "--key", "k1", "--plan", plan);
  expect(ip.exitCode, ip.stderr.toString()).toBe(0);
  expect(
    run("get", ...base, "--key", "k1")
      .stdout.toString()
      .trim(),
  ).toBe("zebra crossing");
  const missing = run("integrate-plan", ...base, "--key", "nope", "--plan", plan);
  expect(missing.exitCode).toBe(1);
  expect(missing.stderr.toString()).toContain("--text is required");
});

test("invalid --top-k / --limit fail with a flag error", () => {
  const base = ["--db", tempDb(), "--namespace", "ns"];
  expect(run("write", ...base, "--key", "k1", "--text", "zebra").exitCode).toBe(0);
  const search = run("search", ...base, "--query", "zebra", "--top-k", "abc");
  expect(search.exitCode).toBe(1);
  expect(search.stderr.toString()).toContain('--top-k must be a positive integer (got "abc")');
  const prov = run("provenance", ...base, "--limit", "0");
  expect(prov.exitCode).toBe(1);
  expect(prov.stderr.toString()).toContain("--limit must be a positive integer");
});

test("read commands fail on a missing --db instead of creating it", () => {
  const db = tempDb();
  for (const args of [
    ["search", "--namespace", "ns", "--query", "x"],
    ["get", "--namespace", "ns", "--key", "k"],
    ["namespaces"],
    ["provenance"],
  ]) {
    const r = run(...args, "--db", db);
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toContain(`database not found: ${db}`);
  }
  expect(existsSync(db)).toBe(false);
  expect(run("write", "--db", db, "--namespace", "ns", "--key", "k", "--text", "t").exitCode).toBe(
    0,
  );
  expect(existsSync(db)).toBe(true);
});
