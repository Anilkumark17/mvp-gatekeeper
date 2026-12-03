import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { updateIndex } from "../../context/index/build.js";
import type { SymbolIndex } from "../../context/index/types.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack, PackItem } from "../../context/pack/types.js";
import { lintFile } from "./eslint.js";
import { testsFor } from "./facts.js";
import { renderFacts, runStaticChecks, runStaticChecksForPlan, sortFindings, STATIC_FACTS_TOKEN_CAP } from "./index.js";
import type { FileFact, FindingSeverity, StaticFinding } from "./types.js";

const counter: TokenCounter = { count: (t) => Math.ceil(t.length / 4), kind: "estimate" };
let repo: string;
let shallow: string;
let index: SymbolIndex;

// The function starts on line 3 and has complexity 17.
const complex = `// a
// b
export function tangle(x: number) {
${Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) x++;`).join("\n")}
  return x;
}
`;
const files: Record<string, string> = {
  "src/complex.ts": complex,
  "src/params.ts": "export function many(a: 1, b: 2, c: 3, d: 4, e: 5, f: 6) {\n  return [a, b, c, d, e, f];\n}\n",
  "src/broken.ts": "export function broken( {\n",
  "src/foo.ts": "export const foo = 1;\n",
  "src/foo.test.ts": "export const t = 1;\n",
  "src/bar.ts": "export const bar = 1;\n",
};

const item = (file: string, startLine: number, endLine: number): PackItem => ({
  role: "start",
  symbolId: `${file}#s`,
  file,
  startLine,
  endLine,
  form: "full",
  tokens: 0,
  changed: false,
});

