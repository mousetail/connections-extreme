import { describe, expect, it } from 'vitest'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import {
  latestCompletionMerges,
  recordCategoryCompletions,
  totalMergeCount,
} from '../src/game/completion.ts'
import { createGame } from '../src/game/createGame.ts'
import { tryMerge } from '../src/game/merge.ts'
import { categoryProgress, completedCategoryIds, getProgress } from '../src/game/progress.ts'
import { checkWin } from '../src/game/win.ts'
import { bubblesOf, makeCategories } from './helpers/index.ts'
import { pair } from './support.ts'

describe('createGame', () => {
  it('creates one bubble per word in every enabled category', () => {
    const state = createGame({
      categories: makeCategories(20, 20),
      seed: 7,
      now: 123,
    })

    expect(state.bubbles).toHaveLength(400)
    expect(state.words.size).toBe(400)
    expect(state.enabledCategories).toHaveLength(20)
    expect(state.mistakes).toBe(0)
    expect(state.status).toBe('playing')
    expect(state.startedAt).toBe(123)
  })

  it('assigns unique bubble and word ids', () => {
    const state = createGame({ categories: makeCategories(20, 20), seed: 1 })

    expect(new Set(state.bubbles.map((bubble) => bubble.id)).size).toBe(400)
    expect(new Set(state.bubbles.flatMap((bubble) => bubble.wordIds)).size).toBe(
      400,
    )
  })

  it('gives every category exactly its configured words', () => {
    const state = createGame({ categories: makeCategories(20, 20), seed: 1 })

    for (const category of state.enabledCategories) {
      const words = [...state.words.values()].filter(
        (word) => word.categoryId === category.id,
      )
      expect(words).toHaveLength(20)
    }
  })

  it('starts every bubble as a single unlabelled word', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })

    for (const bubble of state.bubbles) {
      expect(bubble.wordIds).toHaveLength(1)
      expect(bubble.radius).toBeCloseTo(BASE_BUBBLE_RADIUS)
      expect(bubble.label).toBeNull()
      expect(bubble.hue).toBeNull()
      expect(bubble.revealed).toBe(false)
    }
  })

  it('ignores disabled categories', () => {
    const categories = makeCategories(2, 2)
    categories.push({
      id: 'disabled',
      name: 'Disabled',
      enabled: false,
      items: ['unused'],
    })

    const state = createGame({ categories, seed: 1 })

    expect(state.enabledCategories.map((category) => category.id)).toEqual([
      'category-0',
      'category-1',
    ])
    expect(state.bubbles).toHaveLength(4)
    expect(state.words.size).toBe(4)
  })
})

describe('getProgress', () => {
  it('reports an untouched board as incomplete', () => {
    const state = createGame({ categories: makeCategories(20, 20), seed: 1 })

    expect(getProgress(state)).toEqual({
      mistakes: 0,
      completedCategories: 0,
      totalCategories: 20,
      completedWords: 0,
      totalWords: 400,
      complete: false,
    })
  })

  it('counts a merged category as complete', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)

    expect(getProgress(state)).toMatchObject({
      completedCategories: 1,
      totalCategories: 2,
      completedWords: 2,
      totalWords: 4,
      complete: false,
    })
    expect(categoryProgress(state, 'category-0')).toEqual({
      categoryId: 'category-0',
      name: 'Category 0',
      filled: 2,
      total: 2,
      complete: true,
    })
    expect(categoryProgress(state, 'category-1').complete).toBe(false)
  })
})

describe('completedCategoryIds', () => {
  it('is empty on a fresh board', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })

    expect(completedCategoryIds(state).size).toBe(0)
  })

  it('includes a category once its words are merged into one bubble', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)

    expect(completedCategoryIds(state)).toEqual(new Set(['category-0']))
  })
})

describe('recordCategoryCompletions', () => {
  it('records the merge count when a category first becomes complete', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)
    state.mistakes = 3

    expect(recordCategoryCompletions(state)).toEqual(['category-0'])
    expect(state.categoryCompletionMerges).toEqual({ 'category-0': 4 })

    state.mistakes = 10
    expect(recordCategoryCompletions(state)).toEqual([])
    expect(state.categoryCompletionMerges['category-0']).toBe(4)
    expect(latestCompletionMerges(state)).toBe(4)
  })

  it('counts successful merges and mistakes in the merge total', () => {
    const state = createGame({ categories: makeCategories(1, 3), seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)
    state.mistakes = 2

    expect(totalMergeCount(state)).toBe(3)
    expect(latestCompletionMerges(state)).toBeNull()
  })
})

describe('checkWin', () => {
  it('transitions to won exactly once when every category is complete', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })

    for (const category of state.enabledCategories) {
      const [first, second] = pair(bubblesOf(state, category.id))
      expect(tryMerge(state, first.id, second.id).kind).toBe('merged')
    }

    expect(getProgress(state).complete).toBe(true)
    expect(checkWin(state)).toBe(true)
    expect(state.status).toBe('won')
    expect(checkWin(state)).toBe(false)
  })

  it('does not win while a category is incomplete', () => {
    const state = createGame({ categories: makeCategories(2, 2), seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)

    expect(checkWin(state)).toBe(false)
    expect(state.status).toBe('playing')
  })
})
