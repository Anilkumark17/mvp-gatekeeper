import { describe, expect, it } from "vitest";
import type { Candidate } from "../index/search.js";
import { normalizeRerank } from "./normalize.js";
import type { RawRerank } from "./prompt.js";

const candidates = ["a", "b", "c"].map((name) => ({ symbol: { id: name } }) as Candidate);
const context = { title: "Limit login", lowConfidence: false };

const run = (over: Partial<RawRerank>) =>
  normalizeRerank({ ranked: [], start: 0, confidence: "high", question: "", ...over }, candidates, context);
const pick = (...indexes: number[]) => indexes.map((index) => ({ index, reason: " why " }));
const ids = (out: ReturnType<typeof run>) => out.ranked.map((c) => c.symbol.id);

describe("normalizeRerank", () => {
  it("drops out-of-range, non-integer and duplicate indexes", () => {
    const out = run({ ranked: pick(2, 9, -1, 1.5, 2, 0), start: 2 });
    expect(ids(out)).toEqual(["c", "a"]);
    expect(out.ranked[0]?.modelReason).toBe("why");
  });

  it("prepends a valid start that is not ranked", () => {
    const out = run({ ranked: pick(0), start: 2 });
    expect(ids(out)).toEqual(["c", "a"]);
    expect(out.start?.symbol.id).toBe("c");
  });

  it("uses ranked[0] when start is invalid", () => {
    expect(run({ ranked: pick(1, 0), start: 7 }).start?.symbol.id).toBe("b");
  });

  it("falls back to code order when nothing is ranked", () => {
    const out = run({ ranked: pick(9) });
    expect(out.source).toBe("code-fallback");
    expect(ids(out)).toEqual(["a", "b", "c"]);
  });

  it("clears the question unless confidence is low", () => {
    expect(run({ ranked: pick(0), confidence: "medium", question: "Which?" }).question).toBe("");
  });

  it("defaults an empty question when confidence is low", () => {
    expect(run({ ranked: pick(0), confidence: "low" }).question).toBe(
      "No code clearly handles 'Limit login'. Which file or function should GateKeeper start from?",
    );
  });
});
