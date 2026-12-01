/** Unsubscribe function returned by every `on(...)` in the app. */
export type Unsub = () => void;

const reported = new Set<string>();
/** Log an error to the console once per distinct message (frame loops would repeat it 60 times a second). */
export function reportOnce(err: unknown): void {
  const key = err instanceof Error ? `${err.message}\n${err.stack?.split('\n')[1] ?? ''}` : String(err);
  if (reported.has(key)) return;
  reported.add(key);
  console.error(err);
}

/** A tiny typed event emitter. */
export class Emitter<T = void> {
  private fns = new Set<(v: T) => void>();
  on(fn: (v: T) => void): Unsub {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  emit(v: T): void {
    if (this.fns.size === 0) return;
    if (this.fns.size === 1) {
      // one listener (the common case): no copy; a listener it adds now still waits for the next emit
      const [fn] = this.fns;
      fn(v);
      return;
    }
    for (const fn of [...this.fns]) fn(v);
  }
  /** Emit to every listener even if one throws; errors go to `onError` (default: console, once per message). */
  emitSafe(v: T, onError: (err: unknown) => void = reportOnce): void {
    for (const fn of [...this.fns]) {
      try {
        fn(v);
      } catch (err) {
        onError(err);
      }
    }
  }
  clear(): void {
    this.fns.clear();
  }
  get size(): number {
    return this.fns.size;
  }
}