const packOf = (items: PackItem[], subtaskId = "S1"): ContextPack => ({
  subtaskId,
  text: "",
  tokens: 0,
  budget: 4000,
  tokenizer: "estimate",
  items,
  omitted: [],
  degraded: false,
  degradedReasons: [],
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" });

const check = (items: PackItem[], root = repo) => runStaticChecks(root, packOf(items), index, counter);

describe("static checks", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    repo = await mkdtemp(path.join(os.tmpdir(), "gk static "));
    git(repo, "init");
    git(repo, "config", "core.autocrlf", "false");
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
      await writeFile(path.join(repo, file), content);
    }
    git(repo, "add", "-A");
    git(repo, "commit", "-m", "one");
    await writeFile(path.join(repo, "src/bar.ts"), "export const bar = 2;\nexport const baz = 3;\n");
    git(repo, "commit", "-am", "two");
    shallow = await mkdtemp(path.join(os.tmpdir(), "gk shallow "));
    git(repo, "clone", "--depth", "1", pathToFileURL(repo).href, shallow);
    index = (await updateIndex(repo)).index;
    await writeFile(path.join(repo, "src/bar.ts"), "export const bar = 4;\nexport const baz = 3;\nexport const q = 5;\n");
  });

  afterAll(async () => {
    for (const dir of [repo, shallow]) await rm(dir, { recursive: true, force: true });
  });

  it("reports complexity on the declaration line with the item's symbol", async () => {
    const { findings } = await check([item("src/complex.ts", 3, 21)]);
    expect(findings).toMatchObject([
      { rule: "complexity", severity: "warning", line: 3, symbolId: "src/complex.ts#s" },
    ]);
    expect((await check([item("src/params.ts", 1, 3)])).findings.map((f) => f.rule)).toEqual(["max-params"]);
  });

  it("filters out findings outside every pack range", async () => {
    expect((await check([item("src/complex.ts", 5, 21)])).findings).toEqual([]);
  });

  it("turns a syntax error into an info finding", async () => {
    const facts = await check([item("src/broken.ts", 1, 2)]);
    expect(facts.findings).toMatchObject([{ rule: "parse-error", severity: "info" }]);
    expect(facts.tools[0]).toMatchObject({ name: "eslint-builtin", status: "ran" });
  });

  it("matches test files by name", async () => {
    const { files: facts } = await check([item("src/foo.ts", 1, 1), item("src/bar.ts", 1, 1)]);
    expect(facts.map((f) => [f.hasTest, f.testFiles])).toEqual([
      [true, ["src/foo.test.ts"]],
      [false, []],
    ]);
  });

  it("counts churn, and reports it unknown for a shallow clone", async () => {
    const full = await check([item("src/bar.ts", 1, 1)]);
    expect(full.files[0]!.churn90d).toBe(2);
    const cut = await check([item("src/bar.ts", 1, 1)], shallow);
    expect(cut.files[0]!.churn90d).toBeNull();
    expect(cut.tools[1]).toMatchObject({ name: "git-history", status: "skipped", reason: "shallow clone" });
    expect(cut.text).toContain("Notes: churn unknown (shallow clone); not run: dependency-cruiser, npm-audit (deferred v1)");
    expect(cut.text).not.toContain("churn 2");
  });

  it("reports uncommitted lines only for edited files", async () => {
    const { files: facts, text } = await check([item("src/bar.ts", 1, 1), item("src/foo.ts", 1, 1)]);
    expect(facts.map((f) => f.uncommitted)).toEqual([{ added: 2, removed: 1 }, null]);
    expect(text).toContain("- bar.ts · 3L · tests: 0 · churn 2 · +2/-1");
    expect(text).toContain("- foo.ts · 1L · tests: 1 (foo.test.ts) · churn 1\n");
    expect(text).not.toContain("clean");
  });

  it("drops findings to fit the cap and updates the count", async () => {
    await writeFile(path.join(repo, "src/many.ts"), "export const a: any = 1;\n".repeat(30));
    const facts = await check([item("src/many.ts", 1, 30)]);
    expect(facts.findings).toHaveLength(25);
    expect(facts.tokens).toBeLessThanOrEqual(STATIC_FACTS_TOKEN_CAP);
    const [, shown, total] = /Findings \((\d+) of (\d+)\)/.exec(facts.text)!;
    expect(Number(total)).toBe(30);
    expect(Number(shown)).toBeLessThan(25);
    expect(facts.text.match(/^- warning /gm) ?? []).toHaveLength(Number(shown));
  });

  it("lints a file shared by two packs once", async () => {
    const spy = vi.fn(lintFile);
    const shared = item("src/complex.ts", 3, 21);
    const out = await runStaticChecksForPlan(repo, [packOf([shared]), packOf([shared], "S2")], index, counter, {
      lintFile: spy,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(out.map((f) => [f.subtaskId, f.findings.length])).toEqual([
      ["S1", 1],
      ["S2", 1],
    ]);
  });

  it("is deterministic", async () => {
    const items = [item("src/complex.ts", 3, 21), item("src/bar.ts", 1, 1)];
    expect((await check(items)).text).toBe((await check(items)).text);
  });
});

const finding = (
  severity: FindingSeverity,
  rule: string,
  file: string,
  message: string,
  name = "handler",
): StaticFinding => ({ severity, rule, file, line: 81, message, symbolId: `${file}#${name}`, source: "eslint-builtin" });

const dir = "apps/api/v2/src/platform/bookings/2024-08-13";
const service = `${dir}/services/bookings.service.ts`;
const four = sortFindings([
  finding("warning", "@typescript-eslint/no-unused-vars", service, "'res' is assigned a value but never used."),
  finding("warning", "complexity", service, "Async method 'getBooking' has a complexity of 20. Maximum allowed is 15.", "S.getBooking"),
  finding("warning", "max-lines-per-function", service, "Async function 'handler' has too many lines (383). Maximum allowed is 80."),
  finding("warning", "complexity", service, "Async function 'handler' has a complexity of 128. Maximum allowed is 15."),
]);
const longFiles: FileFact[] = Array.from({ length: 40 }, (_, i) => ({
  file: `${dir}/services/a-rather-long-service-file-name-${i}.service.ts`,
  lines: 100,
  hasTest: false,
  testFiles: [],
  churn90d: null,
  uncommitted: null,
}));

