/**
 * The browser's `localStorage`, or `null` when it is unavailable.
 *
 * Access can throw (private mode, blocked cookies), so this is the single
 * guarded entry point for every storage-backed feature.
 */
export function getLocalStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage
  } catch {
    return null
  }
}
