/**
 * What one wallet sends goes out one after the other. Two transactions of the same account that
 * are built at the same moment ask for the same place in its line, and Stellar refuses one of
 * them. The wallet made here has something of its own to do right after the link (its first test
 * dollars), so whatever the person does next waits for that.
 */
export interface Turn {
  /** Starts something that the next one has to wait for. It may fail without anybody minding. */
  take: (work: () => Promise<void>) => void;
  /** Resolves when nothing is under way, or after a while if something never ends. */
  wait: () => Promise<void>;
}

/** Longer than a transaction takes, and short enough for somebody who is watching. */
const PATIENCE_MS = 20_000;

export function createTurn(): Turn {
  let last: Promise<void> | null = null;
  return {
    take(work) {
      const mine = (last ?? Promise.resolve())
        .then(work)
        .catch(() => undefined)
        .finally(() => {
          if (last === mine) last = null;
        });
      last = mine;
    },
    async wait() {
      if (!last) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const enough = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, PATIENCE_MS);
      });
      await Promise.race([last, enough]);
      clearTimeout(timer);
    },
  };
}
