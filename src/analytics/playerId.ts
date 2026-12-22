/** `localStorage` key for the randomly generated player id. */
export const PLAYER_ID_KEY = '20by20.playerId'

/** Minimal storage surface, so the id can be tested without a browser. */
export interface PlayerIdStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const PLAYER_ID_PATTERN = /^[0-9a-f]{32}$/

/**
 * Generate a 32-character lowercase hex id.
 *
 * This is an analytics identifier, not a security token, so `Math.random` is
 * sufficient. The random source is injectable for tests.
 */
export function generatePlayerId(
  random: () => number = Math.random,
): string {
  let id = ''
  for (let index = 0; index < 32; index += 1) {
    id += Math.floor(random() * 16).toString(16)
  }
  return id
}

/**
 * Load the stored player id, generating and saving one when absent or invalid.
 *
 * A malformed stored value is replaced so the id is always usable.
 */
export function loadPlayerId(
  storage: PlayerIdStorage | null = defaultStorage(),
  random: () => number = Math.random,
): string {
  if (storage !== null) {
    try {
      const existing = storage.getItem(PLAYER_ID_KEY)
      if (existing !== null && PLAYER_ID_PATTERN.test(existing)) return existing
    } catch {
      // Fall through and generate a fresh id.
    }
  }

  const id = generatePlayerId(random)

  if (storage !== null) {
    try {
      storage.setItem(PLAYER_ID_KEY, id)
    } catch {
      // Private mode or a full quota: keep the in-memory id.
    }
  }

  return id
}

function defaultStorage(): PlayerIdStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage
  } catch {
    return null
  }
}
