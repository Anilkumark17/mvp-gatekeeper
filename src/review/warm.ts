// Pays the one-off costs of a repository before its first review.
import path from "node:path";
import { getProject } from "../context/graph/project.js";
import { workspaceMap } from "../context/graph/workspace.js";
import { updateIndex } from "../context/index/build.js";
import { loadTokenCounter } from "../context/pack/tokenizer.js";
import { eslintFor, lintFile } from "../engineering/static/eslint.js";

export type WarmState = "ready" | "warming" | "failed";
export const warmState: Record<string, WarmState> = {};

async function warmRepo(repoRoot: string): Promise<void> {
  const { index } = await updateIndex(repoRoot);
  const files = Object.keys(index.files).sort();
  const main = files.find((f) => /(^|\/)src\/.*\.tsx?$/.test(f)) ?? files.find((f) => /\.tsx?$/.test(f));
  if (main) {
    const project = getProject(repoRoot, main, (f) => index.files[f]?.hash, await workspaceMap(repoRoot));
    project.service.getProgram();
  }
  // The first lint loads the parser and rules, so it is done here.
  if (main) await lintFile(repoRoot, main);
  else eslintFor(repoRoot);
}

const defaults = { warmRepo, loadTokenCounter: async () => void (await loadTokenCounter()) };

export async function warmUp(repos: string[], deps: typeof defaults = defaults): Promise<void> {
  const began = Date.now();
  for (const repo of repos) warmState[repo] = "warming";
  const report = (what: string, err: unknown) =>
    console.error(`[warm] ${what} failed: ${err instanceof Error ? err.message : String(err)}`);
  await deps.loadTokenCounter().catch((err: unknown) => report("tokenizer", err));
  for (const repo of repos) {
    const from = Date.now();
    try {
      await deps.warmRepo(path.resolve(repo));
      warmState[repo] = "ready";
      console.log(`[warm] ${repo} ready in ${Date.now() - from}ms`);
    } catch (err) {
      warmState[repo] = "failed";
      report(repo, err);
    }
  }
  console.log(`[warm] done in ${Date.now() - began}ms`);
}
