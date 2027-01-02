import type { CategoryConfig } from '../data/schema.ts'
import { normalizeItem } from '../data/validate.ts'
import { isRecord } from '../util/guards.ts'
import { pruneStaleCompletions } from './completion.ts'
import {
  BASE_BUBBLE_RADIUS,
  INITIAL_SPACING_FACTOR,
  radiusForWordCount,
} from './constants.ts'
import { buildWords } from './createGame.ts'
import {
  countLeaves,
  isMergeNode,
  structureFromWordIds,
  structureLeaves,
} from './mergeTree.ts'
import { getProgress } from './progress.ts'
import type { Bubble, Category, GameState, MergeNode, Word } from './types.ts'

/** Versions this build can read. Version 1 stored word ids; version 2 stores text. */
const SUPPORTED_VERSIONS = new Set([1, 2])

type RestoreResult =
  | { kind: 'ok'; bubble: Bubble }
  | { kind: 'drop' }
  | { kind: 'invalid' }

interface WordIndex {
  byCategory: Map<string, Map<string, Word>>
  byText: Map<string, Word>
}

/**
 * Restore a parsed save, or return `null` when it is not usable.
 *
 * The save is migrated to the current configuration: words are matched by
 * text, removed or renamed items are dropped, and new items are added as
 * single bubbles. A structurally corrupt save is rejected.
 */
export function restoreGame(
  parsed: unknown,
  categories: readonly CategoryConfig[],
): GameState | null {
  if (!isRecord(parsed)) return null
  if (typeof parsed.version !== 'number') return null
  if (!SUPPORTED_VERSIONS.has(parsed.version)) return null
  if (!isFiniteNumber(parsed.savedAt)) return null
  if (!isNonNegativeInteger(parsed.mistakes)) return null
  if (parsed.status !== 'playing' && parsed.status !== 'won') return null
  if (!isFiniteNumber(parsed.startedAt)) return null
  if (!Array.isArray(parsed.bubbles)) return null

  const words = buildWords(categories)
  const enabledCategories: Category[] = categories
    .filter((category) => category.enabled)
    .map(({ id, name }) => ({ id, name }))
  const index = buildWordIndex(words)

  const claimed = new Set<string>()
  const seenBubbles = new Set<string>()
  const bubbles: Bubble[] = []

  for (const rawBubble of parsed.bubbles) {
    const result = restoreBubble(rawBubble, words, index, claimed, seenBubbles)
    if (result.kind === 'invalid') return null
    if (result.kind === 'ok') bubbles.push(result.bubble)
  }

  // Nothing could be restored: treat the save as absent so the caller starts a
  // fresh board instead of an empty one.
  if (bubbles.length === 0) return null

  const added = addMissingWords(words, claimed, seenBubbles)
  placeNewBubbles(added, bubbles)
  bubbles.push(...added)

  const state: GameState = {
    bubbles,
    words,
    mistakes: parsed.mistakes,
    enabledCategories,
    status: parsed.status,
    startedAt: parsed.startedAt,
    categoryCompletionMerges: restoreCompletionMerges(
      parsed.categoryCompletionMerges,
    ),
  }

  // New words can break a completed category apart again. Forget the
  // completions they invalidated so finishing those categories a second time is
  // recorded (and pinged) as a new completion, and drop a won save back to
  // playing so the win screen appears again once the new words are finished.
  pruneStaleCompletions(state)
  if (state.status === 'won' && !getProgress(state).complete) {
    state.status = 'playing'
  }

  return state
}

/**
 * Restore category completion merge counts, ignoring malformed entries.
 *
 * This metadata only powers the win screen, so a bad value must never reject
 * an otherwise valid save. Saves made before this field existed start empty.
 */
function restoreCompletionMerges(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {}

  const merges: Record<string, number> = {}
  for (const [categoryId, count] of Object.entries(value)) {
    if (categoryId === '') continue
    if (typeof count !== 'number') continue
    if (!Number.isInteger(count) || count < 0) continue
    merges[categoryId] = count
  }
  return merges
}

