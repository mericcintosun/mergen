/**
 * The flows before their code is there.
 *
 * They bring the Stellar code along, which is larger than all the screens together. No screen
 * needs it to be drawn, so the app starts without it and asks for it in the same moment. Whatever
 * is pressed in the meantime waits for it and then happens, in the order in which it was pressed.
 */
import type { EffectContext, Effects } from "./effects";

type Flow = (...args: unknown[]) => unknown;

const load = () => import("./effects");

/** `onMissing` is told when the code cannot be loaded (offline, or a new version is out). */
export function effectsLater(ctx: EffectContext, onMissing: (error: unknown) => void): Effects {
  let there: Effects | null = null;
  // Nobody presses anything in the build that draws the pages ahead of time (src/prerender.tsx).
  const coming: Promise<Effects> =
    typeof window === "undefined"
      ? new Promise(() => undefined)
      : load().then(({ createEffects }) => (there = createEffects(ctx)));
  coming.catch(onMissing);

  const later =
    (name: keyof Effects) =>
    (...args: unknown[]) =>
      there
        ? (there[name] as Flow)(...args)
        : coming.then(
            (effects) => (effects[name] as Flow)(...args),
            () => undefined,
          );

  /** The one that answers at once: with the way to stop it. */
  const startWatcher: Effects["startWatcher"] = (...args) => {
    if (there) return there.startWatcher(...args);
    let stop: (() => void) | null = () => undefined;
    void coming.then(
      (effects) => {
        if (stop) stop = effects.startWatcher(...args);
      },
      () => undefined,
    );
    return () => {
      stop?.();
      stop = null;
    };
  };

  return new Proxy({} as Effects, {
    get: (_target, name) => (name === "startWatcher" ? startWatcher : later(name as keyof Effects)),
  });
}
