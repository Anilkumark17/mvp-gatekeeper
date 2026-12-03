import { diffTrees } from "./diff.js";
import { assertGitRepo } from "./git.js";
import { loadSnapshot, saveSnapshot } from "./snapshot.js";
import { buildLeafMap, buildTree } from "./tree.js";

export interface ChangeReport {
  repoRoot: string;
  firstRun: boolean;
  rootHash: string;
  previousRootHash: string | null;
  added: string[];
  modified: string[];
  deleted: string[];
  comparisons: number;
  fileCount: number;
  ms: number;
}

export async function detectChanges(repoRoot: string): Promise<ChangeReport> {
  const start = performance.now();
  await assertGitRepo(repoRoot);
  const leaves = await buildLeafMap(repoRoot);
  const tree = buildTree(leaves);
  const previous = await loadSnapshot(repoRoot);
  const diff = diffTrees(previous?.tree ?? null, tree);
  await saveSnapshot(repoRoot, tree);

  return {
    repoRoot,
    firstRun: previous === null,
    rootHash: tree.hash,
    previousRootHash: previous?.rootHash ?? null,
    ...diff,
    fileCount: leaves.size,
    ms: Math.round(performance.now() - start),
  };
}