function restoreBubble(
  raw: unknown,
  words: ReadonlyMap<string, Word>,
  index: WordIndex,
  claimed: Set<string>,
  seenBubbles: Set<string>,
): RestoreResult {
  if (!isRecord(raw)) return { kind: 'invalid' }
  if (typeof raw.id !== 'string' || raw.id === '') return { kind: 'invalid' }
  if (seenBubbles.has(raw.id)) return { kind: 'invalid' }
  if (typeof raw.categoryId !== 'string') return { kind: 'invalid' }
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
    return { kind: 'invalid' }
  }
  if (raw.label !== null && typeof raw.label !== 'string') {
    return { kind: 'invalid' }
  }
  if (raw.hue !== null && !isFiniteNumber(raw.hue)) {
    return { kind: 'invalid' }
  }
  if (typeof raw.revealed !== 'boolean') return { kind: 'invalid' }

  const savedTexts = readSavedTexts(raw, words)
  if (savedTexts === null) return { kind: 'invalid' }
  if (savedTexts.length === 0) return { kind: 'drop' }

  const resolved: Word[] = []
  for (const text of savedTexts) {
    const word = resolveWord(text, raw.categoryId, index)
    if (word === undefined) continue
    if (resolved.some((existing) => existing.id === word.id)) continue
    resolved.push(word)
  }

  const firstWord = resolved[0]
  if (firstWord === undefined) return { kind: 'drop' }

  // A bubble must not mix categories. Keep the first word's category and let
  // any stray words reappear as new single bubbles.
  const categoryId = firstWord.categoryId
  const wordIds: string[] = []

  for (const word of resolved) {
    if (word.categoryId !== categoryId) continue
    if (claimed.has(word.id)) continue
    claimed.add(word.id)
    wordIds.push(word.id)
  }

  if (wordIds.length === 0) return { kind: 'drop' }

  seenBubbles.add(raw.id)

  const isGroup = wordIds.length >= 2
  const structure = restoreStructure(raw.structure, wordIds, words)

  return {
    kind: 'ok',
    bubble: {
      id: raw.id,
      categoryId,
      wordIds,
      position: { x: raw.x, y: raw.y },
      radius: radiusForWordCount(wordIds.length),
      label: isGroup ? raw.label : null,
      hue: isGroup ? raw.hue : null,
      hueManual: isGroup && raw.hueManual === true,
      revealed: raw.revealed,
      structure,
    },
  }
}

/**
 * Read a bubble's words as item text.
 *
 * Version 2 saves store text directly. Version 1 saves store word ids, but also
 * keep the merge structure as item text; when that structure is present and
 * consistent it is used to recover the original text, so a renamed item is
 * treated as removed instead of silently keeping its replacement. Otherwise the
 * ids are resolved against the current configuration (a best-effort mapping
 * when items have moved). Returns `null` when the field is malformed.
 */
function readSavedTexts(
  raw: Record<string, unknown>,
  words: ReadonlyMap<string, Word>,
): string[] | null {
  if (Array.isArray(raw.words)) {
    if (!raw.words.every((value) => typeof value === 'string')) return null
    return raw.words as string[]
  }

  if (Array.isArray(raw.wordIds)) {
    if (!raw.wordIds.every((value) => typeof value === 'string')) return null
    const wordIds = raw.wordIds as string[]

    if (
      isMergeNode(raw.structure) &&
      countLeaves(raw.structure) === wordIds.length
    ) {
      return structureLeaves(raw.structure)
    }

    const texts: string[] = []
    for (const wordId of wordIds) {
      const word = words.get(wordId)
      if (word !== undefined) texts.push(word.text)
    }
    return texts
  }

  return null
}

function buildWordIndex(words: ReadonlyMap<string, Word>): WordIndex {
  const byCategory = new Map<string, Map<string, Word>>()
  const byText = new Map<string, Word>()

  for (const word of words.values()) {
    const key = normalizeItem(word.text)
    byText.set(key, word)

    const local = byCategory.get(word.categoryId) ?? new Map<string, Word>()
    local.set(key, word)
    byCategory.set(word.categoryId, local)
  }

  return { byCategory, byText }
}

