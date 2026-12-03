import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { updateIndex } from "../index/build.js";
import type { SymbolIndex } from "../index/types.js";
import { buildCallGraph } from "./index.js";

let repo: string;
let index: SymbolIndex;

const files: Record<string, string> = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: { module: "ESNext", moduleResolution: "Bundler", target: "ES2022", paths: { "@app/*": ["./src/*"] } },
  }),
  "src/services/booking.service.ts": `export class BookingService {
  cancel(id: string) { Math.max(1, 2); return this.audit(id); }
  private audit(id: string) { return id; }
}
`,
  "src/services/order.service.ts": `export class OrderService {
  cancel(id: string) { return id; }
}
`,
  "src/controllers/booking.controller.ts": `import { BookingService } from "@app/services/booking.service";
export class BookingController {
  constructor(private svc: BookingService) {}
  cancelBooking(id: string) { return this.svc.cancel(id); }
}
`,
  "src/controllers/order.controller.ts": `import { OrderService } from "@app/services/order.service";
export function cancelOrder() { return new OrderService().cancel("x"); }
`,
  "src/other/decorated.ts": `function Log(): any { return () => {}; }
export class Other {
  @Log()
  cancel() { return 1; }
}
`,
  "packages/core/package.json": JSON.stringify({ name: "@acme/core" }),
  "packages/core/src/cancel.ts": `export function handleCancel() {}
`,
  "apps/api/src/booking.service.ts": `import { handleCancel } from "@acme/core/src/cancel";
import { BadRequestException } from "@nestjs/common";
export class ApiBookingService {
  run(id: string) {
    handleCancel();
    if (!id) throw new Error("x");
    throw new BadRequestException("x");
  }
}
`,
  "apps/api/test/booking.service.test.ts": `import { ApiBookingService } from "../src/booking.service";
export function check() { new ApiBookingService().run("x"); }
`,
  "apps/api/src/booking.controller.ts": `import { Controller, Post } from "@nestjs/common";
@Controller("v1/bookings")
export class ApiController {
  @Post(":id/cancel")
  cancelNow() { return 1; }
}
`,
  "apps/web/caller.js": `export function poke(x) { x.cancelNow(); }
`,
  "src/util/model.ts": `export function sendModel() {}
`,
  "src/util/model.test.ts": `export function sendModel() {}
`,
  "src/util/use.js": `export function use() { sendModel(); }
`,
  "src/util/legacy.js": `function legacyCancel() { return helper(); }
function helper() {}
`,
};

const graphOf = (id: string, timeoutMs = 20_000) => {
  const symbol = Object.values(index.files).flatMap((f) => f.symbols).find((s) => s.id === id);
  if (!symbol) throw new Error(`no symbol ${id}`);
  return buildCallGraph(repo, index, symbol, { timeoutMs });
};
const SERVICE = "src/services/booking.service.ts#BookingService.cancel";
const CONTROLLER = "src/controllers/booking.controller.ts#BookingController.cancelBooking";

describe("buildCallGraph", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    repo = await mkdtemp(path.join(os.tmpdir(), "gk graph "));
    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: repo });
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
      await writeFile(path.join(repo, file), content);
    }
    execFileSync("git", ["add", "-A"], { cwd: repo }); // the workspace map reads tracked files
    index = (await updateIndex(repo)).index;
  });

  afterAll(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it("resolves a callee through the path alias and the injected type", async () => {
    const graph = await graphOf(CONTROLLER);
    expect(graph.degraded).toBe(false);
    expect(graph.callees.map((e) => [e.symbol?.id, e.resolution])).toEqual([[SERVICE, "type"]]);
  });

  it("finds callers by type, not by name", async () => {
    const graph = await graphOf(SERVICE);
    expect(graph.callers.map((e) => [e.symbol?.id, e.resolution])).toEqual([[CONTROLLER, "type"]]);
  });

  it("includes private methods and keeps externals apart", async () => {
    const graph = await graphOf(SERVICE);
    expect(graph.callees.map((e) => e.symbol?.name)).toEqual(["audit"]);
    expect(graph.external.map((e) => e.name)).toEqual(["Math.max"]);
  });

  it("works on a JavaScript file", async () => {
    const graph = await graphOf("src/util/legacy.js#legacyCancel");
    expect(graph.callees.map((e) => e.symbol?.name)).toEqual(["helper"]);
  });

  it("falls back to text on timeout and still finds callers by name", async () => {
    const graph = await graphOf(SERVICE, 1);
    expect(graph).toMatchObject({ degraded: true, stats: { mode: "text-fallback" } });
    expect(graph.degradedReason).toContain("timed out");
    expect(graph.callers.map((e) => e.symbol?.id)).toContain(CONTROLLER);
    expect(graph.callers.every((e) => e.resolution === "name")).toBe(true);
  });

  it("ignores decorators and same-named declarations", async () => {
    expect((await graphOf("src/other/decorated.ts#Other.cancel")).callees).toEqual([]);
    const fallback = await graphOf(SERVICE, 1);
    expect(fallback.callers.map((e) => e.site.file)).not.toContain("src/other/decorated.ts");
  });

  const RUN = "apps/api/src/booking.service.ts#ApiBookingService.run";

  it("resolves a workspace import without node_modules", async () => {
    const graph = await graphOf(RUN);
    expect(graph.callees.map((e) => [e.symbol?.id, e.resolution])).toEqual([
      ["packages/core/src/cancel.ts#handleCancel", "type"],
    ]);
    expect(graph.stats.workspaceResolutions).toBeGreaterThanOrEqual(1);
    expect(graph.external.map((e) => [e.name, e.module])).toEqual([
      ["Error", "global"],
      ["BadRequestException", "@nestjs/common"],
    ]);
  });

  it("excludes test callers and counts them", async () => {
    expect(await graphOf(RUN)).toMatchObject({ callers: [], testCallers: 1, callersSource: "language-service" });
    expect(await graphOf(RUN, 1)).toMatchObject({ callers: [], testCallers: 1, callersSource: "text-fallback" });
  });

  it("reports a framework entry point and does not fall back to text", async () => {
    const graph = await graphOf("apps/api/src/booking.controller.ts#ApiController.cancelNow");
    expect(graph).toMatchObject({ callers: [], callersSource: "language-service", degraded: false });
    expect(graph.entry).toMatchObject({
      kind: "decorator",
      text: '@Controller("v1/bookings") @Post(":id/cancel")',
      line: 4,
    });
  });

  it("ignores test symbols in name resolution", async () => {
    const graph = await graphOf("src/util/use.js#use");
    expect(graph.callees.map((e) => [e.symbol?.id, e.resolution])).toEqual([["src/util/model.ts#sendModel", "name"]]);
  });

  it("gives identical output when run twice", async () => {
    const strip = async () => ({ ...(await graphOf(SERVICE)), stats: null });
    expect(await strip()).toEqual(await strip());
  });
});
