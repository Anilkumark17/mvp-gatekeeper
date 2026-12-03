import { describe, expect, it, vi } from "vitest";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack, PackItem } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";
import { parseNfr, renderNfr, selectRules, type NfrRule } from "../nfr/index.js";
import type { StaticFacts, StaticFinding } from "../static/types.js";
import { analyseSubtask } from "./index.js";
import { mentionsForbidden, normalizeAnalysis } from "./normalize.js";
import { ANALYSER_INPUT_CAP, buildAnalyserPrompt, type RawAnalysis } from "./prompt.js";

// Keeps the real model layer out of these tests.
vi.mock("../../llm/groq.js", () => ({ callModel: vi.fn() }));

const counter: TokenCounter = { count: (t) => Math.ceil(t.length / 4), kind: "estimate" };
const subtask = { id: "S1", title: "Validate cancellationReason", intent: "check booking cancel", acceptance: "a" };
const plan: ParsedPlan = {
  goal: "g",
  limits: [{ id: "L1", text: "keep", quote: "keep", source: "prompt", kind: "scope" }],
  subtasks: [subtask],
  openQuestions: [],
  droppedLimits: 0,
  rejectedLimits: 0,
  truncatedSubtasks: 0,
  droppedSubtasks: 0,
};

const item: PackItem = {
  role: "start",
  symbolId: "src/a.ts#cancel",
  file: "src/a.ts",
  startLine: 1,
  endLine: 90,
  form: "trimmed",
  tokens: 0,
  changed: false,
};
const text = [
  "## Subtask S1",
  "",
  "### start · src/a.ts#cancel · src/a.ts:1-90",
  "```ts",
  "    1| export async function cancel(id: string) {",
  "    2|   const res   =  await remove(id);",
  "    3|   return true;",
  "     | … 80 lines omitted …",
  "   84| }",
  "```",
].join("\n");
const pack: ContextPack = {
  subtaskId: "S1",
  text,
  tokens: 0,
  budget: 4000,
  tokenizer: "estimate",
  items: [item],
  omitted: [],
  degraded: false,
  degradedReasons: [],
};

const at = (line: number, quote: string, file = "src/a.ts") => ({ file, line, quote });
const risk = (over: Partial<RawAnalysis["risks"][number]> = {}): RawAnalysis["risks"][number] => ({
  lens: "behaviour",
  title: "t",
  severity: "medium",
  evidence: [at(1, "function cancel(id: string)")],
  explanation: "e",
  breaks: [],
  mitigation: "m",
  ...over,
});
const normalize = (risks: RawAnalysis["risks"], missingContext: string[] = []) =>
  normalizeAnalysis({ risks, missingContext }, { subtask, plan, pack, nfrIds: ["NFR-REL-1"] });

describe("normalizeAnalysis", () => {
  it("checks evidence against the rendered lines", () => {
    const rejected = [at(40, "const res = await"), at(2, "const other = 1"), at(3, "return"), at(1, "function cancel", "b.ts")];
    const out = normalize(rejected.map((e) => risk({ evidence: [e] })));
    expect(out.risks).toEqual([]);
    expect(out.dropped).toMatchObject({ invalidEvidence: 4, ungrounded: 4 });
    expect(normalize([risk({ evidence: [at(2, "const res = await remove(id);")] })]).risks).toHaveLength(1);
  });

  it("removes unknown ids, bad enums and duplicates", () => {
    const out = normalize([
      risk({
        breaks: [
          { kind: "limit", id: "L1" },
          { kind: "limit", id: "L9" },
          { kind: "nfr", id: "NFR-REL-1" },
          { kind: "nfr", id: "NFR-X-1" },
        ],
      }),
      risk({ title: "again" }),
      risk({ lens: "style" }),
    ]);
    expect(out.risks.map((r) => r.title)).toEqual(["t"]);
    expect(out.risks[0]!.breaks.map((b) => b.id)).toEqual(["L1", "NFR-REL-1"]);
    expect(out.dropped).toMatchObject({ invalidRefs: 2, invalidRisks: 1 });
  });

  it("sorts, assigns ids and counts the cap", () => {
    const lenses = ["behaviour", "contracts", "data", "security", "maintainability"];
    const lines = [at(1, "function cancel"), at(2, "await remove(id)"), at(3, "return true;")];
    const many = lenses.flatMap((lens) => lines.map((e) => risk({ lens, severity: "low", evidence: [e] })));
    const out = normalize(
      [...many.filter((r) => !(r.lens === "security" && r.evidence[0]!.line === 3)), risk({ lens: "security", severity: "high", evidence: [lines[2]!] })],
      [" a ", "a", "b", "c", "d"],
    );
    expect(out.risks).toHaveLength(6);
    expect(out.risks.slice(0, 2).map((r) => [r.id, r.severity, r.lens, r.evidence[0]!.line])).toEqual([
      ["S1-R1", "high", "security", 3],
      ["S1-R2", "low", "behaviour", 1],
    ]);
    expect(out.dropped.overCap).toBe(9);
    expect(out.missingContext).toEqual(["a", "b", "c"]);
  });
});

