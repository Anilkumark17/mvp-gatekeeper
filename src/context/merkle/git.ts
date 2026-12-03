import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import path from "node:path";

const MAX_BUFFER = 256 * 1024 * 1024;

function git(root: string, args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      args,
      { cwd: root, maxBuffer: MAX_BUFFER, encoding: "utf8" },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`git ${args[0]} failed: ${stderr.trim() || err.message}`));
        else resolve(stdout);
      },
    );
    if (input !== undefined) child.stdin?.end(input);
  });
}

const records = (out: string): string[] => out.split("\0").filter(Boolean);

export async function assertGitRepo(root: string): Promise<void> {
  if (!path.isAbsolute(root)) throw new Error(`repoRoot must be an absolute path: ${root}`);
  let prefix: string;
  try {
    await git(root, ["rev-parse", "--show-toplevel"]);
    prefix = (await git(root, ["rev-parse", "--show-prefix"])).trim();
  } catch (err) {
    throw new Error(`not a git repository: ${root}`, { cause: err });
  }
  // `git status` paths are relative to the top level, so a subfolder would mix two bases.
  if (prefix !== "") throw new Error(`repoRoot must be the repository top level, not a subfolder: ${root}`);
}

export async function listIndexBlobs(root: string): Promise<Map<string, string>> {
  const blobs = new Map<string, string>();
  for (const record of records(await git(root, ["ls-files", "-s", "-z"]))) {
    const tab = record.indexOf("\t");
    const [, hash, stage] = record.slice(0, tab).split(" ");
    if (stage === "0" && hash) blobs.set(record.slice(tab + 1), hash);
  }
  return blobs;
}

export interface DirtyFiles {
  modified: string[];
  untracked: string[];
  deleted: string[];
}

// "file" for regular files and symlinks to them; directories are submodules or nested repos.
async function kindOf(file: string): Promise<"file" | "other" | "missing"> {
  try {
    const info = await lstat(file);
    return info.isFile() || info.isSymbolicLink() ? "file" : "other";
  } catch {
    return "missing";
  }
}

export async function listDirty(root: string): Promise<DirtyFiles> {
  const out = records(await git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]));
  const modified = new Set<string>();
  const untracked = new Set<string>();
  const deleted = new Set<string>();
  const entries: { xy: string; file: string }[] = [];

  for (let i = 0; i < out.length; i++) {
    const record = out[i]!;
    const xy = record.slice(0, 2);
    entries.push({ xy, file: record.slice(3) });
    // Renames and copies are followed by an extra record holding the origin path.
    if (xy.includes("R") || xy.includes("C")) {
      const origin = out[++i];
      if (origin && xy.includes("R")) deleted.add(origin);
    }
  }

  for (const { xy, file } of entries) {
    const kind = await kindOf(path.join(root, file));
    if (xy === "??") {
      if (kind === "file") untracked.add(file);
    } else if (kind === "missing" || xy.includes("D")) {
      deleted.add(file);
    } else if (kind === "file") {
      modified.add(file);
    }
  }
  // A path removed from the index but still on disk is also listed as untracked: it exists.
  for (const file of untracked) deleted.delete(file);

  return { modified: [...modified], untracked: [...untracked], deleted: [...deleted] };
}

export async function hashFiles(root: string, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const out = await git(root, ["hash-object", "--stdin-paths"], paths.join("\n") + "\n");
  const hashes = out.split("\n").filter(Boolean);
  if (hashes.length !== paths.length) {
    throw new Error(`git hash-object returned ${hashes.length} hashes for ${paths.length} paths`);
  }
  return new Map(paths.map((p, i) => [p, hashes[i]!.trim()]));
}
