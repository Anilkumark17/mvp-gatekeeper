import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MerkleNode } from "./tree.js";

const VERSION = 1;

export interface Snapshot {
  version: typeof VERSION;
  rootHash: string;
  tree: MerkleNode;
  createdAt: string;
}

const snapshotPath = (root: string): string => path.join(root, ".gatekeeper", "index", "merkle.json");

export async function loadSnapshot(root: string): Promise<Snapshot | null> {
  try {
    const data = JSON.parse(await readFile(snapshotPath(root), "utf8")) as Partial<Snapshot>;
    if (data.version !== VERSION || typeof data.rootHash !== "string" || !data.tree) return null;
    return data as Snapshot;
  } catch {
    return null;
  }
}

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value));
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function saveSnapshot(root: string, tree: MerkleNode): Promise<void> {
  const file = snapshotPath(root);
  await mkdir(path.dirname(file), { recursive: true });

  try {
    // "wx" creates the file only if it is missing.
    await writeFile(path.join(root, ".gatekeeper", ".gitignore"), "cache/\nindex/\n", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }

  const snapshot: Snapshot = {
    version: VERSION,
    rootHash: tree.hash,
    tree,
    createdAt: new Date().toISOString(),
  };
  await writeJsonAtomic(file, snapshot);
}
