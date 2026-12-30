/**
 * Brief in-memory cache for data that many guests poll at once.
 * Concurrent callers share one load, and failed loads are never kept.
 */
type Entry = { expires: number; value: Promise<unknown> };
type Store = { entries: Map<string, Entry>; disabled: boolean };

const MAX_ENTRIES = 5000;
const g = globalThis as typeof globalThis & { __hhShortCache?: Store };
const store = (g.__hhShortCache ??= { entries: new Map(), disabled: false });

export function shortCache<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  if (store.disabled) return load();
  const now = Date.now();
  const hit = store.entries.get(key);
  if (hit && hit.expires > now) return hit.value as Promise<T>;

  if (store.entries.size >= MAX_ENTRIES) {
    store.entries.forEach((e, k) => {
      if (e.expires <= now) store.entries.delete(k);
    });
    if (store.entries.size >= MAX_ENTRIES) store.entries.clear();
  }
  const entry: Entry = { expires: now + ttlMs, value: load() };
  store.entries.set(key, entry);
  entry.value.catch(() => {
    if (store.entries.get(key) === entry) store.entries.delete(key);
  });
  return entry.value as Promise<T>;
}

export function clearShortCache(prefix = ""): void {
  store.entries.forEach((_, k) => {
    if (k.startsWith(prefix)) store.entries.delete(k);
  });
}

/** Tests that change rows directly turn the cache off. */
export function setShortCacheDisabled(disabled: boolean): void {
  store.disabled = disabled;
  store.entries.clear();
}
