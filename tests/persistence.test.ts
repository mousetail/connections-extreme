import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { recordCategoryCompletions } from '../src/game/completion.ts'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import { createGame } from '../src/game/createGame.ts'
import { tryMerge } from '../src/game/merge.ts'
import {
  clearSave,
  createSaveTracker,
  loadGame,
  SAVE_KEY,
  SAVE_VERSION,
  saveGame,
  type SaveStorage,
} from '../src/game/persistence.ts'
import type { GameState } from '../src/game/types.ts'
import { checkWin } from '../src/game/win.ts'
import { PhysicsWorld } from '../src/physics/world.ts'
import {
  bubblesOf,
  makeCategories,
  MemoryStorage,
  readSavedBubbles,
} from './helpers/index.ts'
import { must, pair, quad, stringArray } from './support.ts'

function textsOf(
  state: NonNullable<ReturnType<typeof loadGame>>,
  bubbleId: string,
): string[] {
  const bubble = state.bubbles.find((candidate) => candidate.id === bubbleId)
  if (bubble === undefined) throw new Error(`missing bubble ${bubbleId}`)
  return bubble.wordIds.map((wordId) => state.words.get(wordId)?.text ?? wordId)
}

/** A won game: every category merged into a single bubble. */
function wonGame(categories: CategoryConfig[]): GameState {
  const state = createGame({ categories, seed: 1 })

  for (const category of state.enabledCategories) {
    const [target, ...rest] = bubblesOf(state, category.id)
    if (target === undefined) continue
    for (const other of rest) tryMerge(state, target.id, other.id)
    recordCategoryCompletions(state)
  }

  checkWin(state)
  return state
}

