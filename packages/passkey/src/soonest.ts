/** An answer that takes longer than this is late. An ordinary one takes a second or two. */
const LATE_MS = 3_000;
/** The end of one question. Without it, a page could wait for a wallet for good. */
const GIVE_UP_MS = 15_000;
const MOST_ASKED = 3;

/**
 * The first answer to a question that may be asked more than once, because it changes nothing.
 *
 * Several machines stand behind one address of Stellar's, and now and then one of them takes
 * half a minute for what the others answer at once. The next question usually reaches another
 * one. So it is asked again beside the first when that is late, and once more after that. When
 * one of them fails and another is still open, that one decides.
 */
export function soonest<T>(ask: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let asked = 0;
    let open = 0;
    let next: ReturnType<typeof setTimeout> | undefined;
    const finish = (settle: () => void) => {
      clearTimeout(next);
      clearTimeout(end);
      settle();
    };
    const end = setTimeout(
      () => finish(() => reject(new Error("Stellar did not answer."))),
      GIVE_UP_MS,
    );
    const once = async () => {
      asked += 1;
      open += 1;
      if (asked < MOST_ASKED) next = setTimeout(() => void once(), LATE_MS);
      try {
        const answer = await ask();
        finish(() => resolve(answer));
      } catch (err) {
        open -= 1;
        if (open === 0) finish(() => reject(err));
      }
    };
    void once();
  });
}
