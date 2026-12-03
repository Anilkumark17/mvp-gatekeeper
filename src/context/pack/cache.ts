import { config } from "../../config.js";
import { countCache, hashKey, readEntry, writeEntry } from "../../review/cache.js";
import { graphKey } from "../graph/cache.js";
import type { SymbolIndex } from "../index/types.js";
import { buildContextPack, type PackInput } from "./build.js";
import type { ContextPack } from "./types.js";

export async function cachedContextPack(
  input: PackInput,
  index: SymbolIndex,
  build: typeof buildContextPack = buildContextPack,
): Promise<ContextPack> {
  const { subtask, plan, start, graph } = input;
  const key = hashKey([
    [subtask.id, subtask.title, subtask.intent, subtask.acceptance],
    plan.limits,
    graphKey(graph),
    input.budget ?? config.GK_CONTEXT_TOKEN_LIMIT,
    input.counter.kind,
    // The pack also shows ranked candidates, search terms, changed files and degraded notes.
    start,
    input.changedFiles,
    input.expansion,
  ]);
  const hashes = (pack: ContextPack) => pack.items.map((i) => index.files?.[i.file]?.hash ?? "");
  const stored = await readEntry<{ hashes: string[]; pack: ContextPack }>(input.repoRoot, "pack", key);
  if (stored && hashKey(hashes(stored.pack)) === hashKey(stored.hashes)) {
    countCache("pack", true, subtask.id);
    return stored.pack;
  }
  countCache("pack", false, subtask.id);
  const pack = await build(input);
  await writeEntry(input.repoRoot, "pack", key, { hashes: hashes(pack), pack });
  return pack;
}
