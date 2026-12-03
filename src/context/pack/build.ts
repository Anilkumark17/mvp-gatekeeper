import path from "node:path";
import { config } from "../../config.js";
import type { ParsedPlan } from "../../types/plan.js";
import type { CallGraph } from "../graph/types.js";
import type { IndexedSymbol } from "../index/types.js";
import type { StartResult } from "../start/types.js";
import {
  CALLER_WINDOW,
  createReader,
  MAX_FULL_LINES,
  mergeRanges,
  renderRanges,
  signatureRange,
  touches,
  trimmedRanges,
  windowRanges,
  type Range,
} from "./snippet.js";
import type { TokenCounter } from "./tokenizer.js";
import type { ContextPack, PackForm, PackItem, PackRole } from "./types.js";

const MAX_RELATED = 5;
const EXTERNAL_HEADER = "### external calls";

type Subtask = ParsedPlan["subtasks"][number];

export interface PackInput {
  repoRoot: string;
  subtask: Subtask;
  plan: ParsedPlan;
  start: StartResult;
  graph: CallGraph | null;
  changedFiles: string[];
  counter: TokenCounter;
  budget?: number;
  expansion?: { degraded: boolean; degradedReason: string };
}

// One rendered block: a set of line ranges of one file.
interface Block {
  item: PackItem;
  ranges: Range[];
  text: string;
}

function header(input: PackInput): string {
  const { subtask, plan, start, graph } = input;
  const limits = plan.limits.map((l) => `${l.id} [${l.kind}] ${l.text}`).join("; ") || "none";
  const terms = start.terms.map((t) => (t.variants.length > 0 ? `${t.base}(${t.variants.join(", ")})` : t.base));
  const lines = [
    `## Subtask ${subtask.id}: ${subtask.title}`,
    `Intent: ${subtask.intent}`,
    `Acceptance: ${subtask.acceptance}`,
    `Limits: ${limits}`,
    `Search terms: ${terms.join(" ")}`,
  ];
  if (graph?.entry) lines.push(`Entry: ${graph.entry.text} (${graph.entry.file}:${graph.entry.line})`);
  // Injected and dynamic calls are invisible to the type search, so claim only what was searched.
  if (graph && graph.callers.length === 0) {
    lines.push("Callers: no typed callers found (dynamic or injected calls are not detected)");
  }
  if (graph && graph.testCallers > 0) lines.push(`Test callers excluded: ${graph.testCallers}`);
  return lines.join("\n");
}

function degradedReasons(input: PackInput): string[] {
  const { start, expansion, graph } = input;
  const reasons: string[] = [];
  if (start.degraded) reasons.push(`starting function: ${start.degradedReason}`);
  if (expansion?.degraded) reasons.push(`query expansion: ${expansion.degradedReason}`);
  if (graph?.degraded) reasons.push(`call graph: ${graph.degradedReason}`);
  return reasons;
}

