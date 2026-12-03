import { fileURLToPath } from "node:url";
import { config } from "../../config.js";
import { estimateTokens } from "../../llm/tokens.js";

export interface TokenCounter {
  count(text: string): number;
  kind: "qwen" | "estimate";
}

export type TokenizerLoader = () => Promise<(text: string) => number>;

// <GateKeeper project>/.gatekeeper/models, from either src/ or dist/.
const CACHE_DIR = fileURLToPath(new URL("../../../.gatekeeper/models", import.meta.url));

// AutoTokenizer fetches tokenizer files only, never model weights.
const loadQwen: TokenizerLoader = async () => {
  const { AutoTokenizer, env } = await import("@huggingface/transformers");
  env.cacheDir = CACHE_DIR;
  const tokenizer = await AutoTokenizer.from_pretrained(config.GK_TOKENIZER);
  return (text) => tokenizer.encode(text, { add_special_tokens: false }).length;
};

async function build(loader: TokenizerLoader): Promise<TokenCounter> {
  try {
    return { count: await loader(), kind: "qwen" };
  } catch (err) {
    if (process.env.GK_DEBUG) console.error(`[pack] tokenizer unavailable, using the estimate: ${String(err)}`);
    return { count: estimateTokens, kind: "estimate" };
  }
}

let shared: Promise<TokenCounter> | undefined;
let loaded: TokenCounter | undefined;

// The default counter if this process has already loaded it. Never starts a load.
export const loadedCounter = (): TokenCounter | undefined => loaded;

// Loaded once per process. An injected loader is not cached.
export function loadTokenCounter(loader?: TokenizerLoader): Promise<TokenCounter> {
  if (loader) return build(loader);
  return (shared ??= build(loadQwen).then((counter) => (loaded = counter)));
}
