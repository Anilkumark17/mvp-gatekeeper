import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

export type Workspaces = Map<string, string>; // package name -> repo-relative directory ("" for the root)

const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".d.ts"] as const;

const cache = new Map<string, Promise<Workspaces>>();

function trackedPackageFiles(root: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["ls-files", "-z", "--", "*package.json"],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`git ls-files failed: ${stderr.trim() || err.message}`));
        else resolve(stdout.split("\0").filter(Boolean));
      },
    );
  });
}

async function read(root: string): Promise<Workspaces> {
  const found: Workspaces = new Map();
  const files = (await trackedPackageFiles(root))
    .filter((f) => path.posix.basename(f) === "package.json" && !f.split("/").includes("node_modules"))
    // Shortest path first, so it wins when a name appears twice.
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  for (const file of files) {
    let name: unknown;
    try {
      name = (JSON.parse(await readFile(path.join(root, file), "utf8")) as { name?: unknown }).name;
    } catch {
      continue;
    }
    if (typeof name !== "string" || name === "") continue;
    if (found.has(name)) {
      if (process.env.GK_DEBUG) console.error(`[graph] duplicate package name ${name}: ignoring ${file}`);
      continue;
    }
    const dir = path.posix.dirname(file);
    found.set(name, dir === "." ? "" : dir);
  }
  return found;
}

// Built once per repository for the life of the process.
export function workspaceMap(root: string): Promise<Workspaces> {
  let map = cache.get(root);
  if (!map) cache.set(root, (map = read(root)));
  return map;
}

// The longest workspace name that the specifier equals or is a subpath of.
export function workspaceOf(workspaces: Workspaces, specifier: string): string | null {
  const parts = specifier.split("/");
  for (let n = parts.length; n > 0; n--) {
    const name = parts.slice(0, n).join("/");
    if (workspaces.has(name)) return name;
  }
  return null;
}

const isFile = (file: string): boolean => existsSync(file) && statSync(file).isFile();

export function resolveInWorkspace(
  root: string,
  workspaces: Workspaces,
  specifier: string,
): ts.ResolvedModuleFull | null {
  const name = workspaceOf(workspaces, specifier);
  if (name === null) return null;
  const dir = path.posix.join(root, workspaces.get(name)!);
  const subpath = specifier.slice(name.length + 1);
  const bases = subpath
    ? [`${dir}/${subpath}`, `${dir}/${subpath}/index`]
    : [`${dir}/src/index`, `${dir}/index`];
  for (const base of bases) {
    for (const extension of EXTENSIONS) {
      if (isFile(base + extension)) {
        return { resolvedFileName: base + extension, extension: extension as ts.Extension, isExternalLibraryImport: false };
      }
    }
  }
  return null;
}
