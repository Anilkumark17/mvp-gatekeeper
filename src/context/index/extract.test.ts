import { describe, expect, it } from "vitest";
import { extractFile, isIndexable } from "./extract.js";

const pick = (file: string, source: string) =>
  extractFile(file, source).symbols.map((s) => [s.kind, s.name, s.startLine, s.endLine]);

describe("extractFile", () => {
  it("extracts functions, arrows, classes and methods", () => {
    const source = [
      "export function one(a) {}",
      "export default function () {}",
      "const two = async (req, res) => {};",
      "export class Svc {",
      "  find(id) {}",
      "  save = (item) => item;",
      "}",
    ].join("\n");
    expect(pick("a.ts", source)).toEqual([
      ["function", "one", 1, 1],
      ["function", "default", 2, 2],
      ["arrow", "two", 3, 3],
      ["class", "Svc", 4, 7],
      ["method", "find", 5, 5],
      ["method", "save", 6, 6],
    ]);
  });

  it("fills signature, params, doc and exported", () => {
    const { symbols } = extractFile("a.ts", "/** Says hi. */\nexport const hi = (name: string) => name;");
    expect(symbols[0]).toMatchObject({
      id: "a.ts#hi",
      exported: true,
      params: ["name"],
      doc: "Says hi.",
      signature: "export const hi = (name: string)",
    });
  });

  it("records route handlers by name", () => {
    const { routes } = extractFile("r.ts", 'router.post("/login", validate, authController.login);');
    expect(routes).toEqual([
      { method: "POST", path: "/login", file: "r.ts", line: 1, handlers: ["validate", "authController.login"] },
    ]);
  });

  it("creates a symbol for an inline handler", () => {
    const { symbols, routes } = extractFile("r.ts", 'app.get("/ping", (req, res) => {});');
    expect(symbols[0]).toMatchObject({ kind: "route-handler", id: "r.ts#route:GET /ping" });
    expect(routes[0]?.handlers).toEqual(["r.ts#route:GET /ping"]);
  });

  it("does not throw on a syntax error", () => {
    expect(() => extractFile("bad.ts", "function ok() {}\nconst = (;")).not.toThrow();
  });

  it("parses a .js file", () => {
    expect(pick("a.js", "function f() {}")).toEqual([["function", "f", 1, 1]]);
  });

  it("skips declaration files and build folders", () => {
    expect(["a.d.ts", "node_modules/x/i.js", "dist/a.js", "src/a.md"].filter(isIndexable)).toEqual([]);
    expect(isIndexable("src/build.ts")).toBe(true);
  });
});
