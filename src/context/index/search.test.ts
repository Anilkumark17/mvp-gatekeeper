import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detectChanges } from "../merkle/index.js";
import { updateIndex } from "./build.js";
import { isTestPath, KIND_ADJUST, searchIndex, VARIANT_WEIGHT } from "./search.js";
import { termsFromText } from "./tokens.js";
import type { SymbolIndex } from "./types.js";

let repo: string;
let index: SymbolIndex;

async function write(file: string, content: string) {
  await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await writeFile(path.join(repo, file), content);
}

const search = (query: string, changedFiles?: string[]) =>
  searchIndex(index, termsFromText(query), { changedFiles });

// These tests share one repository and run in order.
describe("index and search", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    repo = await mkdtemp(path.join(os.tmpdir(), "gk index "));
    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: repo });
    await write(
      "src/routes/auth.ts",
      'import { loginHandler } from "../controllers/auth.controller.js";\nrouter.post("/login", loginHandler);\n',
    );
    await write("src/controllers/auth.controller.ts", "export async function loginHandler(req, res) {}\n");
    await write("src/services/user.service.ts", "export class UserService {\n  findByEmail(email) {}\n}\n");
    await write("src/utils/format-date.ts", "export const formatDate = (d) => {};\n");
    await write("types/global.d.ts", "declare function hidden(): void;\n");
    await write("node_modules/x/index.js", "function vendored() {}\n");
  });

  afterAll(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it("does a full build first and skips non-indexable files", async () => {
    const built = await updateIndex(repo);
    index = built.index;
    expect(built.stats).toMatchObject({ mode: "full", extracted: 4 });
    expect(Object.keys(index.files).sort()).toEqual([
      "src/controllers/auth.controller.ts",
      "src/routes/auth.ts",
      "src/services/user.service.ts",
      "src/utils/format-date.ts",
    ]);
  });

  it("extracts nothing when nothing changed", async () => {
    expect((await updateIndex(repo)).stats).toMatchObject({ mode: "incremental", extracted: 0, removed: 0 });
  });

  it("ranks the route handler first with a route reason", () => {
    const [top] = search("rate limit login").candidates;
    expect(top?.symbol.name).toBe("loginHandler");
    expect(top?.reasons).toContain("route:/login +6");
  });

  it("ranks the matching method first", () => {
    expect(search("find user by email").candidates[0]?.symbol.id).toBe(
      "src/services/user.service.ts#UserService.findByEmail",
    );
  });

  it("reports low confidence when nothing matches", () => {
    expect(search("refund payment").lowConfidence).toBe(true);
  });

  it("is deterministic", () => {
    expect(search("user login date")).toEqual(search("user login date"));
  });

  it("re-extracts only an edited file", async () => {
    await write("src/utils/format-date.ts", "export const formatDay = (d) => {};\n");
    const built = await updateIndex(repo);
    expect(built.stats).toMatchObject({ mode: "incremental", extracted: 1, removed: 0 });
    expect(built.index.files["src/utils/format-date.ts"]?.symbols[0]?.name).toBe("formatDay");
  });

  it("removes a deleted file and its symbols", async () => {
    await rm(path.join(repo, "src/utils/format-date.ts"));
    const built = await updateIndex(repo);
    index = built.index;
    expect(built.stats).toMatchObject({ mode: "incremental", extracted: 0, removed: 1 });
    expect(search("format day").candidates).toEqual([]);
  });

  it("rebuilds in full when the index is stale", async () => {
    await write("src/utils/other.ts", "export function other() {}\n");
    await detectChanges(repo); // moves the snapshot past the index
    await write("src/utils/another.ts", "export function another() {}\n");
    const built = await updateIndex(repo);
    expect(built.stats.mode).toBe("full");
    expect(built.index.files).toHaveProperty(["src/utils/other.ts"]);
  });
});

describe("changed bonus", () => {
  const entry = (file: string) => ({
    hash: "h",
    routes: [],
    symbols: [
      {
        id: `${file}#sendMail`,
        kind: "function" as const,
        name: "sendMail",
        file,
        startLine: 1,
        endLine: 1,
        exported: true,
        params: [],
        signature: "",
        doc: "",
      },
    ],
  });

  it("changes the order of otherwise equal candidates", () => {
    const two: SymbolIndex = { version: 1, rootHash: "r", files: { "a.ts": entry("a.ts"), "b.ts": entry("b.ts") } };
    const files = (changedFiles?: string[]) =>
      searchIndex(two, ["mail"], { changedFiles }).candidates.map((c) => c.symbol.file);
    expect(files()).toEqual(["a.ts", "b.ts"]);
    expect(files(["b.ts"])).toEqual(["b.ts", "a.ts"]);
  });
});