describe("facts text", () => {
  it("keeps all 4 findings and drops file lines first", () => {
    const text = renderFacts(longFiles, four, 4, [], counter);
    expect(counter.count(text)).toBeLessThanOrEqual(STATIC_FACTS_TOKEN_CAP);
    expect(text).toContain("Findings (4 of 4):");
    const shownFiles = text.match(/^- a-rather/gm)?.length ?? 0;
    expect(shownFiles).toBeLessThan(longFiles.length);
  });

  it("orders by severity, rule and measured value", () => {
    const sorted = sortFindings([...four, finding("error", "eqeqeq", service, "x")]);
    expect(sorted.map((f) => f.severity)).toEqual(["error", "warning", "warning", "warning", "warning"]);
    expect(sorted.slice(1).map((f) => /\d+/.exec(f.message)?.[0] ?? f.rule)).toEqual([
      "128",
      "20",
      "383",
      "@typescript-eslint/no-unused-vars",
    ]);
  });

  it("prints the common prefix once and drops the restated name", () => {
    const text = renderFacts(longFiles.slice(0, 2), four, 4, [], counter);
    expect(text.split(`${dir}/services/`)).toHaveLength(2);
    expect(text).toContain(`Files (paths relative to ${dir}/services/):`);
    expect(text).toContain("- warning complexity bookings.service.ts:81 handler — Async function has a complexity of 128.");
    expect(text).toContain("— 'res' is assigned a value but never used.");
  });

  it("drops info before warning before error", () => {
    const many = (severity: FindingSeverity, n: number) =>
      Array.from({ length: n }, () => finding(severity, "eqeqeq", service, `${severity} ${"x".repeat(90)}`));
    const shown = (errors: number, warnings: number, infos: number) => {
      const all = sortFindings([...many("info", infos), ...many("warning", warnings), ...many("error", errors)]);
      const text = renderFacts(longFiles, all, all.length, [], counter);
      expect(text).not.toContain("a-rather");
      return ["error", "warning", "info"].map((s) => text.match(new RegExp(`^- ${s} `, "gm"))?.length ?? 0);
    };
    const [errors, warnings, infos] = shown(3, 3, 20);
    expect([errors, warnings]).toEqual([3, 3]);
    expect(infos).toBeLessThan(20);
    const [e, w, i] = shown(3, 20, 3);
    expect([e, i]).toEqual([3, 0]);
    expect(w).toBeLessThan(20);
    expect(shown(30, 3, 3).slice(1)).toEqual([0, 0]);
  });
});

describe("testsFor", () => {
  const indexOf = (...paths: string[]) =>
    ({ version: 1, rootHash: "", files: Object.fromEntries(paths.map((p) => [p, {}])) }) as unknown as SymbolIndex;

  it("matches by name only near the source file", () => {
    expect(testsFor(indexOf("src/b/index.test.ts", "index.test.ts"), "src/a/index.ts")).toEqual([]);
    const nested = "lib/handleCancelBooking/test/handleCancelBooking.test.ts";
    expect(testsFor(indexOf(nested), "lib/handleCancelBooking.ts")).toEqual([nested]);
    expect(testsFor(indexOf("src/__tests__/foo.test.ts"), "src/foo.ts")).toEqual(["src/__tests__/foo.test.ts"]);
    expect(testsFor(indexOf("src/a/b/c/foo.test.ts", "other/foo.test.ts"), "src/foo.ts")).toEqual([]);
  });
});

describe("facts file list", { timeout: 60_000 }, () => {
  it("lists a file once when several pack items share it", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gk dedup "));
    await writeFile(path.join(dir, "a.ts"), "export const a = 1;\nexport const b = 2;\n");
    const pack = packOf([item("a.ts", 1, 1), item("a.ts", 2, 2)]);
    const out = await runStaticChecks(dir, pack, { version: 1, rootHash: "", files: {} }, counter);
    await rm(dir, { recursive: true, force: true });
    expect(out.files.map((f) => f.file)).toEqual(["a.ts"]);
    expect(out.text.match(/a\.ts · /g)).toHaveLength(1);
  });
});
