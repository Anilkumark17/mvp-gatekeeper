import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import picomatch from "picomatch";
import { tokenize } from "../../context/index/tokens.js";
import type { TokenCounter } from "../../context/pack/tokenizer.js";
import type { ContextPack } from "../../context/pack/types.js";
import type { ParsedPlan } from "../../types/plan.js";

export const NFR_TOKEN_CAP = 600;
const MAX_BODY = 400;
const ID = /^NFR-[A-Z]+-\d+$/;
const KINDS = ["performance", "security", "reliability", "maintainability", "compatibility", "data"] as const;
const SEVERITIES = ["high", "medium", "low"] as const;

export interface NfrRule {
  id: string;
  title: string;
  kind: (typeof KINDS)[number];
  severity: (typeof SEVERITIES)[number];
  applies: string[]; // keywords and globs
  body: string;
}

export function parseNfr(text: string, source: string): { rules: NfrRule[]; warnings: string[] } {
  const rules: NfrRule[] = [];
  const warnings: string[] = [];
  // Comments hold examples and notes, never rules.
  const sections = text.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split(/^## +/m).slice(1);
  for (const section of sections) {
    const [heading = "", ...lines] = section.split("\n");
    const colon = heading.indexOf(":");
    const id = heading.slice(0, colon < 0 ? heading.length : colon).trim();
    const title = colon < 0 ? "" : heading.slice(colon + 1).trim();
    const meta: Record<string, string> = {};
    let at = 0;
    for (; at < lines.length; at++) {
      const match = /^(kind|severity|applies):(.*)$/.exec(lines[at]!.trim());
      if (match) meta[match[1]!] = match[2]!.trim();
      else if (lines[at]!.trim() !== "") break;
    }
    const kind = KINDS.find((k) => k === meta.kind);
    const severity = SEVERITIES.find((v) => v === meta.severity);
    const applies = (meta.applies ?? "").split(",").map((a) => a.trim()).filter(Boolean);
    const problem = !ID.test(id)
      ? "bad id"
      : !title
        ? "missing title"
        : !kind
          ? "bad kind"
          : !severity
            ? "bad severity"
            : applies.length === 0
              ? "missing applies"
              : "";
    if (problem) {
      warnings.push(`${source}: ${id || "(no id)"}: ${problem}`);
      continue;
    }
    const body = lines.slice(at).join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_BODY);
    rules.push({ id, title, kind: kind!, severity: severity!, applies, body });
  }
  return { rules, warnings };
}

export async function loadNfrRules(repoRoot: string): Promise<{ rules: NfrRule[]; warnings: string[] }> {
  const dir = path.join(repoRoot, ".gatekeeper", "nfr");
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return { rules: [], warnings: [] };
  }
  const rules: NfrRule[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    const parsed = parseNfr(await readFile(path.join(dir, file), "utf8"), file);
    warnings.push(...parsed.warnings);
    for (const rule of parsed.rules) {
      if (rules.some((r) => r.id === rule.id)) warnings.push(`${file}: ${rule.id}: duplicate id`);
      else rules.push(rule);
    }
  }
  return { rules, warnings };
}

export function renderNfr(rules: NfrRule[]): string {
  const lines = rules.map((r) => `- ${r.id} [${r.kind}, ${r.severity}] ${r.title}: ${r.body}`);
  return ["### NFRs", ...(lines.length > 0 ? lines : ["none apply"])].join("\n");
}

const isGlob = (entry: string): boolean => /[/*?{]/.test(entry);
const RANK = { high: 0, medium: 1, low: 2 };

export function selectRules(
  rules: NfrRule[],
  subtask: ParsedPlan["subtasks"][number],
  pack: ContextPack,
  counter: TokenCounter,
  cap = NFR_TOKEN_CAP,
): NfrRule[] {
  const words = new Set(tokenize(`${subtask.title} ${subtask.intent} ${subtask.acceptance}`));
  const files = [...new Set(pack.items.map((i) => i.file))];
  const applies = (entry: string): boolean => {
    if (isGlob(entry)) {
      const matches = picomatch(entry, { dot: true });
      return files.some((f) => matches(f));
    }
    const wanted = tokenize(entry);
    return wanted.length > 0 && wanted.every((t) => words.has(t));
  };
  const matched = rules
    .filter((r) => r.applies.some(applies))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const kept: NfrRule[] = [];
  for (const rule of matched) {
    if (counter.count(renderNfr([...kept, rule])) > cap) break;
    kept.push(rule);
  }
  return kept;
}
