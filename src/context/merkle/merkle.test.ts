import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { diffTrees } from "./diff.js";
import { detectChanges } from "./index.js";
import { loadSnapshot } from "./snapshot.js";
import { buildTree } from "./tree.js";

let repo: string;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });

async function write(file: string, content: string) {
  await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await writeFile(path.join(repo, file), content);
}

const leaves = (entries: Record<string, string>) => new Map(Object.entries(entries));
const none = { added: [], modified: [], deleted: [] };

// These tests share one repository and run in order.
describe("detectChanges", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    repo = await mkdtemp(path.join(os.tmpdir(), "gk merkle "));
    git("init");
    git("config", "core.autocrlf", "false");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    for (const file of ["src/routes/login.ts", "src/routes/users.ts", "src/services/auth.ts", "README.md"]) {
      await write(file, `// ${file}\n`);
    }
    git("add", "-A");
    git("commit", "-m", "init");
  });

  afterAll(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it("reports every file on the first run and saves a snapshot", async () => {
    const report = await detectChanges(repo);
    expect(report.firstRun).toBe(true);
    expect(report.added).toEqual([
      "README.md",
      "src/routes/login.ts",
      "src/routes/users.ts",
      "src/services/auth.ts",
    ]);
    expect(existsSync(path.join(repo, ".gatekeeper/index/merkle.json"))).toBe(true);
  });

  it("stops at the root when nothing changed", async () => {
    const report = await detectChanges(repo);
    expect(report).toMatchObject({ ...none, firstRun: false, comparisons: 1 });
    expect(report.rootHash).toBe(report.previousRootHash);
  });

  it("detects an unstaged edit", async () => {
    await write("src/routes/users.ts", "// edited\n");
    const report = await detectChanges(repo);
    expect(report.modified).toEqual(["src/routes/users.ts"]);
    // root, README.md, src, routes, services, login.ts, users.ts
    expect(report.comparisons).toBe(7);
  });

  it("detects an untracked file", async () => {
    await write("src/routes/health.ts", "// health\n");
    expect((await detectChanges(repo)).added).toEqual(["src/routes/health.ts"]);
  });

  it("detects a deletion and drops the empty folder", async () => {
    await rm(path.join(repo, "src/services/auth.ts"));
    expect((await detectChanges(repo)).deleted).toEqual(["src/services/auth.ts"]);
    const snapshot = await loadSnapshot(repo);
    expect(snapshot?.tree.children?.src?.children).not.toHaveProperty("services");
  });

  it("detects a staged change", async () => {
    await write("README.md", "staged\n");
    git("add", "README.md");
    expect((await detectChanges(repo)).modified).toEqual(["README.md"]);
  });

  it("ignores files under .gatekeeper/", async () => {
    await write(".gatekeeper/notes.txt", "internal\n");
    await write(".gatekeeper/cache/x.json", "{}");
    expect(await detectChanges(repo)).toMatchObject({ ...none, comparisons: 1 });
  });

  it("handles a path containing a space", async () => {
    await write("src/my file.ts", "one\n");
    expect((await detectChanges(repo)).added).toEqual(["src/my file.ts"]);
    await write("src/my file.ts", "two\n");
    expect((await detectChanges(repo)).modified).toEqual(["src/my file.ts"]);
  });

  it("reports a rename as delete plus add", async () => {
    git("mv", "src/routes/login.ts", "src/routes/signin.ts");
    const report = await detectChanges(repo);
    expect(report.deleted).toEqual(["src/routes/login.ts"]);
    expect(report.added).toEqual(["src/routes/signin.ts"]);
  });
});

describe("tree", () => {
  it("gives the same root hash in any leaf order", () => {
    const entries: [string, string][] = [["b/y", "2"], ["a", "1"], ["b/x", "3"]];
    expect(buildTree(new Map(entries)).hash).toBe(buildTree(new Map([...entries].reverse())).hash);
  });

  it("reports a file replaced by a directory", () => {
    const diff = diffTrees(buildTree(leaves({ a: "1" })), buildTree(leaves({ "a/b": "1" })));
    expect(diff).toMatchObject({ added: ["a/b"], deleted: ["a"], modified: [] });
  });

  it("reports every file in a new nested directory", () => {
    const diff = diffTrees(
      buildTree(leaves({ k: "1" })),
      buildTree(leaves({ k: "1", "n/m/two": "3", "n/one": "2" })),
    );
    expect(diff).toMatchObject({ added: ["n/m/two", "n/one"], deleted: [], modified: [] });
  });
});
