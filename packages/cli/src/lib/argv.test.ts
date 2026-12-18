import { describe, expect, test } from "bun:test";
import { boolFlag, intFlag, parseArgv, strFlag } from "./argv.ts";

describe("parseArgv", () => {
  test("positional, valued, inline, and boolean flags", () => {
    const { positional, flags } = parseArgv([
      "skills",
      "install",
      "-y",
      "--db",
      "a.db",
      "--limit=5",
      "--json",
    ]);
    expect(positional).toEqual(["skills", "install"]);
    expect(boolFlag(flags, "yes", "y")).toBe(true);
    expect(boolFlag(flags, "json")).toBe(true);
    expect(strFlag(flags, "db")).toBe("a.db");
    expect(strFlag(flags, "limit")).toBe("5");
  });
});

describe("intFlag", () => {
  test("parses positive integers and rejects anything else", () => {
    expect(intFlag({ limit: "5" }, "limit")).toBe(5);
    expect(intFlag({}, "limit")).toBeUndefined();
    for (const bad of ["abc", "0", "-1", "1.5", "2x"]) {
      expect(() => intFlag({ "top-k": bad }, "top-k")).toThrow(
        `--top-k must be a positive integer (got "${bad}")`,
      );
    }
  });
});
