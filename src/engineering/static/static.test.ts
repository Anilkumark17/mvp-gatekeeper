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
import { runStaticChecks, runStaticChecksForPlan, STATIC_FACTS_TOKEN_CAP } from "./index.js";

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
  });

  it("reports uncommitted lines only for edited files", async () => {
    const { files: facts, text } = await check([item("src/bar.ts", 1, 1), item("src/foo.ts", 1, 1)]);
    expect(facts.map((f) => f.uncommitted)).toEqual([{ added: 2, removed: 1 }, null]);
    expect(text).toContain("uncommitted: +2/-1");
    expect(text).toContain("uncommitted: clean");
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
