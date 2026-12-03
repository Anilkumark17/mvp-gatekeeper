import { termsFromText, tokenize } from "../index/tokens.js";
import type { ParsedPlan } from "../../types/plan.js";
import type { RawExpansion } from "./prompt.js";
import type { Expansion, TermGroup } from "./types.js";

const MAX_GROUPS = 6;
const MAX_VARIANTS = 5;
const MIN_VARIANT_LENGTH = 4;
const MAX_TOKEN_LENGTH = 24;

// Tokens without stopwords or over-long strings.
const clean = (text: string): string[] => termsFromText(text).filter((t) => t.length <= MAX_TOKEN_LENGTH);

// A multi-token variant stays one phrase ("sign in"), so stopwords inside it survive.
// A single token must pass the stopword filter and not be too short to be specific.
function variantOf(text: string): string | null {
  const tokens = tokenize(text);
  if (tokens.some((t) => t.length > MAX_TOKEN_LENGTH)) return null;
  if (tokens.length > 1) return tokens.join(" ");
  const [single] = clean(text);
  return single && single.length >= MIN_VARIANT_LENGTH ? single : null;
}

function groupsFor(raw: RawExpansion["subtasks"][number]["groups"], ownWords: string[]): TermGroup[] {
  const merged = new Map<string, Set<string>>();
  for (const group of raw) {
    const base = clean(group.base)[0];
    if (!base) continue;
    const variants = merged.get(base) ?? new Set<string>();
    for (const variant of group.variants.map(variantOf)) {
      if (variant && variant !== base) variants.add(variant);
    }
    merged.set(base, variants);
  }

  const groups = [...merged]
    .slice(0, MAX_GROUPS)
    .map(([base, variants]) => ({ base, variants: [...variants].slice(0, MAX_VARIANTS) }));

  // The cap limits the model's groups only: the developer's own words are always searched.
  const bases = new Set(groups.map((g) => g.base));
  for (const word of ownWords) {
    if (!bases.has(word)) groups.push({ base: word, variants: [] });
  }
  return groups;
}

export function normalizeExpansion(raw: RawExpansion, subtasks: ParsedPlan["subtasks"]): Expansion {
  const bySubtask: Expansion["bySubtask"] = {};
  for (const subtask of subtasks) {
    const groups = raw.subtasks.filter((s) => s.id === subtask.id).flatMap((s) => s.groups);
    bySubtask[subtask.id] = groupsFor(groups, clean(`${subtask.title} ${subtask.intent}`));
  }
  return { bySubtask, failed: false, degraded: false, degradedReason: "" };
}
