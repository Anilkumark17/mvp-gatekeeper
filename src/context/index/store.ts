import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "../merkle/snapshot.js";
import type { SymbolIndex } from "./types.js";

const indexPath = (root: string): string => path.join(root, ".gatekeeper", "index", "symbols.json");

export async function loadIndex(root: string): Promise<SymbolIndex | null> {
  try {
    const data = JSON.parse(await readFile(indexPath(root), "utf8")) as Partial<SymbolIndex>;
    if (data.version !== 1 || typeof data.rootHash !== "string" || !data.files) return null;
    return data as SymbolIndex;
  } catch {
    return null;
  }
}

export async function saveIndex(root: string, index: SymbolIndex): Promise<void> {
  await writeJsonAtomic(indexPath(root), index);
}
