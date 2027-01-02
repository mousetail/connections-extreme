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

/**
 * A store for complete ping pages, so repeated runs do not refetch them.
 *
 * Pages are identified by the request that produced them (base URL, page size,
 * and cursor). Only pages that are full *and* followed by more are stored: the
 * last page is the tail of the log, so it grows as new pings arrive and caching
 * it would hide them.
 */
export interface PageCache {
  /** The stored page body for `key`, or `null` when it is absent or unreadable. */
  read(key: string): string | null
  /** Store the page body for `key`. Best effort: failures are ignored. */
  write(key: string, body: string): void
}

export interface FetchPingsOptions {
  token: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  /** Page size, clamped to 1–500. Defaults to 500. */
  limit?: number
  onPage?: (info: { received: number; cached: boolean }) => void
  /** Cache for complete pages. Omit to always fetch. */
  cache?: PageCache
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
 *
 * When a `cache` is given, complete pages are read from it instead of being
 * fetched again, so a repeated run only downloads the pages that changed.
 */
export async function fetchAllPings(options: FetchPingsOptions): Promise<Ping[]> {
  const baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, '')
  const fetchImpl = options.fetchImpl ?? fetch
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? MAX_LIMIT), 1), MAX_LIMIT)
  const cache = options.cache

  const pings: RawPing[] = []
  let cursor: string | null = null

  for (;;) {
    const key = cacheKey(baseUrl, limit, cursor)
    let page = readCachedPage(cache, key, limit)
    const cached = page !== null

    if (page === null) {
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

      const text = await response.text()
      const body: unknown = JSON.parse(text)
      page = parsePage(body)
      // Only a full page that is followed by more is immutable. A full page with
      // `has_more: false` is the tail of the log: it gains pings later, so
      // caching it would hide them.
      if (cache !== undefined && page.pings.length === limit && page.hasMore) {
        cache.write(key, text)
      }
    }

    pings.push(...page.pings)
    options.onPage?.({ received: pings.length, cached })

    if (!page.hasMore) break
    if (page.nextCursor === null || page.nextCursor === cursor) break
    cursor = page.nextCursor
  }

  return decompressPings(pings)
}

/** The cache key for a page: the request that produced it. */
function cacheKey(baseUrl: string, limit: number, cursor: string | null): string {
  return `${baseUrl}\u0000${limit}\u0000${cursor ?? ''}`
}

/**
 * A cached page, or `null` when it is absent, corrupt, or not a full page that
 * is followed by more.
 */
function readCachedPage(
  cache: PageCache | undefined,
  key: string,
  limit: number,
): StatsPage | null {
  if (cache === undefined) return null

  const text = cache.read(key)
  if (text === null) return null

  try {
    const page = parsePage(JSON.parse(text))
    return page.pings.length === limit && page.hasMore ? page : null
  } catch {
    return null
  }
}
