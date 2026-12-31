import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { createGame } from '../src/game/createGame.ts'
import {
  buildTimeline,
  formatShareText,
  timelineMaxMerges,
} from '../src/ui/winScreenModel.ts'
import { must } from './support.ts'

function makeState(): ReturnType<typeof createGame> {
  const categories: CategoryConfig[] = [
    { id: 'travel', name: 'Travel', enabled: true, items: ['Permit', 'Visa'] },
    { id: 'food', name: 'Food', enabled: true, items: ['Apple', 'Bread'] },
    { id: 'misc', name: 'Misc', enabled: true, items: ['Key', 'Lamp'] },
  ]
  const state = createGame({ categories, seed: 1, now: 0 })
  state.categoryCompletionMerges = { food: 20, travel: 10 }
  return state
}

describe('buildTimeline', () => {
  it('sorts by the player completion merge count and adds the median', () => {
    const entries = buildTimeline(makeState(), {
      travel: { medianMerges: 30, completedPlayers: 4, sampleSize: 5 },
      food: { medianMerges: 40, completedPlayers: 3, sampleSize: 4 },
    })

    expect(entries.map((entry) => entry.categoryId)).toEqual([
      'travel',
      'food',
      'misc',
    ])
    expect(entries[0]).toEqual({
      categoryId: 'travel',
      name: 'Travel',
      yourMerges: 10,
      medianMerges: 30,
      medianCompletedPlayers: 4,
      medianSampleSize: 5,
    })
    expect(must(entries[2]).yourMerges).toBeNull()
    expect(must(entries[2]).medianMerges).toBeNull()
  })

  it('breaks completion-time ties by the largest median completion', () => {
    const state = makeState()
    state.categoryCompletionMerges = { travel: 10, food: 10 }

    const entries = buildTimeline(state, {
      travel: { medianMerges: 30, completedPlayers: 4, sampleSize: 5 },
      food: { medianMerges: 40, completedPlayers: 3, sampleSize: 5 },
    })

    expect(entries.map((entry) => entry.categoryId)).toEqual([
      'food',
      'travel',
      'misc',
    ])
  })
})

describe('timelineMaxMerges', () => {
  it('uses the largest player or median merge count', () => {
    const entries = buildTimeline(makeState(), {
      travel: { medianMerges: 90, completedPlayers: 4, sampleSize: 5 },
    })
    expect(timelineMaxMerges(entries)).toBe(90)
  })

  it('never returns zero', () => {
    expect(timelineMaxMerges([])).toBe(1)
  })
})

describe('formatShareText', () => {
  it('includes the result, stats, and link', () => {
    const state = makeState()
    state.mistakes = 7

    const text = formatShareText(
      state,
      { dragsWithoutMerge: 12, searches: 3 },
      'https://example.test/20x20/',
    )

    expect(text).toBe(
      [
        'I completed Connections Extreme in 20 merges!',
        'Mistakes: 7 · Drags without merge: 12 · Searches: 3',
        'Play at https://example.test/20x20/',
      ].join('\n'),
    )
  })

  it('omits the merge count when no completion was recorded', () => {
    const state = makeState()
    state.categoryCompletionMerges = {}

    expect(
      formatShareText(state, { dragsWithoutMerge: 0, searches: 0 }, 'url'),
    ).toContain('I completed Connections Extreme!')
  })
})
