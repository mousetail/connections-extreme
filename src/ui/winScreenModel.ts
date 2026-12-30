import type { CategoryMedians } from '../analytics/categoryMedians.ts'
import type { AnalyticsStats } from '../analytics/types.ts'
import { latestCompletionMerges } from '../game/completion.ts'
import type { GameState } from '../game/types.ts'

export interface TimelineEntry {
  categoryId: string
  name: string
  /** Merge count when the player completed the category, if recorded. */
  yourMerges: number | null
  /** Median player merge count, if the backend supplied one. */
  medianMerges: number | null
  /** Number of players who completed this category, when known. */
  medianCompletedPlayers: number | null
  /** Number of players included in the adjusted sample, when known. */
  medianSampleSize: number | null
}

/**
 * Build the category timeline, earliest player completion first. Ties are
 * broken by the largest median player completion (hardest category first).
 *
 * Categories without a recorded completion time are kept at the end so a save
 * from before completion tracking still shows something useful.
 */
export function buildTimeline(
  state: GameState,
  medians: CategoryMedians | null,
): TimelineEntry[] {
  const entries: TimelineEntry[] = state.enabledCategories.map((category) => {
    const yourMerges = state.categoryCompletionMerges[category.id]
    const median = medians?.[category.id]

    return {
      categoryId: category.id,
      name: category.name,
      yourMerges: isNonNegativeNumber(yourMerges) ? yourMerges : null,
      medianMerges: isNonNegativeNumber(median?.medianMerges)
        ? median.medianMerges
        : null,
      medianCompletedPlayers: isNonNegativeNumber(median?.completedPlayers)
        ? median.completedPlayers
        : null,
      medianSampleSize: isNonNegativeNumber(median?.sampleSize)
        ? median.sampleSize
        : null,
    }
  })

  return entries.sort((a, b) => {
    if (a.yourMerges === null && b.yourMerges === null) {
      return compareMedianDesc(a, b)
    }
    if (a.yourMerges === null) return 1
    if (b.yourMerges === null) return -1
    if (a.yourMerges !== b.yourMerges) return a.yourMerges - b.yourMerges
    return compareMedianDesc(a, b)
  })
}

/** Sort larger median completions first, keeping missing medians last. */
function compareMedianDesc(a: TimelineEntry, b: TimelineEntry): number {
  if (a.medianMerges === null && b.medianMerges === null) return 0
  if (a.medianMerges === null) return 1
  if (b.medianMerges === null) return -1
  return b.medianMerges - a.medianMerges
}

/** The largest merge count on the timeline, used to scale the bars. At least 1. */
export function timelineMaxMerges(entries: readonly TimelineEntry[]): number {
  let max = 1
  for (const entry of entries) {
    if (entry.yourMerges !== null) max = Math.max(max, entry.yourMerges)
    if (entry.medianMerges !== null) max = Math.max(max, entry.medianMerges)
  }
  return max
}

/** Text copied by the share button: a short result summary plus the game link. */
export function formatShareText(
  state: GameState,
  stats: Pick<AnalyticsStats, 'dragsWithoutMerge' | 'searches'>,
  url: string,
): string {
  const merges = latestCompletionMerges(state)
  const headline =
    merges === null
      ? 'I completed Connections Extreme!'
      : `I completed Connections Extreme in ${merges} merges!`

  return [
    headline,
    `Mistakes: ${state.mistakes} · Drags without merge: ${stats.dragsWithoutMerge} · Searches: ${stats.searches}`,
    `Play at ${url}`,
  ].join('\n')
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