/**
 * Resolve a saved item text to a current word.
 *
 * Tries the bubble's category first, then any enabled category. The global
 * fallback handles a category id change without misassigning a word that still
 * exists under its original name.
 */
function resolveWord(
  text: string,
  categoryId: string,
  index: WordIndex,
): Word | undefined {
  const key = normalizeItem(text)

  const local = index.byCategory.get(categoryId)?.get(key)
  if (local !== undefined) return local

  return index.byText.get(key)
}

/**
 * Restore a saved merge structure, falling back to a flat one.
 *
 * The structure is only used for analytics, so a missing or inconsistent value
 * must never reject an otherwise valid save. It is accepted only when its
 * leaves exactly match this bubble's words.
 */
function restoreStructure(
  raw: unknown,
  wordIds: readonly string[],
  words: ReadonlyMap<string, Word>,
): MergeNode {
  const fallback = structureFromWordIds(wordIds, words)
  if (!isMergeNode(raw)) return fallback
  if (countLeaves(raw) !== wordIds.length) return fallback

  const leaves = structureLeaves(raw).map(normalizeItem).sort()
  const expected = wordIds
    .map((wordId) => normalizeItem(words.get(wordId)?.text ?? wordId))
    .sort()

  if (
    leaves.length !== expected.length ||
    leaves.some((leaf, position) => leaf !== expected[position])
  ) {
    return fallback
  }

  return raw
}

/** Create a single bubble for every configured word the save did not cover. */
function addMissingWords(
  words: ReadonlyMap<string, Word>,
  claimed: ReadonlySet<string>,
  seenBubbles: Set<string>,
): Bubble[] {
  const added: Bubble[] = []

  for (const word of words.values()) {
    if (claimed.has(word.id)) continue

    added.push({
      id: uniqueBubbleId(`bubble-${word.id}`, seenBubbles),
      categoryId: word.categoryId,
      wordIds: [word.id],
      position: { x: 0, y: 0 },
      radius: radiusForWordCount(1),
      label: null,
      hue: null,
      hueManual: false,
      revealed: false,
      structure: word.text,
    })
  }

  return added
}

function uniqueBubbleId(base: string, seen: Set<string>): string {
  if (!seen.has(base)) {
    seen.add(base)
    return base
  }

  let counter = 2
  while (seen.has(`${base}-${counter}`)) counter += 1

  const id = `${base}-${counter}`
  seen.add(id)
  return id
}

/**
 * Scatter newly added bubbles randomly through the restored board.
 *
 * New items are mixed into the existing cluster instead of being parked in a
 * separate block, so a whole new category does not stand out as "the new
 * ones". Each bubble is placed at a uniformly random point inside the board's
 * footprint; the physics solver computes good spacing from any initial
 * condition, including overlaps.
 */
function placeNewBubbles(
  added: Bubble[],
  existing: readonly Bubble[],
  random: () => number = Math.random,
): void {
  if (added.length === 0) return

  const spacing = BASE_BUBBLE_RADIUS * INITIAL_SPACING_FACTOR

  let centerX = 0
  let centerY = 0
  let halfWidth = spacing
  let halfHeight = spacing

  if (existing.length > 0) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity

    for (const bubble of existing) {
      minX = Math.min(minX, bubble.position.x)
      maxX = Math.max(maxX, bubble.position.x)
      minY = Math.min(minY, bubble.position.y)
      maxY = Math.max(maxY, bubble.position.y)
    }

    centerX = (minX + maxX) / 2
    centerY = (minY + maxY) / 2
    halfWidth = Math.max((maxX - minX) / 2, spacing)
    halfHeight = Math.max((maxY - minY) / 2, spacing)
  }

  for (const bubble of added) {
    // Uniform point inside an ellipse matching the board's footprint.
    const angle = random() * Math.PI * 2
    const radius = Math.sqrt(random())
    bubble.position = {
      x: centerX + Math.cos(angle) * radius * halfWidth,
      y: centerY + Math.sin(angle) * radius * halfHeight,
    }
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