describe("synonym groups", { timeout: 30_000 }, () => {
  let dir: string;
  let synonyms: SymbolIndex;
  const login = [{ base: "login", variants: ["signin", "sign", "authenticate"] }];

  // A separate repository: no symbol here matches "login" exactly except by file path.
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gk synonym "));
    execFileSync("git", ["init"], { cwd: dir });
    execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: dir });
    await mkdir(path.join(dir, "src/routes"), { recursive: true });
    await writeFile(
      path.join(dir, "src/routes/session.ts"),
      'export async function signIn(req, res) {}\nrouter.post("/sign-in", signIn);\n',
    );
    await writeFile(path.join(dir, "src/login-page.ts"), "export function renderPage() {}\n");
    synonyms = (await updateIndex(dir)).index;
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("does not rank signIn first for the plain term", () => {
    expect(searchIndex(synonyms, ["login"]).candidates[0]?.symbol.name).toBe("renderPage");
  });

  it("ranks signIn first with synonym groups and marks the variant", () => {
    const [top] = searchIndex(synonyms, login).candidates;
    expect(top?.symbol.name).toBe("signIn");
    expect(top?.reasons).toContain("route:/sign-in (variant of login) +4.2");
    expect(top?.matched).toEqual(["login"]);
  });
});

describe("variant weighting", () => {
  const symbol = (name: string) => ({
    id: `a.ts#${name}`,
    kind: "function" as const,
    name,
    file: "a.ts",
    startLine: 1,
    endLine: 1,
    exported: false,
    params: [],
    signature: "",
    doc: "",
  });
  const of = (...names: string[]): SymbolIndex => ({
    version: 1,
    rootHash: "r",
    files: { "a.ts": { hash: "h", routes: [], symbols: names.map(symbol) } },
  });
  const groups = [{ base: "login", variants: ["signin"] }];

  it("ranks an exact base match above a variant match (scores include kind:function +1)", () => {
    const { candidates } = searchIndex(of("signin", "login"), groups);
    expect(candidates.map((c) => [c.symbol.name, c.score])).toEqual([
      ["login", 5 + KIND_ADJUST.function],
      ["signin", VARIANT_WEIGHT * 5 + KIND_ADJUST.function],
    ]);
  });

  it("takes the maximum, not the sum (score and reasons include kind:function +1)", () => {
    const [top] = searchIndex(of("loginSignin"), groups).candidates;
    expect(top?.score).toBe(5 + KIND_ADJUST.function);
    expect(top?.reasons).toEqual(["name:login +5", "kind:function +1"]);
  });
});

describe("phrases and adjustments", () => {
  const entry = (file: string, name: string, kind: "function" | "class" | "method" = "function") => ({
    hash: "h",
    routes: [],
    symbols: [
      { id: `${file}#${name}`, kind, name, file, startLine: 1, endLine: 1, exported: false, params: [], signature: "", doc: "" },
    ],
  });
  const index = (...entries: [string, string, ("function" | "class" | "method")?][]): SymbolIndex => ({
    version: 1,
    rootHash: "r",
    files: Object.fromEntries(entries.map(([file, name, kind]) => [file, entry(file, name, kind)])),
  });
  const ranked = (i: SymbolIndex, term: string) => searchIndex(i, [term]).candidates;

  it("matches a phrase only when all its tokens are present", () => {
    const i = index(["a.ts", "signIn"], ["b.ts", "signatureHelper"]);
    const out = searchIndex(i, [{ base: "login", variants: ["sign in"] }]).candidates;
    expect(out.map((c) => c.symbol.name)).toEqual(["signIn"]);
  });

  it("ranks production above test code (two terms, so test code stays above MIN_CANDIDATE_SCORE)", () => {
    const i = index(["a.test.ts", "sendMail"], ["z.ts", "sendMail"]);
    const out = searchIndex(i, ["send", "mail"]).candidates;
    expect(out.map((c) => c.symbol.file)).toEqual(["z.ts", "a.test.ts"]);
    expect(out[1]?.reasons).toContain("test-file -6");
  });

  it("excludes candidates below MIN_CANDIDATE_SCORE and reports low confidence", () => {
    const out = searchIndex(index(["a.test.ts", "mail"], ["e2e/m.ts", "mail"]), ["mail"]);
    expect(out).toMatchObject({ candidates: [], topScore: 0, lowConfidence: true });
  });

  it("ranks a method above a class with the same name match", () => {
    const out = ranked(index(["a.ts", "mail", "class"], ["b.ts", "mail", "method"]), "mail");
    expect(out.map((c) => c.symbol.kind)).toEqual(["method", "class"]);
    expect(out[1]?.reasons).toContain("kind:class -1");
  });

  it("treats a testing directory as test code", () => {
    expect(isTestPath("packages/testing/src/bookingScenario.ts")).toBe(true);
    expect(isTestPath("src/contesting/a.ts")).toBe(false);
  });

  it("penalises declaration-only files", () => {
    expect(ranked(index(["a.output.ts", "mail"]), "mail")[0]?.reasons).toContain("role:output -2");
  });
});
