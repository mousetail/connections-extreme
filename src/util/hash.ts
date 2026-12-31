/**
 * Deterministic 32-bit hash of a string, used for stable pseudo-randomness
 * (bubble vibration phase, per-word font jitter, default hues).
 *
 * Callers reduce the result themselves: `Math.abs` for a non-negative value,
 * `>>> 0` for an unsigned one.
 */
export function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0
  }
  return hash
}
