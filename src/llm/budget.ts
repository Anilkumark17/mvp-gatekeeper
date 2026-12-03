const WINDOW_MS = 60_000;
const SAFETY = 0.9;

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface Reservation {
  record(tokens: number): void; // replace the estimate with actual usage
  release(): void; // the request was rejected and used nothing
}

// Rolling 60-second input-token budget, held in memory.
export function createTokenBudget(limitPerMinute: number, log: (message: string) => void) {
  const cap = Math.floor(limitPerMinute * SAFETY);
  let entries: { at: number; tokens: number }[] = [];
  let queue: Promise<unknown> = Promise.resolve();

  async function take(estimate: number): Promise<Reservation> {
    for (;;) {
      const now = Date.now();
      entries = entries.filter((e) => now - e.at < WINDOW_MS);
      let used = entries.reduce((sum, e) => sum + e.tokens, 0);
      if (used + estimate <= cap) break;
      // Wait until enough of the oldest entries have left the window.
      let until = now;
      for (const entry of entries) {
        until = entry.at + WINDOW_MS;
        used -= entry.tokens;
        if (used + estimate <= cap) break;
      }
      log(`waiting ${Math.ceil((until - now) / 1000)}s for token budget`);
      await sleep(until - now);
    }
    const entry = { at: Date.now(), tokens: estimate };
    entries.push(entry);
    return {
      record: (tokens) => {
        entry.tokens = tokens;
      },
      release: () => {
        entries = entries.filter((e) => e !== entry);
      },
    };
  }

  return {
    // Reservations are served one at a time, in call order.
    reserve(estimate: number, task: string): Promise<Reservation> {
      if (estimate > cap) {
        return Promise.reject(
          new Error(`${task}: estimated ${estimate} input tokens exceeds the per-minute budget of ${cap}`),
        );
      }
      const next = queue.then(() => take(estimate));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
