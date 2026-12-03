import { describe, expect, it } from "vitest";
import { normalizeExpansion } from "./normalize.js";
import { RawExpansionSchema } from "./prompt.js";

const subtask = (id: string, title: string) => ({ id, title, intent: "", acceptance: "" });
const run = (groups: { base: string; variants: string[] }[], title = "login", id = "S1") =>
  normalizeExpansion({ subtasks: [{ id, groups }] }, [subtask("S1", title)]).bySubtask;

describe("normalizeExpansion", () => {
  it("drops unknown subtask ids", () => {
    expect(run([{ base: "login", variants: ["auth"] }], "login", "S9")).toEqual({
      S1: [{ base: "login", variants: [] }],
    });
  });

  it("keeps multi-token variants as one phrase", () => {
    const [group] = run([{ base: "login", variants: ["sign-in", "sign_in", "signIn", "sign in"] }]).S1!;
    expect(group?.variants).toEqual(["sign in"]);
  });

  it("drops short, stopword and over-long single variants", () => {
    const [group] = run([{ base: "login", variants: ["res", "pk", "from", "auth", "x".repeat(25)] }]).S1!;
    expect(group?.variants).toEqual(["auth"]);
  });

  it("accepts 15 raw variants and caps them at 5", () => {
    const variants = Array.from({ length: 15 }, (_, i) => `name${String.fromCharCode(97 + i)}`);
    const raw = { subtasks: [{ id: "S1", groups: [{ base: "login", variants }] }] };
    expect(RawExpansionSchema.safeParse(raw).success).toBe(true);
    expect(run(raw.subtasks[0]!.groups).S1![0]?.variants).toEqual(variants.slice(0, 5));
  });

  it("removes variants equal to the base", () => {
    expect(run([{ base: "login", variants: ["Logins", "auth"] }]).S1![0]?.variants).toEqual(["auth"]);
  });

  it("caps variants at 5 (was 8) and model groups at 6", () => {
    const variants = Array.from({ length: 9 }, (_, i) => `name${String.fromCharCode(97 + i)}`);
    const groups = Array.from({ length: 8 }, (_, i) => ({ base: `word${String.fromCharCode(97 + i)}`, variants }));
    const out = run(groups, "worda").S1!;
    expect(out).toHaveLength(6);
    expect(out[0]?.variants).toHaveLength(5);
  });

  it("gives a skipped subtask base-only groups from its own words", () => {
    const out = normalizeExpansion({ subtasks: [] }, [subtask("S1", "Add login limits")]);
    expect(out.bySubtask.S1).toEqual([
      { base: "login", variants: [] },
      { base: "limit", variants: [] },
    ]);
  });

  it("merges groups with the same base", () => {
    const out = run([
      { base: "login", variants: ["auth"] },
      { base: "Logins", variants: ["session", "auth"] },
    ]);
    expect(out.S1).toEqual([{ base: "login", variants: ["auth", "session"] }]);
  });
});
