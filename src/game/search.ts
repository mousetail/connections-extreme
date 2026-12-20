import type { Bubble, GameState } from './types.ts'

/**
 * Maximum number of matching bubbles to show at once.
 *
 * A single letter can match dozens of words, which is noise rather than help.
 * Above this limit the search shows a "keep typing" message instead of
 * highlighting anything.
 */
export const MAX_SEARCH_RESULTS = 10

export interface SearchResult {
  bubble: Bubble
  /** The word or label text that matched, for arrow tooltips. */
  matchedText: string
  /** True when the match came from the player-chosen bubble label. */
  labelMatch: boolean
}

/**
 * Find bubbles whose words or player-chosen labels contain `query`.
 *
 * Matching is case-insensitive, diacritic-insensitive, and substring-based, so
 * `chichen` finds `Chichén Itzá` and `cat` finds `Caterpillar`. A bubble is
 * returned at most once even when several of its words match.
 */
export function searchBubbles(
  state: GameState,
  query: string,
): SearchResult[] {
  const needle = normalizeSearchText(query)
  if (needle === '') return []

  const results: SearchResult[] = []

  for (const bubble of state.bubbles) {
    if (bubble.label !== null) {
      const label = bubble.label.trim()
      if (label !== '' && normalizeSearchText(label).includes(needle)) {
        results.push({ bubble, matchedText: label, labelMatch: true })
        continue
      }
    }

    for (const wordId of bubble.wordIds) {
      const word = state.words.get(wordId)
      if (word === undefined) continue

      if (normalizeSearchText(word.text).includes(needle)) {
        results.push({ bubble, matchedText: word.text, labelMatch: false })
        break
      }
    }
  }

  return results
}

/** Normalize text for matching: strip diacritics, lower-case, and trim. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}
