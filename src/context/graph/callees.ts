import ts from "typescript";
import type { IndexedSymbol, SymbolIndex } from "../index/types.js";
import { externalModule, importsOf, rootIdentifier } from "./externals.js";
import { calleeName, findSymbolNode } from "./nodes.js";
import type { Project } from "./project.js";
import { dedupe, edgeKey, enclosingSymbol, MAX_CALLEES, MAX_EXTERNAL, siteText, uniqueByName } from "./shared.js";
import type { CallEdge, ExternalCall, Resolution } from "./types.js";
import type { Workspaces } from "./workspace.js";

function packageOf(file: string): string {
  const parts = file.split("/node_modules/").pop()!.split("/");
  return parts[0]!.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]!;
}

// A top-level constant such as `export const callModel = createModelCaller()` is real code the index does not list.
function isModuleConstant(source: ts.SourceFile, position: number): boolean {
  return source.statements.some(
    (s) =>
      ts.isVariableStatement(s) &&
      s.declarationList.declarations.some(
        (d) => position >= d.name.getStart(source) && position < d.name.getEnd(),
      ),
  );
}

export function findCallees(
  project: Project,
  index: SymbolIndex,
  start: IndexedSymbol,
  checkTime: () => void,
  workspaces: Workspaces,
): { callees: CallEdge[]; external: ExternalCall[] } {
  const file = project.abs(start.file);
  const source = project.service.getProgram()?.getSourceFile(file);
  const found = source && findSymbolNode(source, start);
  if (!source || !found) throw new Error(`start symbol not found in source: ${start.id}`);

  const calls: (ts.CallExpression | ts.NewExpression)[] = [];
  const visit = (node: ts.Node): void => {
    // Nested function declarations are symbols of their own.
    if (node !== found.node && ts.isFunctionDeclaration(node)) return;
    if (ts.isDecorator(node)) return; // decorators are not part of the body
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  // Only the body: this leaves out the method's own and parameter decorators.
  const body = ts.isFunctionLike(found.node) ? (found.node as ts.FunctionLikeDeclaration).body : found.node;
  if (body) visit(body);

  const imports = importsOf(source);
  const callees: CallEdge[] = [];
  const external: ExternalCall[] = [];
  for (const call of calls) {
    checkTime();
    const nameNode = calleeName(call);
    if (!nameNode) continue;
    const name = siteText(call.expression.getText(source));
    const site = {
      file: start.file,
      line: source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1,
      text: siteText(call.getText(source)),
    };
    const edge = (symbol: IndexedSymbol | null, resolution: Resolution): void => {
      callees.push({ symbol, name, site, resolution });
    };

    const definition = project.service.getDefinitionAtPosition(file, nameNode.getStart(source))?.[0];
    const outside = (): string | null =>
      externalModule(rootIdentifier(call.expression), imports, workspaces, project.paths);
    // An import binding as the "definition" means the module did not resolve.
    if (!definition || definition.kind === ts.ScriptElementKind.alias) {
      const module = outside();
      if (module !== null) {
        external.push({ name, module, site });
        continue;
      }
      const match = uniqueByName(index, nameNode.getText(source));
      edge(match, match ? "name" : "unresolved");
      continue;
    }
    const target = project.relative(definition.fileName);
    if (target === null || target.includes("node_modules/")) {
      external.push({ name, module: outside() ?? packageOf(definition.fileName), site });
      continue;
    }
    const targetSource = project.service.getProgram()?.getSourceFile(definition.fileName);
    const line = targetSource ? targetSource.getLineAndCharacterOfPosition(definition.textSpan.start).line + 1 : 0;
    const symbol = enclosingSymbol(index, target, line);
    // A parameter or local variable lies inside a symbol without being that symbol.
    const isSymbol = symbol && (symbol.name === definition.name || symbol.name === "default");
    const constant = !isSymbol && targetSource && isModuleConstant(targetSource, definition.textSpan.start);
    edge(isSymbol ? symbol : null, isSymbol || constant ? "type" : "unresolved");
  }

  return {
    callees: dedupe(callees, edgeKey).slice(0, MAX_CALLEES),
    external: dedupe(external, (e) => `${e.name}|${e.site.line}`).slice(0, MAX_EXTERNAL),
  };
}
