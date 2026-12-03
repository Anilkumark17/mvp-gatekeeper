// Disk caches of local stages, inside the reviewed repository.
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const hashKey = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export type CacheKind = "graph" | "pack" | "lint";
export const cacheStats: Record<CacheKind, { hits: number; misses: number }> = {
  graph: { hits: 0, misses: 0 },
  pack: { hits: 0, misses: 0 },
  lint: { hits: 0, misses: 0 },
};

export function countCache(kind: CacheKind, hit: boolean, label: string): void {
  cacheStats[kind][hit ? "hits" : "misses"]++;
  if (process.env.GK_DEBUG) console.error(`[cache] ${kind} ${hit ? "hit" : "miss"} ${label}`);
}

const dir = (repoRoot: string): string => path.join(repoRoot, ".gatekeeper", "cache");

export async function readEntry<T>(repoRoot: string, kind: CacheKind, key: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path.join(dir(repoRoot), kind, `${key}.json`), "utf8")) as T;
  } catch {
    return null;
  }
}

// A cache that cannot be written only costs time, so failures are ignored.
export async function writeEntry(repoRoot: string, kind: CacheKind, key: string, value: unknown): Promise<void> {
  try {
    await mkdir(path.join(dir(repoRoot), kind), { recursive: true });
    await writeFile(path.join(dir(repoRoot), ".gitignore"), "*\n");
    await writeFile(path.join(dir(repoRoot), kind, `${key}.json`), JSON.stringify(value));
  } catch {
    return;
  }
}

export async function clearLocalCaches(repoRoot: string): Promise<void> {
  for (const kind of Object.keys(cacheStats)) await rm(path.join(dir(repoRoot), kind), { recursive: true, force: true });
}
