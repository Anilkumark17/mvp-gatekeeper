import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface DailyUsage {
  date: string; // local YYYY-MM-DD
  inputTokens: number;
  outputTokens: number;
  calls: number;
  outputs?: Record<string, number[]>; // last output sizes by task, kept across days
}

export const OUTPUT_SAMPLES = 20;
const MIN_SAMPLES = 5;

// p90 of recent outputs; half the cap until there are enough of them.
export function outputReservation(samples: number[], maxTokens: number): number {
  if (samples.length < MIN_SAMPLES) return Math.ceil(maxTokens / 2);
  return [...samples].sort((a, b) => a - b)[Math.ceil(0.9 * samples.length) - 1]!;
}

export interface UsageStore {
  read(): Promise<DailyUsage | null>;
  write(usage: DailyUsage): Promise<void>;
}

export class QuotaExhaustedError extends Error {
  override name = "QuotaExhaustedError";
}

// <GateKeeper project>/.gatekeeper/usage.json, from either src/ or dist/.
const USAGE_FILE = fileURLToPath(new URL("../../.gatekeeper/usage.json", import.meta.url));

export const diskUsage: UsageStore = {
  async read() {
    try {
      return JSON.parse(await readFile(USAGE_FILE, "utf8")) as DailyUsage;
    } catch {
      return null;
    }
  },
  async write(usage) {
    await mkdir(path.dirname(USAGE_FILE), { recursive: true });
    await writeFile(USAGE_FILE, JSON.stringify(usage));
  },
};

export function memoryUsage(initial: DailyUsage | null = null): UsageStore {
  let stored = initial;
  return { read: async () => stored, write: async (usage) => void (stored = usage) };
}

export function localDate(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

// Today's counts; a stored entry from another day counts as nothing.
export async function todayUsage(store: UsageStore = diskUsage): Promise<DailyUsage> {
  const stored = await store.read();
  const date = localDate();
  if (stored?.date === date) return stored;
  const outputs = stored?.outputs;
  return { date, inputTokens: 0, outputTokens: 0, calls: 0, ...(outputs ? { outputs } : {}) };
}

// Seeds today's count, for usage made before tracking began or by another client.
export async function setUsedToday(used: number, store: UsageStore = diskUsage): Promise<DailyUsage> {
  const usage = { ...(await todayUsage(store)), inputTokens: used };
  await store.write(usage);
  return usage;
}
