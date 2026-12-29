import type { MistakePair } from '../../src/analytics/types.ts'
import { isMergeNode } from '../../src/game/mergeTree.ts'
import type { MergeNode } from '../../src/game/types.ts'
import type { Ping } from './types.ts'

export const DEFAULT_BASE_URL = 'https://fractal-hash-backend.mousetail.nl'
export const STATS_PATH = '/20x20-stats'
export const MAX_LIMIT = 500

export interface FetchPingsOptions {
  token: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  /** Page size, clamped to 1–500. Defaults to 500. */
  limit?: number
  onPage?: (info: { received: number }) => void
}

interface StatsPage {
  pings: Ping[]
  hasMore: boolean
  nextCursor: string | null
}

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function isMergeGroup(value: unknown): value is MergeNode[] {
  return Array.isArray(value) && value.every(isMergeNode)
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

function parseMistakePair(value: unknown): MistakePair | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>

  return {
    draggedCategory:
      typeof record.draggedCategory === 'string' ? record.draggedCategory : '',
    targetCategory:
      typeof record.targetCategory === 'string' ? record.targetCategory : '',
    draggedWords: stringList(record.draggedWords),
    targetWords: stringList(record.targetWords),
  }
}

function parsePing(value: unknown): Ping | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>

  const playerId = typeof record.playerId === 'string' ? record.playerId : ''
  if (playerId === '') return null

  const recentSearches = Array.isArray(record.recentSearches)
    ? record.recentSearches.filter((term): term is string => typeof term === 'string')
    : []

  const merges = Array.isArray(record.merges)
    ? record.merges.filter(isMergeGroup)
    : []

  const rawMistakes = record.recentMistakes
  const reportsMistakes = Array.isArray(rawMistakes)
  const recentMistakes = Array.isArray(rawMistakes)
    ? rawMistakes
        .map(parseMistakePair)
        .filter((pair): pair is MistakePair => pair !== null)
    : []

  return {
    playerId,
    mistakes: toNumber(record.mistakes),
    dragsWithoutMerge: toNumber(record.dragsWithoutMerge),
    searches: toNumber(record.searches),
    partialSearches: toNumber(record.partialSearches),
    customCategoryNames: toNumber(record.customCategoryNames),
    centerUses: toNumber(record.centerUses),
    shuffleUses: toNumber(record.shuffleUses),
    duckduckgoLookups: toNumber(record.duckduckgoLookups),
    wikipediaLookups: toNumber(record.wikipediaLookups),
    colorChanges: toNumber(record.colorChanges),
    recentSearches,
    recentMistakes,
    merges,
    reportsMistakes,
    receivedAt: typeof record.receivedAt === 'string' ? record.receivedAt : '',
    gitCommit: typeof record.gitCommit === 'string' ? record.gitCommit : undefined,
  }
}

function parsePage(data: unknown): StatsPage {
  if (typeof data !== 'object' || data === null) {
    throw new Error('Unexpected response: expected a JSON object.')
  }
  const record = data as Record<string, unknown>

  if (!Array.isArray(record.pings)) {
    throw new Error('Unexpected response: "pings" is not an array.')
  }

  const pings: Ping[] = []
  for (const raw of record.pings) {
    const ping = parsePing(raw)
    if (ping !== null) pings.push(ping)
  }

  return {
    pings,
    hasMore: record.has_more === true,
    nextCursor: typeof record.next_cursor === 'string' ? record.next_cursor : null,
  }
}

/**
 * Fetch every gameplay ping from the analytics backend, following the cursor
 * until `has_more` is false.
 */
export async function fetchAllPings(options: FetchPingsOptions): Promise<Ping[]> {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const fetchImpl = options.fetchImpl ?? fetch
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? MAX_LIMIT), 1), MAX_LIMIT)

  const pings: Ping[] = []
  let cursor: string | null = null

  for (;;) {
    const url = new URL(`${baseUrl}${STATS_PATH}`)
    url.searchParams.set('limit', String(limit))
    if (cursor !== null) url.searchParams.set('cursor', cursor)

    const response = await fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${options.token}` },
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      const detail = body.trim() === '' ? '' : `: ${body.trim()}`
      throw new Error(
        `Request to ${url.pathname} failed (${response.status} ${response.statusText})${detail}`,
      )
    }

    const page = parsePage(await response.json())
    pings.push(...page.pings)
    options.onPage?.({ received: pings.length })

    if (!page.hasMore) break
    if (page.nextCursor === null || page.nextCursor === cursor) break
    cursor = page.nextCursor
  }

  return pings
}
