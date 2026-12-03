import { createHash } from "node:crypto";
import { hashFiles, listDirty, listIndexBlobs } from "./git.js";

export interface MerkleNode {
  hash: string;
  children?: Record<string, MerkleNode>; // present on directories only
}

export async function buildLeafMap(root: string): Promise<Map<string, string>> {
  const leaves = await listIndexBlobs(root);
  const dirty = await listDirty(root);
  const own = (p: string): boolean => p.startsWith(".gatekeeper/");

  const toHash = [...dirty.modified, ...dirty.untracked].filter((p) => !own(p));
  for (const [file, hash] of await hashFiles(root, toHash)) leaves.set(file, hash);
  for (const file of dirty.deleted) leaves.delete(file);
  for (const file of leaves.keys()) if (own(file)) leaves.delete(file);
  return leaves;
}

interface Dir {
  dirs: Map<string, Dir>;
  files: Map<string, string>;
}

const emptyDir = (): Dir => ({ dirs: new Map(), files: new Map() });

function seal(dir: Dir): MerkleNode {
  const entries: [string, MerkleNode][] = [
    ...[...dir.files].map(([name, hash]): [string, MerkleNode] => [name, { hash }]),
    ...[...dir.dirs].map(([name, sub]): [string, MerkleNode] => [name, seal(sub)]),
  ];
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = createHash("sha256")
    .update(entries.map(([name, node]) => `${name}:${node.hash}\n`).join(""))
    .digest("hex");
  return { hash, children: Object.fromEntries(entries) };
}

export function buildTree(leaves: Map<string, string>): MerkleNode {
  const root = emptyDir();
  for (const [file, hash] of leaves) {
    const parts = file.split("/");
    const name = parts.pop()!;
    let dir = root;
    for (const part of parts) {
      let next = dir.dirs.get(part);
      if (!next) dir.dirs.set(part, (next = emptyDir()));
      dir = next;
    }
    dir.files.set(name, hash);
  }
  return seal(root);
}

// Blob hash of the file at a repo-relative path, or undefined if there is no such file.
export function lookupLeaf(tree: MerkleNode, file: string): string | undefined {
  let node: MerkleNode = tree;
  for (const part of file.split("/")) {
    if (!node.children || !Object.hasOwn(node.children, part)) return undefined;
    node = node.children[part]!;
  }
  return node.children ? undefined : node.hash;
}
