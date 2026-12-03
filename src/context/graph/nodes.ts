import ts from "typescript";
import type { IndexedSymbol } from "../index/types.js";

export interface SymbolNode {
  node: ts.Node; // the function, class or method that holds the body
  name: ts.Node | undefined;
}

const lineOf = (source: ts.SourceFile, node: ts.Node): number =>
  source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

const isFunctionValue = (n: ts.Node | undefined): n is ts.ArrowFunction | ts.FunctionExpression =>
  n !== undefined && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));

// Finds the declaration the index recorded, by start line and name.
export function findSymbolNode(source: ts.SourceFile, symbol: IndexedSymbol): SymbolNode | null {
  let found: SymbolNode | null = null;
  const at = (node: ts.Node): boolean => lineOf(source, node) === symbol.startLine;
  const named = (name: ts.Node | undefined): boolean => (name?.getText(source) ?? "default") === symbol.name;

  function visit(node: ts.Node): void {
    if (found) return;
    if (symbol.kind === "route-handler") {
      if (isFunctionValue(node) && ts.isCallExpression(node.parent) && at(node)) found = { node, name: undefined };
    } else if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) {
      if (at(node) && named(node.name)) found = { node, name: node.name };
    } else if (ts.isMethodDeclaration(node)) {
      if (at(node) && named(node.name)) found = { node, name: node.name };
    } else if (ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node)) {
      const statement = ts.isVariableDeclaration(node) ? node.parent.parent : node;
      if (isFunctionValue(node.initializer) && named(node.name) && (at(node) || at(statement))) {
        found = { node: node.initializer, name: node.name };
      }
    }
    if (!found) ts.forEachChild(node, visit);
  }

  visit(source);
  return found;
}

// The identifier that names what is called: `f` in f(), `b` in a.b().
export function calleeName(call: ts.CallExpression | ts.NewExpression): ts.Node | null {
  const target = call.expression;
  if (ts.isIdentifier(target)) return target;
  if (ts.isPropertyAccessExpression(target)) return target.name;
  return null;
}
