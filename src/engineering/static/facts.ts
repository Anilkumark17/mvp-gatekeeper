import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isTestPath } from "../../context/index/search.js";
import type { SymbolIndex } from "../../context/index/types.js";
import type { FileFact, ToolStatus } from "./types.js";

const MAX_TEST_FILES = 3;

// Literal pathspecs: names such as [id].ts are not globs.
const git = (repoRoot: string, args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      "git",
      ["--literal-pathspecs", ...args],
      { cwd: repoRoot, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)),
    );
  });

const stem = (file: string): string => path.posix.basename(file).replace(/\.[^.]+$/, "");

const INDEX_STEMS = new Set(["index", "main", "mod"]);
const MAX_TEST_DEPTH = 2;

function nearby(sourceDir: string, testDir: string, indexStyle: boolean): boolean {
  if (testDir === sourceDir || testDir === path.posix.join(sourceDir, "__tests__")) return true;
  if (indexStyle) return false;
  const parent = path.posix.dirname(sourceDir);
  if (testDir === parent || testDir === path.posix.join(parent, "__tests__")) return true;
  const below = sourceDir === "." ? testDir : testDir.startsWith(`${sourceDir}/`) ? testDir.slice(sourceDir.length + 1) : "";
  return below !== "" && below.split("/").length <= MAX_TEST_DEPTH;
}

// Test files named after the file and located near it.
export function testsFor(index: SymbolIndex, file: string): string[] {
  const wanted = stem(file);
  const dir = path.posix.dirname(file);
  const indexStyle = INDEX_STEMS.has(wanted);
  return Object.keys(index.files)
    .filter(
      (f) =>
        f !== file &&
        isTestPath(f) &&
        stem(f).replace(/\.(test|spec)$/, "") === wanted &&
        nearby(dir, path.posix.dirname(f), indexStyle),
    )
    .sort();
}

async function lineCount(repoRoot: string, file: string): Promise<number> {
  try {
    const lines = (await readFile(path.join(repoRoot, file), "utf8")).split("\n");
    return lines.at(-1) === "" ? lines.length - 1 : lines.length;
  } catch {
    return 0;
  }
}

async function uncommitted(repoRoot: string, file: string, lines: number): Promise<FileFact["uncommitted"]> {
  try {
    if ((await git(repoRoot, ["ls-files", "--others", "--exclude-standard", "--", file])).trim()) {
      return { added: lines, removed: 0 };
    }
    const [added, removed] = (await git(repoRoot, ["diff", "--numstat", "HEAD", "--", file])).split("\t");
    return removed === undefined ? null : { added: Number(added) || 0, removed: Number(removed) || 0 };
  } catch {
    return null;
  }
}

export async function collectFileFacts(
  repoRoot: string,
  files: string[],
  index: SymbolIndex,
): Promise<{ facts: Map<string, FileFact>; history: ToolStatus }> {
  const began = Date.now();
  const history: ToolStatus = { name: "git-history", status: "ran", reason: "", ms: 0 };
  try {
    if ((await git(repoRoot, ["rev-parse", "--is-shallow-repository"])).trim() === "true") {
      Object.assign(history, { status: "skipped", reason: "shallow clone" });
    } else {
      await git(repoRoot, ["rev-parse", "--verify", "HEAD"]).catch(() => {
        throw new Error("no commits");
      });
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0]! : String(err);
    Object.assign(history, { status: "failed", reason });
  }

  const facts = new Map<string, FileFact>();
  for (const file of files) {
    const lines = await lineCount(repoRoot, file);
    const tests = testsFor(index, file);
    let churn90d: number | null = null;
    if (history.status === "ran") {
      try {
        const log = await git(repoRoot, ["log", "--since=90.days", "--format=%H", "--", file]);
        churn90d = log.split("\n").filter(Boolean).length;
      } catch (err) {
        Object.assign(history, { status: "failed", reason: String(err).split("\n")[0] });
      }
    }
    facts.set(file, {
      file,
      lines,
      hasTest: tests.length > 0,
      testFiles: tests.slice(0, MAX_TEST_FILES),
      churn90d,
      uncommitted: await uncommitted(repoRoot, file, lines),
    });
  }
  history.ms = Date.now() - began;
  return { facts, history };
}
