import { readFile } from "node:fs/promises";
import path from "node:path";
import { diffTrees } from "../merkle/diff.js";
import { detectChanges, type ChangeReport } from "../merkle/index.js";
import { loadSnapshot } from "../merkle/snapshot.js";
import { lookupLeaf } from "../merkle/tree.js";
import { extractFile, isIndexable } from "./extract.js";
import { loadIndex, saveIndex } from "./store.js";
import type { SymbolIndex } from "./types.js";

export interface BuildStats {
  mode: "full" | "incremental";
  extracted: number;
  removed: number;
  ms: number;
}

export async function updateIndex(
  repoRoot: string,
): Promise<{ index: SymbolIndex; changes: ChangeReport; stats: BuildStats }> {
  const start = performance.now();
  const changes = await detectChanges(repoRoot);
  const snapshot = await loadSnapshot(repoRoot);
  if (!snapshot) throw new Error(`Merkle snapshot missing after detectChanges: ${repoRoot}`);

  const stored = await loadIndex(repoRoot);
  // A root hash mismatch means the index missed a run and is stale.
  const full = !stored || stored.rootHash !== changes.previousRootHash;
  const index: SymbolIndex = full ? { version: 1, rootHash: "", files: {} } : stored;

  let removed = 0;
  let targets: string[];
  if (full) {
    targets = diffTrees(null, snapshot.tree).added;
    const current = new Set(targets);
    removed = Object.keys(stored?.files ?? {}).filter((f) => !current.has(f)).length;
  } else {
    targets = [...changes.added, ...changes.modified];
    for (const file of changes.deleted) {
      if (Object.hasOwn(index.files, file)) {
        delete index.files[file];
        removed++;
      }
    }
  }

  let extracted = 0;
  for (const file of targets.filter(isIndexable)) {
    const hash = lookupLeaf(snapshot.tree, file);
    let text: string;
    try {
      text = await readFile(path.join(repoRoot, file), "utf8");
    } catch {
      // Unreadable (for example removed since the scan): keep no entry for it.
      delete index.files[file];
      continue;
    }
    if (hash === undefined) continue;
    index.files[file] = { hash, ...extractFile(file, text) };
    extracted++;
  }

  index.rootHash = changes.rootHash;
  await saveIndex(repoRoot, index);

  return {
    index,
    changes,
    stats: { mode: full ? "full" : "incremental", extracted, removed, ms: Math.round(performance.now() - start) },
  };
}