describe('saveGame / loadGame', () => {
  it('round-trips bubbles, labels, colours, mistakes, and status', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 3, now: 1000 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    const merged = tryMerge(state, first.id, second.id)
    if (merged.kind !== 'merged') throw new Error('expected a merge')

    // Complete the other category too, so `won` is consistent with the board
    // and survives the restore.
    const [otherFirst, otherSecond] = pair(bubblesOf(state, 'category-1'))
    tryMerge(state, otherFirst.id, otherSecond.id)

    merged.bubble.label = 'My group'
    merged.bubble.hue = 210
    merged.bubble.hueManual = true
    merged.bubble.revealed = true
    state.mistakes = 4
    state.status = 'won'
    state.categoryCompletionMerges = { 'category-0': 12 }

    const storage = new MemoryStorage()
    saveGame(state, storage)
    const restored = loadGame(categories, storage)

    expect(restored).not.toBeNull()
    if (restored === null) return

    expect(restored.bubbles).toHaveLength(state.bubbles.length)
    expect(restored.mistakes).toBe(4)
    expect(restored.status).toBe('won')
    expect(restored.startedAt).toBe(1000)
    expect(restored.categoryCompletionMerges).toEqual({
      'category-0': 12,
    })
    expect(restored.words.size).toBe(state.words.size)

    const restoredMerged = restored.bubbles.find(
      (bubble) => bubble.id === merged.bubble.id,
    )
    expect(restoredMerged).toBeDefined()
    expect(restoredMerged?.wordIds).toEqual(merged.bubble.wordIds)
    expect(restoredMerged?.label).toBe('My group')
    expect(restoredMerged?.hue).toBe(210)
    expect(restoredMerged?.hueManual).toBe(true)
    expect(restoredMerged?.revealed).toBe(true)
    expect(restoredMerged?.position).toEqual(merged.bubble.position)
    expect(restoredMerged?.radius).toBeCloseTo(BASE_BUBBLE_RADIUS * Math.sqrt(2))
  })

  it('round-trips the merge structure', () => {
    const categories = makeCategories(1, 4)
    const state = createGame({ categories, seed: 1 })
    const [first, second, third, fourth] = quad(bubblesOf(state, 'category-0'))

    tryMerge(state, second.id, third.id)
    tryMerge(state, first.id, second.id)
    tryMerge(state, first.id, fourth.id)

    const storage = new MemoryStorage()
    saveGame(state, storage)
    const restored = loadGame(categories, storage)

    expect(restored).not.toBeNull()
    const restoredBubble = restored?.bubbles.find(
      (bubble) => bubble.id === first.id,
    )
    expect(restoredBubble?.structure).toEqual(first.structure)
  })

  it('reconstructs a missing merge structure', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    tryMerge(state, first.id, second.id)

    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    for (const bubble of bubbles) delete bubble.structure
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    const restoredBubble = restored?.bubbles.find(
      (bubble) => bubble.id === first.id,
    )
    expect(restoredBubble?.structure).toEqual([
      state.words.get(must(first.wordIds[0]))?.text,
      state.words.get(must(first.wordIds[1]))?.text,
    ])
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

    const { saved } = readSavedBubbles(storage)
    saved.version = SAVE_VERSION + 1
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('migrates a save when items are removed from the configuration', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const changed = makeCategories(2, 2)
    must(changed[0]).items.pop()

    const restored = loadGame(changed, storage)
    expect(restored).not.toBeNull()
    expect(restored?.words.size).toBe(3)
    expect(restored?.bubbles).toHaveLength(3)
  })

  it('adds new items as single bubbles', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const expanded = makeCategories(1, 3)
    const restored = loadGame(expanded, storage)

    expect(restored).not.toBeNull()
    expect(restored?.bubbles).toHaveLength(3)
    expect(
      restored?.bubbles.every((bubble) => bubble.wordIds.length === 1),
    ).toBe(true)
    expect(restored?.bubbles.every((bubble) => bubble.label === null)).toBe(true)
  })

  it('drops a won status when new items make the board incomplete', () => {
    const storage = new MemoryStorage()
    saveGame(wonGame(makeCategories(1, 2)), storage)

    const restored = loadGame(makeCategories(1, 3), storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    expect(restored.status).toBe('playing')
    // The completion the new item invalidated is forgotten, so finishing the
    // category again is recorded (and pinged) as a new completion.
    expect(restored.categoryCompletionMerges).toEqual({})
  })

  it('wins again once the new items are merged', () => {
    const storage = new MemoryStorage()
    saveGame(wonGame(makeCategories(1, 2)), storage)

    const restored = loadGame(makeCategories(1, 3), storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    const [group, added] = pair(bubblesOf(restored, 'category-0'))

    expect(tryMerge(restored, group.id, added.id).kind).toBe('merged')
    expect(recordCategoryCompletions(restored)).toEqual(['category-0'])
    expect(checkWin(restored)).toBe(true)
    expect(restored.status).toBe('won')
  })

  it('keeps a won status when the board is still complete', () => {
    const categories = makeCategories(1, 2)
    const storage = new MemoryStorage()
    saveGame(wonGame(categories), storage)

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    expect(restored.status).toBe('won')
    expect(restored.categoryCompletionMerges).toEqual({ 'category-0': 1 })
  })

  it('mixes new items into the board instead of parking them at the edge', () => {
    const categories = makeCategories(1, 25)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const expanded = makeCategories(1, 30)
    const restored = loadGame(expanded, storage)

    expect(restored).not.toBeNull()
    if (restored === null) return

    const addedTexts = new Set(
      Array.from({ length: 5 }, (_, index) => `item-0-${25 + index}`),
    )
    const added = restored.bubbles.filter((bubble) =>
      addedTexts.has(textsOf(restored, bubble.id)[0] ?? ''),
    )
    expect(added).toHaveLength(5)

    const existing = restored.bubbles.filter((bubble) => !added.includes(bubble))
    const xs = existing.map((bubble) => bubble.position.x)
    const ys = existing.map((bubble) => bubble.position.y)

    // Every new bubble lands inside the board's footprint, not parked in a
    // block outside it.
    for (const bubble of added) {
      expect(bubble.position.x).toBeGreaterThanOrEqual(Math.min(...xs))
      expect(bubble.position.x).toBeLessThanOrEqual(Math.max(...xs))
      expect(bubble.position.y).toBeGreaterThanOrEqual(Math.min(...ys))
      expect(bubble.position.y).toBeLessThanOrEqual(Math.max(...ys))
    }

    // They are scattered through the footprint rather than all stacked on the
    // centre, which is what a naive "park at the origin" placement would do.
    const positions = new Set(
      added.map((bubble) => `${bubble.position.x},${bubble.position.y}`),
    )
    expect(positions.size).toBeGreaterThan(1)
  })

  it('settles new bubbles immediately after loading, without animating', () => {
    const categories = makeCategories(20, 20)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const expanded = makeCategories(21, 20)
    const restored = loadGame(expanded, storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    const world = new PhysicsWorld(restored)

    // The startup solve runs to convergence, so no bodies overlap.
    let minGap = Infinity
    for (let i = 0; i < restored.bubbles.length; i += 1) {
      for (let j = i + 1; j < restored.bubbles.length; j += 1) {
        const a = must(restored.bubbles[i])
        const b = must(restored.bubbles[j])
        const distance = Math.hypot(
          a.position.x - b.position.x,
          a.position.y - b.position.y,
        )
        minGap = Math.min(minGap, distance - (a.radius + b.radius))
      }
    }
    expect(minGap).toBeGreaterThanOrEqual(-0.5)

    // Nothing is animating: stepping does not move the board.
    const settled = restored.bubbles.map((bubble) => ({ ...bubble.position }))
    for (let step = 0; step < 10; step += 1) {
      world.step(world.config.timestep)
    }
    expect(restored.bubbles.map((bubble) => bubble.position)).toEqual(settled)
  })

  it('keeps groups when items are reordered', () => {
    const categories = makeCategories(1, 3)
    const state = createGame({ categories, seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    const merged = tryMerge(state, first.id, second.id)
    if (merged.kind !== 'merged') throw new Error('expected a merge')

    const mergedTexts = merged.bubble.wordIds
      .map((wordId) => state.words.get(wordId)?.text ?? wordId)
      .sort()

    const storage = new MemoryStorage()
    saveGame(state, storage)

    const reordered = makeCategories(1, 3)
    must(reordered[0]).items.reverse()

    const restored = loadGame(reordered, storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    const group = restored.bubbles.find(
      (bubble) => bubble.id === merged.bubble.id,
    )
    expect(group?.wordIds).toHaveLength(2)
    expect(textsOf(restored, merged.bubble.id).sort()).toEqual(mergedTexts)
  })

  it('removes renamed items from groups and adds the new item separately', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    const merged = tryMerge(state, first.id, second.id)
    if (merged.kind !== 'merged') throw new Error('expected a merge')

    merged.bubble.label = 'My group'
    merged.bubble.hue = 210

    const storage = new MemoryStorage()
    saveGame(state, storage)

    const renamed = makeCategories(1, 2)
    must(renamed[0]).items[1] = 'renamed-item'

    const restored = loadGame(renamed, storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    // The old item leaves the group, which shrinks back to a single word.
    const group = restored.bubbles.find(
      (bubble) => bubble.id === merged.bubble.id,
    )
    expect(group?.wordIds).toHaveLength(1)
    expect(textsOf(restored, merged.bubble.id)).toEqual(['item-0-0'])
    expect(group?.label).toBeNull()
    expect(group?.hue).toBeNull()

    // The new item appears as its own single bubble.
    const added = restored.bubbles.find(
      (bubble) => textsOf(restored, bubble.id)[0] === 'renamed-item',
    )
    expect(added).toBeDefined()
    expect(added?.wordIds).toHaveLength(1)
  })

  it('drops bubbles from disabled categories', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const changed = makeCategories(2, 2)
    must(changed[1]).enabled = false

    const restored = loadGame(changed, storage)
    expect(restored).not.toBeNull()
    expect(restored?.bubbles).toHaveLength(2)
    expect(
      restored?.bubbles.every((bubble) => bubble.categoryId === 'category-0'),
    ).toBe(true)
  })

  it('drops duplicate words instead of rejecting the save', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    const [a, b] = bubbles.filter(
      (bubble) => bubble.categoryId === 'category-0',
    )
    must(b).words = [...stringArray(must(a).words)]
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()

    const allWordIds = restored?.bubbles.flatMap((bubble) => bubble.wordIds) ?? []
    expect(new Set(allWordIds).size).toBe(allWordIds.length)
    expect(restored?.words.size).toBe(4)
    expect(restored?.bubbles).toHaveLength(4)
  })

  it('corrects a bubble whose category does not match its words', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    const bubble = bubbles.find(
      (candidate) => candidate.categoryId === 'category-0',
    )
    if (bubble === undefined) throw new Error('expected a category-0 bubble')
    bubble.categoryId = 'category-1'
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    const restoredBubble = restored?.bubbles.find(
      (candidate) => candidate.id === bubble.id,
    )
    expect(restoredBubble?.categoryId).toBe('category-0')
  })

  it('returns null for a non-finite position', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    must(bubbles[0]).x = null
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    expect(loadGame(categories, storage)).toBeNull()
  })

  it('recomputes radius from the word count', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    must(bubbles[0]).radius = 9999
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    expect(must(restored?.bubbles[0]).radius).toBeCloseTo(BASE_BUBBLE_RADIUS)
  })

  it('drops names and colours from single-word bubbles', () => {
    const categories = makeCategories(2, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    must(bubbles[0]).label = 'Stale name'
    must(bubbles[0]).hue = 120
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    expect(must(restored?.bubbles[0]).label).toBeNull()
    expect(must(restored?.bubbles[0]).hue).toBeNull()
  })

  it('treats a missing hueManual flag as automatic', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))
    tryMerge(state, first.id, second.id)

    const storage = new MemoryStorage()
    saveGame(state, storage)

    const { saved, bubbles } = readSavedBubbles(storage)
    const group = bubbles.find((bubble) => bubble.id === first.id)
    if (group === undefined) throw new Error('missing group')
    group.hue = 120
    delete group.hueManual
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    const restoredGroup = restored?.bubbles.find(
      (bubble) => bubble.id === first.id,
    )
    expect(restoredGroup?.hue).toBe(120)
    expect(restoredGroup?.hueManual).toBe(false)
  })

  it('loads a version 1 save that stores word ids', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    saveGame(state, storage)

    const idByText = new Map(
      [...state.words.values()].map((word) => [word.text, word.id]),
    )
    const { saved, bubbles } = readSavedBubbles(storage)
    saved.version = 1
    for (const bubble of bubbles) {
      bubble.wordIds = stringArray(bubble.words).map(
        (text) => idByText.get(text) ?? text,
      )
      delete bubble.words
    }
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const restored = loadGame(categories, storage)
    expect(restored).not.toBeNull()
    expect(restored?.words.size).toBe(2)
    expect(restored?.bubbles).toHaveLength(2)
  })

  it('treats a renamed item as removed in a version 1 save', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const [first, second] = pair(bubblesOf(state, 'category-0'))

    const merged = tryMerge(state, first.id, second.id)
    if (merged.kind !== 'merged') throw new Error('expected a merge')

    const storage = new MemoryStorage()
    saveGame(state, storage)

    // Convert to a version 1 save: word ids plus the text-based structure.
    const idByText = new Map(
      [...state.words.values()].map((word) => [word.text, word.id]),
    )
    const { saved, bubbles } = readSavedBubbles(storage)
    saved.version = 1
    for (const bubble of bubbles) {
      bubble.wordIds = stringArray(bubble.words).map(
        (text) => idByText.get(text) ?? text,
      )
      delete bubble.words
    }
    storage.setItem(SAVE_KEY, JSON.stringify(saved))

    const renamed = makeCategories(1, 2)
    must(renamed[0]).items[1] = 'renamed-item'

    const restored = loadGame(renamed, storage)
    expect(restored).not.toBeNull()
    if (restored === null) return

    const group = restored.bubbles.find(
      (bubble) => bubble.id === merged.bubble.id,
    )
    expect(group?.wordIds).toHaveLength(1)
    expect(textsOf(restored, merged.bubble.id)).toEqual(['item-0-0'])

    const added = restored.bubbles.find(
      (bubble) => textsOf(restored, bubble.id)[0] === 'renamed-item',
    )
    expect(added).toBeDefined()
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

describe('createSaveTracker', () => {
  it('does not write until the game is marked dirty', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    const saves = createSaveTracker(storage)

    expect(saves.isDirty()).toBe(false)
    expect(saves.save(state)).toBe(false)
    expect(storage.getItem(SAVE_KEY)).toBeNull()

    saves.markDirty()
    expect(saves.isDirty()).toBe(true)
    expect(saves.save(state)).toBe(true)
    expect(saves.isDirty()).toBe(false)
    expect(storage.getItem(SAVE_KEY)).not.toBeNull()
  })

  it('writes when forced even if clean', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const storage = new MemoryStorage()
    const saves = createSaveTracker(storage)

    expect(saves.save(state, { force: true })).toBe(true)
    expect(storage.getItem(SAVE_KEY)).not.toBeNull()
  })

  it('stays dirty when the write fails', () => {
    const categories = makeCategories(1, 2)
    const state = createGame({ categories, seed: 1 })
    const failing: SaveStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }
    const saves = createSaveTracker(failing)

    saves.markDirty()
    expect(saves.save(state)).toBe(false)
    expect(saves.isDirty()).toBe(true)
  })
})
