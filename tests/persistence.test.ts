import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import { createGame } from '../src/game/createGame.ts'
import { tryMerge } from '../src/game/merge.ts'
import {
  clearSave,
  loadGame,
  SAVE_KEY,
  SAVE_VERSION,
  saveGame,
  type SaveStorage,
} from '../src/game/persistence.ts'

class MemoryStorage implements SaveStorage {
  private readonly data = new Map<string, string>()

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }
}

function makeCategories(
  categoryCount: number,
  itemsPerCategory: number,
): CategoryConfig[] {
  return Array.from({ length: categoryCount }, (_, categoryIndex) => ({
    id: `category-${categoryIndex}`,
    name: `Category ${categoryIndex}`,
    enabled: true,
    items: Array.from(
      { length: itemsPerCategory },
      (_, itemIndex) => `item-${categoryIndex}-${itemIndex}`,
    ),
  }))
}

function bubblesOf(
  state: ReturnType<typeof createGame>,
  categoryId: string,
) {
  return state.bubbles.filter((bubble) => bubble.categoryId === categoryId)
}

function readSaved(storage: MemoryStorage): Record<string, unknown> {
  const raw = storage.getItem(SAVE_KEY)
  if (raw === null) throw new Error('expected a saved game')
  return JSON.parse(raw) as Record<string, unknown>
}

describe('saveGame / loadGame', () => {
  it('round-trips bubbles, labels, colours, mistakes, and status', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 3, now: 1000 })
    const [first, second] = bubblesOf(state, 'category-0')

    const merged = tryMerge(state, first.id, second.id)
    if (merged.kind !== 'merged') throw new Error('expected a merge')

    merged.bubble.label = 'My group'
    merged.bubble.hue = 210
    merged.bubble.revealed = true
    state.mistakes = 4
    state.status = 'won'

    const storage = new MemoryStorage()
    saveGame(state, storage)
    const restored = loadGame(categories, storage)

    expect(restored).not.toBeNull()
    if (restored === null) return

    expect(restored.bubbles).toHaveLength(state.bubbles.length)
    expect(restored.mistakes).toBe(4)
    expect(restored.status).toBe('won')
    expect(restored.startedAt).toBe(1000)
    expect(restored.words.size).toBe(state.words.size)

    const restoredMerged = restored.bubbles.find(
      (bubble) => bubble.id === merged.bubble.id,
    )
    expect(restoredMerged).toBeDefined()
    expect(restoredMerged?.wordIds).toEqual(merged.bubble.wordIds)
    expect(restoredMerged?.label).toBe('My group')
    expect(restoredMerged?.hue).toBe(210)
    expect(restoredMerged?.revealed).toBe(true)
    expect(restoredMerged?.position).toEqual(merged.bubble.position)
    expect(restoredMerged?.radius).toBeCloseTo(BASE_BUBBLE_RADIUS * Math.sqrt(2))
  })

  it('returns null when there is no save', () => {
    expect(loadGame(makeCategories(2, 2), new MemoryStorage())).toBeNull()
  })

  it('returns null for corrupt JSON', () => {
    const storage = new MemoryStorage()
    storage.setItem(SAVE_KEY, '{not json')

    expect(loadGame(makeCategories(2, 2), storage)).toBeNull()
  })

  it('returns null for an unsupported version', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    saved.version = SAVE_VERSION + 1
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('returns null when the configuration no longer matches', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const changed = makeCategories(2, 2)
    changed[0].items.pop()

    expect(loadGame(changed, storage)).toBeNull()
  })

  it('returns null when a word appears in two bubbles', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    const bubbles = saved.bubbles as Array<Record<string, unknown>>
    const [a, b] = bubbles.filter(
      (bubble) => bubble.categoryId === 'category-0',
    )
    b.wordIds = [...(a.wordIds as string[])]
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('returns null when a bubble category does not match its words', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    const bubbles = saved.bubbles as Array<Record<string, unknown>>
    const bubble = bubbles.find(
      (candidate) => candidate.categoryId === 'category-0',
    )
    if (bubble === undefined) throw new Error('expected a category-0 bubble')
    bubble.categoryId = 'category-1'
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('returns null for a non-finite position', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    const bubbles = saved.bubbles as Array<Record<string, unknown>>
    bubbles[0].x = null
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('recomputes radius from the word count', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    const bubbles = saved.bubbles as Array<Record<string, unknown>>
    bubbles[0].radius = 9999
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    expect(restored?.bubbles[0].radius).toBeCloseTo(BASE_BUBBLE_RADIUS)
  })

  it('drops names and colours from single-word bubbles', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const saved = readSaved(storage)
    const bubbles = saved.bubbles as Array<Record<string, unknown>>
    bubbles[0].label = 'Stale name'
    bubbles[0].hue = 120
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    expect(restored?.bubbles[0].label).toBeNull()
    expect(restored?.bubbles[0].hue).toBeNull()
  })

  it('clearSave removes the stored game', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    clearSave(storage)

    expect(storage.getItem(SAVE_KEY)).toBeNull()
    expect(loadGame(categories, storage)).toBeNull()
  })
})
