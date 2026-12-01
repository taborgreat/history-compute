/**
 * App-wide state: the one message thread, Overview/Learn mode, and Learn progress.
 * Owned by the lead.
 */
import { Emitter, type Unsub } from '../core/emitter';
import { ThreadStore } from '../thread/store';

export const thread = new ThreadStore();

export type AppMode = 'overview' | 'learn';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* blocked storage: fine for this session */
  }
}

const modeE = new Emitter<AppMode>();
let mode: AppMode = load<AppMode>('bench.mode', 'overview');

export const appMode = {
  get: (): AppMode => mode,
  set(m: AppMode): void {
    if (m === mode) return;
    mode = m;
    save('bench.mode', m);
    modeE.emit(m);
  },
  on: (fn: (m: AppMode) => void): Unsub => modeE.on(fn),
};

/** Learn progress: missions completed, by station id. */
const progressE = new Emitter<Record<string, boolean>>();
let progress = load<Record<string, boolean>>('bench.progress', {});

export const learnProgress = {
  all: (): Record<string, boolean> => progress,
  done: (station: string): boolean => !!progress[station],
  complete(station: string): void {
    progress = { ...progress, [station]: true };
    save('bench.progress', progress);
    progressE.emit(progress);
  },
  reset(): void {
    progress = {};
    save('bench.progress', progress);
    progressE.emit(progress);
  },
  on: (fn: (p: Record<string, boolean>) => void): Unsub => progressE.on(fn),
};
