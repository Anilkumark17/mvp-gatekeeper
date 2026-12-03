import type { MerkleNode } from "./tree.js";

export interface TreeDiff {
  added: string[];
  modified: string[];
  deleted: string[];
  comparisons: number;
}

function collect(node: MerkleNode, at: string, into: string[]): void {
  if (!node.children) {
    into.push(at);
    return;
  }
  for (const [name, child] of Object.entries(node.children)) {
    collect(child, at ? `${at}/${name}` : name, into);
  }
}

// Own properties only: a file named "constructor" must not resolve to Object.prototype.
const child = (nodes: Record<string, MerkleNode>, name: string): MerkleNode | undefined =>
  Object.hasOwn(nodes, name) ? nodes[name] : undefined;

export function diffTrees(prev: MerkleNode | null, next: MerkleNode): TreeDiff {
  const result: TreeDiff = { added: [], modified: [], deleted: [], comparisons: 0 };

  function walk(a: MerkleNode, b: MerkleNode, at: string): void {
    result.comparisons++;
    const sameType = Boolean(a.children) === Boolean(b.children);
    if (sameType && a.hash === b.hash) return;

    if (!sameType) {
      collect(a, at, result.deleted);
      collect(b, at, result.added);
      return;
    }
    if (!a.children || !b.children) {
      result.modified.push(at);
      return;
    }
    const join = (name: string): string => (at ? `${at}/${name}` : name);
    for (const [name, node] of Object.entries(b.children)) {
      const old = child(a.children, name);
      if (old) walk(old, node, join(name));
      else collect(node, join(name), result.added);
    }
    for (const [name, node] of Object.entries(a.children)) {
      if (!child(b.children, name)) collect(node, join(name), result.deleted);
    }
  }

  if (prev) walk(prev, next, "");
  else collect(next, "", result.added);

  result.added.sort();
  result.modified.sort();
  result.deleted.sort();
  return result;
}
