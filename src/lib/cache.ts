// -----------------------------------------------------------------------------
// Simple in-memory TTL cache — reduces Firestore read counts dramatically.
// Lives in process memory, so it clears on app restart (totally fine).
//
// Usage:
//   getCached('my_key', 5 * 60 * 1000)  ? data or null (after 5 min TTL)
//   setCache('my_key', data)
//   clearCache('my_key')               ? force-refresh next call
// -----------------------------------------------------------------------------

interface CacheEntry {
  data: any;
  ts: number;
}

const _store: Record<string, CacheEntry> = {};

/**
 * Returns cached data if it is still fresh (within ttlMs), else null.
 */
export function getCached<T>(key: string, ttlMs: number): T | null {
  const entry = _store[key];
  if (entry && Date.now() - entry.ts < ttlMs) return entry.data as T;
  return null;
}

/**
 * Store data in the cache with the current timestamp.
 */
export function setCache(key: string, data: any): void {
  _store[key] = { data, ts: Date.now() };
}

/**
 * Invalidate a cached key so the next call fetches fresh data.
 */
export function clearCache(key: string): void {
  delete _store[key];
}

/**
 * Invalidate all cached keys that start with a given prefix.
 * Useful for bulk-invalidation (e.g. clearCachePrefix('hackathon')).
 */
export function clearCachePrefix(prefix: string): void {
  Object.keys(_store).forEach((k) => {
    if (k.startsWith(prefix)) delete _store[k];
  });
}
