import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { routesBySymbol } from "../index/search.js";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import { findSymbolNode } from "./nodes.js";
import { siteText } from "./shared.js";
import type { EntryPoint } from "./types.js";

const ENTRY_DECORATORS = new Set(
  "Get Post Put Patch Delete All Options Head MessagePattern EventPattern Cron Process OnEvent".split(" "),
);

const decoratorName = (decorator: ts.Decorator): string => {
  const expression = decorator.expression;
  return (ts.isCallExpression(expression) ? expression.expression : expression).getText();
};

async function decoratorEntry(repoRoot: string, start: IndexedSymbol): Promise<EntryPoint | null> {
  if (start.kind !== "method") return null;
  let text: string;
  try {
    text = await readFile(path.join(repoRoot, start.file), "utf8");
  } catch {
    return null;
  }
  const source = ts.createSourceFile(start.file, text, ts.ScriptTarget.Latest, true);
  const node = findSymbolNode(source, start)?.node;
  if (!node || !ts.isMethodDeclaration(node)) return null;
  const own = ts.getDecorators(node)?.find((d) => ENTRY_DECORATORS.has(decoratorName(d)));
  if (!own) return null;
  const parent = node.parent;
  const controller = ts.isClassDeclaration(parent)
    ? ts.getDecorators(parent)?.find((d) => decoratorName(d) === "Controller")
    : undefined;
  const parts = [controller, own].filter((d): d is ts.Decorator => d !== undefined);
  return {
    kind: "decorator",
    text: siteText(parts.map((d) => d.getText(source)).join(" ")),
    file: start.file,
    line: source.getLineAndCharacterOfPosition(own.getStart(source)).line + 1,
  };
}

// How the framework reaches the start symbol, if it does.
export async function findEntry(
  repoRoot: string,
  index: SymbolIndex,
  start: IndexedSymbol,
): Promise<EntryPoint | null> {
  const route = routesBySymbol(index).get(start.id)?.[0];
  if (route) return { kind: "route", text: `${route.method} ${route.path}`, file: route.file, line: route.line };
  return decoratorEntry(repoRoot, start);
}
