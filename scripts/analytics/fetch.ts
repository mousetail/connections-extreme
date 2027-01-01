import {
  decompressPings,
  isCompressedMergeNode,
  type CompressedMergeNode,
} from '../../src/analytics/mergeCompression.ts'
import { ANALYTICS_PATH, PRODUCTION_BASE_URL } from '../../src/analytics/endpoint.ts'
import type { MistakePair } from '../../src/analytics/types.ts'
import { mistakePair, toNumber } from '../../src/analytics/parse.ts'
import { isRecord } from '../../src/util/guards.ts'
import type { Ping } from './types.ts'

const MAX_LIMIT = 500

export interface FetchPingsOptions {
  token: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  /** Page size, clamped to 1–500. Defaults to 500. */
  limit?: number
  onPage?: (info: { received: number }) => void
}

interface StatsPage {
  pings: RawPing[]
  hasMore: boolean
  nextCursor: string | null
}

/**
 * A ping as parsed from the backend, before its merges are decompressed.
 *
 * The merges may be compressed against a previous ping, so they can contain
 * references (numbers) that `decompressPings` resolves. Each ping carries the
 * `cursor` the backend stored it at, and a compressed ping names its base with
 * `mergeBaseCursor`, so the references resolve against the exact base ping.
 */
type RawPing = Omit<Ping, 'merges'> & { merges: CompressedMergeNode[][] }

function isMergeGroup(value: unknown): value is CompressedMergeNode[] {
  return Array.isArray(value) && value.every(isCompressedMergeNode)
}

function parseCategoryNames(
  value: unknown,
): Record<string, string | string[]> {
  if (!isRecord(value)) return {}

  const result: Record<string, string | string[]> = {}
  for (const [categoryId, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim()
      if (trimmed !== '') result[categoryId] = trimmed
    } else if (Array.isArray(entry)) {
      result[categoryId] = entry
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item !== '')
    }
  }
  return result
}

function parsePing(value: unknown): RawPing | null {
  if (!isRecord(value)) return null

  const playerId = typeof value.playerId === 'string' ? value.playerId : ''
  if (playerId === '') return null

  const recentSearches = Array.isArray(value.recentSearches)
    ? value.recentSearches.filter((term): term is string => typeof term === 'string')
    : []

  const merges = Array.isArray(value.merges)
    ? value.merges.filter(isMergeGroup)
    : []

  const rawMistakes = value.recentMistakes
  const reportsMistakes = Array.isArray(rawMistakes)
  const recentMistakes = Array.isArray(rawMistakes)
    ? rawMistakes
        .map(mistakePair)
        .filter((pair): pair is MistakePair => pair !== null)
    : []

  return {
    playerId,
    mistakes: toNumber(value.mistakes),
    dragsWithoutMerge: toNumber(value.dragsWithoutMerge),
    searches: toNumber(value.searches),
    partialSearches: toNumber(value.partialSearches),
    customCategoryNames: toNumber(value.customCategoryNames),
    centerUses: toNumber(value.centerUses),
    shuffleUses: toNumber(value.shuffleUses),
    duckduckgoLookups: toNumber(value.duckduckgoLookups),
    wikipediaLookups: toNumber(value.wikipediaLookups),
    colorChanges: toNumber(value.colorChanges),
    categoryNames: parseCategoryNames(value.categoryNames),
    recentSearches,
    recentMistakes,
    merges,
    reportsMistakes,
    receivedAt: typeof value.receivedAt === 'string' ? value.receivedAt : '',
    gitCommit: typeof value.gitCommit === 'string' ? value.gitCommit : undefined,
    cursor: typeof value.cursor === 'string' ? value.cursor : undefined,
    mergeBaseCursor:
      typeof value.mergeBaseCursor === 'string'
        ? value.mergeBaseCursor
        : undefined,
  }
}

function parsePage(data: unknown): StatsPage {
  if (!isRecord(data)) {
    throw new Error('Unexpected response: expected a JSON object.')
  }

  if (!Array.isArray(data.pings)) {
    throw new Error('Unexpected response: "pings" is not an array.')
  }

  const pings: RawPing[] = []
  for (const raw of data.pings) {
    const ping = parsePing(raw)
    if (ping !== null) pings.push(ping)
  }

  return {
    pings,
    hasMore: Boolean(data.has_more),
    nextCursor: typeof data.next_cursor === 'string' ? data.next_cursor : null,
  }
}

/**
 * Fetch every gameplay ping from the analytics backend, following the cursor
 * until `has_more` is false.
 */
export async function fetchAllPings(options: FetchPingsOptions): Promise<Ping[]> {
  const baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, '')
  const fetchImpl = options.fetchImpl ?? fetch
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? MAX_LIMIT), 1), MAX_LIMIT)

  const pings: RawPing[] = []
  let cursor: string | null = null

  for (;;) {
    const url = new URL(`${baseUrl}${ANALYTICS_PATH}`)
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

  return decompressPings(pings)
}
