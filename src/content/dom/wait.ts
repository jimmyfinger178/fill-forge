// Polling + MutationObserver wait helper. Always cleans up its observer and timers,
// and always resolves (with null on timeout) — it never rejects.

export interface WaitOptions {
  timeoutMs: number;
  /** Node to observe for mutations (optional). */
  observe?: Node | null;
  intervalMs?: number;
}

const OBSERVED_ATTRIBUTES = ['aria-expanded', 'aria-busy', 'aria-selected', 'aria-activedescendant', 'aria-hidden', 'hidden', 'style', 'class'];

export function waitFor<T>(predicate: () => T | null | undefined | false, options: WaitOptions): Promise<T | null> {
  return new Promise((resolve) => {
    const timeoutMs = Math.max(0, options.timeoutMs);
    const intervalMs = Math.max(10, options.intervalMs ?? 40);
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setTimeout> | null = null;
    let observer: MutationObserver | null = null;

    const finish = (value: T | null): void => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      if (poll !== null) clearTimeout(poll);
      try {
        observer?.disconnect();
      } catch {
        // ignore
      }
      resolve(value);
    };

    const check = (): boolean => {
      if (finished) return false;
      let result: T | null | undefined | false;
      try {
        result = predicate();
      } catch {
        result = null;
      }
      if (result) {
        finish(result);
        return true;
      }
      return false;
    };

    if (check()) return;
    if (timeoutMs <= 0) {
      finish(null);
      return;
    }

    timer = setTimeout(() => {
      if (!check()) finish(null);
    }, timeoutMs);

    const schedulePoll = (): void => {
      if (finished) return;
      poll = setTimeout(() => {
        if (check()) return;
        schedulePoll();
      }, intervalMs);
    };
    schedulePoll();

    const target = options.observe;
    if (target) {
      const view = target.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      const ObserverCtor = view?.MutationObserver ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);
      if (ObserverCtor) {
        try {
          observer = new ObserverCtor(() => {
            check();
          });
          observer.observe(target, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: OBSERVED_ATTRIBUTES,
          });
        } catch {
          observer = null;
        }
      }
    }
  });
}