export async function buildContextPack(input: PackInput): Promise<ContextPack> {
  const { subtask, start, graph, counter } = input;
  const budget = input.budget ?? config.GK_CONTEXT_TOKEN_LIMIT;
  const changed = new Set(input.changedFiles);
  const read = createReader(input.repoRoot);
  const head = header(input);
  const blocks: Block[] = [];
  const externals: { item: PackItem; text: string }[] = [];
  const omitted: ContextPack["omitted"] = [];
  const roles = new Map<string, PackRole>(); // the earliest role of each symbol
  let used = counter.count(head);

  const render = (item: PackItem, ranges: Range[], lines: string[]): string => {
    const id = item.symbolId ?? "(not indexed)";
    const flag = item.changed ? " · changed" : "";
    const language = path.extname(item.file).slice(1);
    return `### ${item.role} · ${id} · ${item.file}:${item.startLine}-${item.endLine}${flag}
\`\`\`${language}
${renderRanges(lines, ranges)}
\`\`\``;
  };

  // Adds the first form that fits, merging with any block of the same file that its span touches.
  async function add(
    role: PackRole,
    symbolId: string | null,
    file: string,
    span: Range,
    forms: { form: PackForm; ranges: Range[] }[],
  ): Promise<void> {
    let lines: string[];
    try {
      lines = await read(file);
    } catch {
      omitted.push({ symbolId, role, reason: "file unreadable" });
      return;
    }
    for (const { form, ranges } of forms) {
      // Widening a block can make it reach another one, so repeat until nothing new touches.
      const hits = new Set<Block>();
      let [from, to] = span;
      for (let grew = true; grew; ) {
        grew = false;
        for (const block of blocks) {
          const { item } = block;
          if (hits.has(block) || item.file !== file || !touches([[item.startLine, item.endLine]], [[from, to]])) continue;
          hits.add(block);
          from = Math.min(from, item.startLine);
          to = Math.max(to, item.endLine);
          grew = true;
        }
      }
      const old = blocks.filter((b) => hits.has(b)); // pack order: the first is the earliest
      const first = old[0]?.item;
      const merged = mergeRanges([...old.flatMap((b) => b.ranges), ...ranges]);
      const item: PackItem = first
        ? { ...first, startLine: from, endLine: to }
        : { role, symbolId, file, startLine: from, endLine: to, form, tokens: 0, changed: changed.has(file) };
      const others = [...old.flatMap((b) => [b.item.symbolId, ...(b.item.merged ?? [])]), symbolId].filter(
        (id): id is string => id !== null && id !== item.symbolId,
      );
      if (others.length > 0) item.merged = [...new Set(others)];
      const text = render(item, merged, lines);
      item.tokens = counter.count(text);
      const cost = item.tokens - old.reduce((sum, b) => sum + b.item.tokens, 0);
      if (used + cost > budget) continue;
      used += cost;
      const block: Block = { item, ranges: merged, text };
      if (old.length === 0) blocks.push(block);
      else {
        blocks.splice(blocks.indexOf(old[0]!), 1, block);
        for (const other of old.slice(1)) blocks.splice(blocks.indexOf(other), 1);
      }
      return;
    }
    omitted.push({ symbolId, role, reason: "budget" });
  }

  const claim = (id: string, role: PackRole): boolean => {
    const earlier = roles.get(id);
    if (earlier && earlier !== role) return false;
    roles.set(id, role);
    return true;
  };
  const spanOf = (s: IndexedSymbol): Range => [s.startLine, s.endLine];
  const signatureForm = async (s: IndexedSymbol) => ({
    form: "signature" as const,
    ranges: [signatureRange(await read(s.file), s)],
  });
  // A symbol that cannot be read is reported rather than failing the pack.
  async function addSymbol(role: PackRole, s: IndexedSymbol, longer: { form: PackForm; ranges: Range[] }[]) {
    try {
      await add(role, s.id, s.file, spanOf(s), [...longer, await signatureForm(s)]);
    } catch {
      omitted.push({ symbolId: s.id, role, reason: "file unreadable" });
    }
  }

  const first = start.start?.symbol;
  if (!first) {
    omitted.push({ symbolId: null, role: "start", reason: "no starting function" });
  } else {
    claim(first.id, "start");
    const calls = (graph?.callees ?? [])
      .filter((e) => e.symbol && e.resolution !== "unresolved" && e.site.file === first.file)
      .map((e) => e.site.line);
    const long = first.endLine - first.startLine + 1 > MAX_FULL_LINES;
    await addSymbol("start", first, [
      ...(long ? [] : [{ form: "full" as const, ranges: [spanOf(first)] }]),
      { form: "trimmed", ranges: trimmedRanges(first, calls) },
    ]);

    // Graph order, with type-resolved callees before name-resolved ones.
    const callees = [...(graph?.callees ?? [])].sort(
      (a, b) => Number(a.resolution !== "type") - Number(b.resolution !== "type"),
    );
    for (const edge of callees) {
      if (edge.resolution === "unresolved" || !edge.symbol) {
        const why = edge.resolution === "unresolved" ? "unresolved" : "not indexed";
        omitted.push({ symbolId: null, role: "callee", reason: `${why}: ${edge.name}` });
      } else if (!roles.has(edge.symbol.id) && claim(edge.symbol.id, "callee")) {
        await addSymbol("callee", edge.symbol, [{ form: "trimmed", ranges: trimmedRanges(edge.symbol) }]);
      }
    }

    for (const edge of graph?.callers ?? []) {
      const caller = edge.symbol;
      const { file, line } = edge.site;
      if (caller && !claim(caller.id, "caller")) continue;
      try {
        const lines = await read(file);
        // A call outside any indexed symbol still gets the lines around it.
        const ranges: Range[] = caller
          ? windowRanges(lines, caller, line)
          : [[Math.max(1, line - CALLER_WINDOW), Math.min(lines.length, line + CALLER_WINDOW)]];
        await add("caller", caller?.id ?? null, file, caller ? spanOf(caller) : ranges[0]!, [
          { form: "window", ranges },
          ...(caller ? [await signatureForm(caller)] : []),
        ]);
      } catch {
        omitted.push({ symbolId: caller?.id ?? null, role: "caller", reason: "file unreadable" });
      }
    }

    const related = start.ranked.filter((c) => !roles.has(c.symbol.id)).slice(0, MAX_RELATED);
    for (const { symbol } of related) {
      claim(symbol.id, "related");
      await addSymbol("related", symbol, []);
    }

    for (const call of graph?.external ?? []) {
      const { file, line } = call.site;
      const text = `- ${call.module}.${call.name} at ${file}:${line}`;
      const tokens = counter.count(text);
      const cost = tokens + (externals.length === 0 ? counter.count(EXTERNAL_HEADER) : 0);
      if (used + cost > budget) {
        omitted.push({ symbolId: null, role: "external", reason: "budget" });
        continue;
      }
      used += cost;
      const item: PackItem = {
        role: "external",
        symbolId: null,
        file,
        startLine: line,
        endLine: line,
        form: "line",
        tokens,
        changed: changed.has(file),
      };
      externals.push({ item, text });
    }
  }

  const assemble = (): string => {
    const parts = [head, ...blocks.map((b) => b.text)];
    if (externals.length > 0) parts.push([EXTERNAL_HEADER, ...externals.map((e) => e.text)].join("\n"));
    return parts.join("\n\n");
  };
  let text = assemble();
  // Separators are not counted above, so drop from the end until the final text fits.
  while (counter.count(text) > budget && blocks.length + externals.length > 0) {
    const { item } = (externals.pop() ?? blocks.pop())!;
    omitted.push({ symbolId: item.symbolId, role: item.role, reason: "budget" });
    text = assemble();
  }

  const reasons = degradedReasons(input);
  return {
    subtaskId: subtask.id,
    text,
    tokens: counter.count(text),
    budget,
    tokenizer: counter.kind,
    items: [...blocks.map((b) => b.item), ...externals.map((e) => e.item)],
    omitted,
    degraded: reasons.length > 0,
    degradedReasons: reasons,
  };
}
