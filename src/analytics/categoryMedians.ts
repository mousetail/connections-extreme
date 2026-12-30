import { analyticsBaseUrl } from './analytics.ts'

/** Path of the public median-completion endpoint on the shared backend. */
export const CATEGORY_MEDIANS_PATH = '/20x20-stats/category-medians'

/** How long to wait for the median timeline before giving up. */
export const CATEGORY_MEDIANS_TIMEOUT_MS = 8000

export interface CategoryMedian {
  /** Selection-bias-adjusted median merge attempts for this category. */
  medianMerges: number
  /** Number of distinct players who completed this category. */
  completedPlayers: number
  /** Number of distinct eligible players included in the adjusted sample. */
  sampleSize: number
}

export type CategoryMedians = Record<string, CategoryMedian>

/** The median timeline endpoint for the current host. */
export function categoryMediansEndpoint(
  location: { hostname: string } | undefined = globalThis.location,
): string {
  return `${analyticsBaseUrl(location)}${CATEGORY_MEDIANS_PATH}`
}

export interface FetchCategoryMediansOptions {
  fetchImpl?: typeof fetch
  endpoint?: string
  timeoutMs?: number
}

/**
 * Parse the median timeline response. Returns `null` when the body is not the
 * expected shape; individual malformed category entries are skipped.
 */
export function parseCategoryMedians(value: unknown): CategoryMedians | null {
  if (!isRecord(value) || !isRecord(value.categories)) return null

  const medians: CategoryMedians = {}
  for (const [categoryId, raw] of Object.entries(value.categories)) {
    if (categoryId === '' || !isRecord(raw)) continue

    const medianMerges = raw.medianMerges
    if (
      typeof medianMerges !== 'number' ||
      !Number.isFinite(medianMerges) ||
      medianMerges < 0
    ) {
      continue
    }

    const completedPlayers = raw.completedPlayers
    const sampleSize = raw.sampleSize
    if (
      !isNonNegativeInteger(completedPlayers) ||
      !isNonNegativeInteger(sampleSize)
    ) {
      continue
    }

    medians[categoryId] = {
      medianMerges: Math.round(medianMerges),
      completedPlayers,
      sampleSize,
    }
  }

  return medians
}

/**
 * Fetch median category completion merge counts. Best-effort: any network,
 * timeout, or parsing failure returns `null` so the win screen can fall back to
 * showing only the player's own timeline.
 */
export async function fetchCategoryMedians(
  options: FetchCategoryMediansOptions = {},
): Promise<CategoryMedians | null> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const endpoint = options.endpoint ?? categoryMediansEndpoint()
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? CATEGORY_MEDIANS_TIMEOUT_MS,
  )

  try {
    const response = await fetchImpl(endpoint, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return null
    return parseCategoryMedians(await response.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