const rule = (id: string, over: Partial<NfrRule> = {}): NfrRule => ({
  id,
  title: "T",
  kind: "reliability",
  severity: "medium",
  applies: ["booking"],
  body: "B",
  ...over,
});

describe("NFR rules", () => {
  const section = (id: string, kind = "data", severity = "low", body = "Body.") =>
    `## ${id}: Title\nkind: ${kind}\nseverity: ${severity}\napplies: booking, apps/**\n${body}\n`;

  it("parses valid rules, clips bodies and warns about invalid ones", () => {
    const { rules, warnings } = parseNfr(
      section("NFR-A-1", "data", "low", "x".repeat(500)) +
        section("BAD-1") +
        section("NFR-A-2", "speed") +
        section("NFR-A-3", "data", "urgent"),
      "f.md",
    );
    expect(rules.map((r) => [r.id, r.applies, r.body.length])).toEqual([["NFR-A-1", ["booking", "apps/**"], 400]]);
    expect(warnings).toEqual(["f.md: BAD-1: bad id", "f.md: NFR-A-2: bad kind", "f.md: NFR-A-3: bad severity"]);
  });

  it("selects by keyword and glob, in order, within the cap", () => {
    const rules = [
      rule("NFR-B-2"),
      rule("NFR-B-1"),
      rule("NFR-C-1", { severity: "high", applies: ["src/**"] }),
      rule("NFR-D-1", { applies: ["payments", "web/**"] }),
    ];
    expect(selectRules(rules, subtask, pack, counter).map((r) => r.id)).toEqual(["NFR-C-1", "NFR-B-1", "NFR-B-2"]);
    const cap = counter.count(renderNfr([rules[2]!, rules[1]!]));
    expect(selectRules(rules, subtask, pack, counter, cap).map((r) => r.id)).toEqual(["NFR-C-1", "NFR-B-1"]);
    expect(renderNfr([])).toBe("### NFRs\nnone apply");
  });
});

const facts = (findings: StaticFinding[] = [], factsText = "### static facts\nFiles:\n- a.ts · 90L"): StaticFacts => ({
  subtaskId: "S1",
  findings,
  files: [],
  tools: [],
  text: factsText,
  tokens: 0,
});

describe("buildAnalyserPrompt", () => {
  it("drops NFR rules, then facts file lines, and never cuts the pack", () => {
    const big = [rule("NFR-A-1", { body: "y".repeat(12_000) }), rule("NFR-A-2", { body: "z".repeat(12_000) })];
    const one = buildAnalyserPrompt(pack, facts().text, big, counter);
    expect(one.nfrIds).toEqual(["NFR-A-1"]);
    expect(one.budgetDrops).toEqual(["NFR NFR-A-2"]);
    expect(one.tokens).toBeLessThanOrEqual(ANALYSER_INPUT_CAP);

    const huge = { ...pack, text: `${text}\n${"p".repeat(24_000)}` };
    const all = buildAnalyserPrompt(huge, facts().text, big, counter);
    expect(all.budgetDrops).toEqual(["NFR NFR-A-2", "NFR NFR-A-1", "1 facts file lines"]);
    expect(all.user.startsWith(huge.text)).toBe(true);
  });
});

