import { readFile } from "node:fs/promises";
import path from "node:path";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import { findCallees } from "./callees.js";
import { candidateFiles, findCallers, textCallers } from "./callers.js";
import { findEntry } from "./entry.js";
import { getProject, type Project } from "./project.js";
import { dedupe, edgeKey, MAX_CALLEES, siteText, uniqueByName } from "./shared.js";
import type { CallEdge, CallGraph } from "./types.js";
import { workspaceMap } from "./workspace.js";

const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "return", "function", "constructor", "super"]);

// Every `identifier(` in the start symbol's lines, mapped by unique name.
async function textCallees(repoRoot: string, index: SymbolIndex, start: IndexedSymbol): Promise<CallEdge[]> {
  const lines = (await readFile(path.join(repoRoot, start.file), "utf8")).split("\n");
  const edges: CallEdge[] = [];
  for (let line = start.startLine; line <= start.endLine; line++) {
    const text = lines[line - 1] ?? "";
    if (text.trim().startsWith("@")) continue; // decorator
    for (const [, name] of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!name || KEYWORDS.has(name) || (name === start.name && line === start.startLine)) continue;
      const symbol = uniqueByName(index, name);
      const site = { file: start.file, line, text: siteText(text) };
      edges.push({ symbol, name, site, resolution: symbol ? "name" : "unresolved" });
    }
  }
  return dedupe(edges, edgeKey).slice(0, MAX_CALLEES);
}

export async function buildCallGraph(
  repoRoot: string,
  index: SymbolIndex,
  start: IndexedSymbol,
  opts = { timeoutMs: 20000 },
): Promise<CallGraph> {
  const began = Date.now();
  const deadline = began + opts.timeoutMs;
  // The language service is synchronous, so the limit is checked between its calls.
  const checkTime = (): void => {
    if (Date.now() >= deadline) throw new Error(`timed out after ${opts.timeoutMs}ms`);
  };
  const files = await candidateFiles(repoRoot, start);
  const entry = await findEntry(repoRoot, index, start);
  const workspaces = await workspaceMap(repoRoot);
  let project: Project | undefined;

  try {
    checkTime();
    project = getProject(
      repoRoot,
      start.file,
      (f) => (Object.hasOwn(index.files, f) ? index.files[f]!.hash : undefined),
      workspaces,
    );
    project.setDeadline(deadline);
    const { callees, external } = findCallees(project, index, start, checkTime, workspaces);
    checkTime();
    const found = await findCallers(repoRoot, project, index, start, files, checkTime);
    const filesLoaded = project.service.getProgram()?.getSourceFiles().length ?? 0;
    return {
      start,
      ...found,
      entry,
      callees,
      external,
      stats: {
        ms: Date.now() - began,
        filesLoaded,
        mode: "language-service",
        workspacePackages: workspaces.size,
        workspaceResolutions: project.workspaceResolutions(),
      },
      degraded: false,
      degradedReason: "",
    };
  } catch (err) {
    const timedOut = Date.now() >= deadline;
    return {
      start,
      ...(await textCallers(repoRoot, index, start, files)),
      entry,
      callees: await textCallees(repoRoot, index, start),
      external: [],
      stats: {
        ms: Date.now() - began,
        filesLoaded: 0,
        mode: "text-fallback",
        workspacePackages: workspaces.size,
        workspaceResolutions: 0,
      },
      degraded: true,
      degradedReason: timedOut ? `timed out after ${opts.timeoutMs}ms` : err instanceof Error ? err.message : String(err),
    };
  }
}
