import { isRecord } from '../util/guards.ts'
import type { MistakePair } from './types.ts'

/**
 * Coercion helpers for untrusted JSON: the client's stored stats and the
 * backend's pings are both parsed through these, so they agree on what a valid
 * value looks like.
 */

/** A finite number, or `0` for anything else. */
export function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** The trimmed, non-empty strings in an array, or `[]` for anything else. */
export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []

  const entries: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const trimmed = entry.trim()
    if (trimmed !== '') entries.push(trimmed)
  }
  return entries
}

/** Coerce an untrusted value into a mistake pair, or `null` when it is not one. */
export function mistakePair(value: unknown): MistakePair | null {
  if (!isRecord(value)) return null

  const draggedCategory = stringOrEmpty(value.draggedCategory)
  const targetCategory = stringOrEmpty(value.targetCategory)
  if (draggedCategory === '' && targetCategory === '') return null

  return {
    draggedCategory,
    targetCategory,
    draggedWords: stringArray(value.draggedWords),
    targetWords: stringArray(value.targetWords),
  }
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