describe("analyseSubtask", () => {
  const input = { subtask, plan, pack, nfr: [], counter };
  const finding = (rule: string, line: number): StaticFinding => ({
    rule,
    severity: "warning",
    file: "src/a.ts",
    line,
    message: "msg",
    symbolId: "src/a.ts#cancel",
    source: "eslint-builtin",
  });

  it("builds degraded risks from the static findings when the model fails", async () => {
    const callModel = vi.fn(async () => {
      throw new Error("x".repeat(300));
    });
    const found = [finding("complexity", 1), finding("@typescript-eslint/no-unused-vars", 2), finding("eqeqeq", 50)];
    const out = await analyseSubtask({ ...input, facts: facts(found) }, { callModel });
    expect(out.degraded).toBe(true);
    expect(out.degradedReason).toHaveLength(150);
    expect(out.risks.map((r) => [r.lens, r.severity, r.evidence[0]!.line])).toEqual([
      ["maintainability", "medium", 1],
      ["behaviour", "low", 2],
    ]);
    expect(out.risks[1]!.evidence[0]!.quote).toBe("const res = await remove(id);");
  });

  it("makes no model call without a start item", async () => {
    const callModel = vi.fn();
    const out = await analyseSubtask({ ...input, pack: { ...pack, items: [] }, facts: facts() }, { callModel });
    expect(callModel).not.toHaveBeenCalled();
    expect(out).toMatchObject({
      risks: [],
      degraded: false,
      missingContext: ["no starting function found for this subtask"],
    });
  });
});

describe("lens synonyms", () => {
  it("maps behavior and performance, and drops only unknown names", () => {
    const out = normalize([
      risk({ lens: "Behavior" }),
      risk({ lens: "performance", evidence: [at(2, "await remove(id)")] }),
      risk({ lens: "style" }),
    ]);
    expect(out.risks.map((r) => r.lens)).toEqual(["behaviour", "maintainability"]);
    expect(out.dropped.invalidRisks).toBe(1);
  });
});

describe("scope limit guard", () => {
  const guard = (quote: string, mitigation: string) =>
    normalizeAnalysis(
      { risks: [risk({ mitigation })], missingContext: [] },
      {
        subtask,
        plan: { ...plan, limits: [{ id: "L1", text: quote, quote, source: "prompt", kind: "scope" }] },
        pack,
        nfrIds: [],
      },
    );

  it("flags a mitigation that names a forbidden file", () => {
    const out = guard("Do not modify handleCancelBooking.ts.", "add the check in handleCancelBooking.ts");
    expect(out.risks[0]!.breaks).toEqual([{ kind: "limit", id: "L1" }]);
    expect(out.risks[0]!.mitigation).toBe("[conflicts with L1] add the check in handleCancelBooking.ts");
    expect(out.limitConflictsAdded).toBe(1);
  });

  it("leaves a mitigation naming another file unchanged", () => {
    const out = guard("Do not modify handleCancelBooking.ts", "add the check in input.service.ts");
    expect(out.risks[0]).toMatchObject({ breaks: [], mitigation: "add the check in input.service.ts" });
    expect(out.limitConflictsAdded).toBe(0);
  });

  it("matches a forbidden noun phrase by tokens", () => {
    expect(guard("Do not touch the auth service", "Extend AuthService.login").limitConflictsAdded).toBe(1);
    expect(guard("Do not touch the auth service", "Extend the booking service").limitConflictsAdded).toBe(0);
  });
});

describe("scope guard negation", () => {
  const target = { names: ["handlecancelbooking.ts"], words: [] };

  it("ignores a mention that rules the file out", () => {
    for (const text of [
      "Add the check in input.service.ts, not handleCancelBooking.ts",
      "Validate without modifying packages/x/handleCancelBooking.ts",
      "Use the service instead of handleCancelBooking.ts",
    ]) {
      expect(mentionsForbidden(target, text), text).toBe(false);
    }
    expect(mentionsForbidden({ names: [], words: ["auth", "service"] }, "Never touch the auth service")).toBe(false);
  });

  it("flags a plain mention, and a negation too far away", () => {
    expect(mentionsForbidden(target, "Add the check in handleCancelBooking.ts")).toBe(true);
    const far = "Do not skip tests when you add the new check to handleCancelBooking.ts";
    expect(mentionsForbidden(target, far)).toBe(true);
    expect(mentionsForbidden({ names: [], words: ["auth", "service"] }, "Extend AuthService")).toBe(true);
  });
});
