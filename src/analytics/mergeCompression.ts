import type { MergeNode } from '../game/types.ts'

/**
 * A merge node in a compressed ping.
 *
 * A string is a word, an array is a group, and a number is a reference to a
 * top-level group of the player's previous ping. References are *splatted*: the
 * referenced group's elements are inserted in place, so a bare number can stand
 * for a run of words and a one-element list can stand for a nested group.
 */
export type CompressedMergeNode = string | number | CompressedMergeNode[]

/**
 * Compress `merges` against `base`, the top-level groups of the player's
 * previous ping.
 *
 * Groups only ever grow by merging, so a group of the previous ping always
 * still appears in the new board as a contiguous block — either as a prefix of a
 * larger group or nested inside one. A reference therefore only ever needs to
 * name a *top-level* group of the previous ping: reference `0` is `base[0]`, `1`
 * is `base[1]`, and so on. A run of elements that matches a previous group
 * becomes a bare reference (splatted back on read), and an unchanged sub-group
 * becomes a one-element list holding its reference so the nesting survives.
 * Anything else is kept, recursing into sub-groups. The result expands back to
 * `merges` exactly with `decompressMerges`.
 */
export function compressMerges(
  merges: readonly MergeNode[][],
  base: readonly MergeNode[][],
): CompressedMergeNode[][] {
  const index = indexBase(base)
  let maxLength = 0
  for (const group of base) {
    if (group.length > maxLength) maxLength = group.length
  }
  return merges.map((group) => compressGroup(group, index, maxLength))
}

/**
 * Expand a compressed ping back into full merges using `base`, the top-level
 * groups of the player's previous ping. A reference is splatted: its group's
 * elements are inserted in place. A reference outside `base` is invalid data
 * and throws.
 */
export function decompressMerges(
  merges: readonly CompressedMergeNode[][],
  base: readonly MergeNode[][],
): MergeNode[][] {
  return merges.map((group) => expandGroup(group, base))
}

/**
 * Decompress the merges of a list of pings, in order, resolving each ping's
 * references against the ping it was compressed against. Returns the pings with
 * full merges.
 *
 * A ping names its base with `mergeBaseCursor`, the cursor the backend stored
 * that ping at, so the base is picked by cursor rather than by player id: two
 * tabs can share a player id, and "the previous ping by player id" could then
 * belong to the other tab and corrupt the board. A ping without a
 * `mergeBaseCursor` is uncompressed, so it has no base. Invalid data — a
 * `mergeBaseCursor` naming a ping not in `pings`, or a reference outside its
 * base — throws.
 */
export function decompressPings<
  P extends {
    playerId: string
    merges: CompressedMergeNode[][]
    cursor?: string
    mergeBaseCursor?: string
  },
>(pings: readonly P[]): (Omit<P, 'merges'> & { merges: MergeNode[][] })[] {
  const baseByCursor = new Map<string, MergeNode[][]>()
  return pings.map((ping) => {
    let base: MergeNode[][] = []
    if (ping.mergeBaseCursor !== undefined) {
      const found = baseByCursor.get(ping.mergeBaseCursor)
      if (found === undefined) {
        throw new Error(
          `Ping names mergeBaseCursor ${ping.mergeBaseCursor}, which is not among the pings`,
        )
      }
      base = found
    }
    const full = decompressMerges(ping.merges, base)
    if (ping.cursor !== undefined) baseByCursor.set(ping.cursor, full)
    return { ...ping, merges: full }
  })
}

/** Whether `value` is a valid compressed merge node. */
export function isCompressedMergeNode(
  value: unknown,
): value is CompressedMergeNode {
  if (typeof value === 'string' || typeof value === 'number') return true
  if (!Array.isArray(value)) return false
  return value.every(isCompressedMergeNode)
}

function indexBase(base: readonly MergeNode[][]): Map<string, number> {
  const index = new Map<string, number>()
  for (let i = 0; i < base.length; i += 1) {
    const key = JSON.stringify(base[i])
    if (!index.has(key)) index.set(key, i)
  }
  return index
}

function compressGroup(
  group: readonly MergeNode[],
  index: ReadonlyMap<string, number>,
  maxLength: number,
): CompressedMergeNode[] {
  const result: CompressedMergeNode[] = []
  let i = 0
  while (i < group.length) {
    const run = longestRun(group, i, index, maxLength)
    if (run !== null) {
      result.push(run.reference)
      i += run.length
      continue
    }

    const element = group[i]
    if (element === undefined) {
      i += 1
      continue
    }
    if (typeof element === 'string') {
      result.push(element)
    } else {
      const reference = index.get(JSON.stringify(element))
      if (reference === undefined) {
        result.push(compressGroup(element, index, maxLength))
      } else {
        result.push([reference])
      }
    }
    i += 1
  }
  return result
}

/** The longest run starting at `start` that matches a previous group. */
function longestRun(
  group: readonly MergeNode[],
  start: number,
  index: ReadonlyMap<string, number>,
  maxLength: number,
): { reference: number; length: number } | null {
  const limit = Math.min(group.length - start, maxLength)
  for (let length = limit; length >= 1; length -= 1) {
    const run = group.slice(start, start + length)
    const reference = index.get(JSON.stringify(run))
    if (reference !== undefined) return { reference, length }
  }
  return null
}

function expandGroup(
  group: readonly CompressedMergeNode[],
  base: readonly MergeNode[][],
): MergeNode[] {
  const result: MergeNode[] = []
  for (const element of group) {
    if (typeof element === 'number') {
      const referenced = base[element]
      if (referenced === undefined) {
        throw new Error(`Merge reference ${element} is outside the base ping`)
      }
      result.push(...referenced)
    } else if (typeof element === 'string') {
      result.push(element)
    } else {
      result.push(expandGroup(element, base))
    }
  }
  return result
}
