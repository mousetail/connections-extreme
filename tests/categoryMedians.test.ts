import { describe, expect, it, vi } from 'vitest'
import {
  CATEGORY_MEDIANS_PATH,
  categoryMediansEndpoint,
  fetchCategoryMedians,
  parseCategoryMedians,
} from '../src/analytics/categoryMedians.ts'
import { mockFetch } from './helpers/index.ts'

describe('categoryMediansEndpoint', () => {
  it('uses localhost during development', () => {
    expect(categoryMediansEndpoint({ hostname: 'localhost' })).toBe(
      `http://localhost:8080${CATEGORY_MEDIANS_PATH}`,
    )
  })

  it('uses production elsewhere', () => {
    expect(categoryMediansEndpoint({ hostname: 'mousetail.github.io' })).toBe(
      `https://fractal-hash-backend.mousetail.nl${CATEGORY_MEDIANS_PATH}`,
    )
  })
})

describe('parseCategoryMedians', () => {
  it('parses valid category medians', () => {
    expect(
      parseCategoryMedians({
        categories: {
          animals: { medianMerges: 123.4, completedPlayers: 8, sampleSize: 12 },
          food: { medianMerges: 0, completedPlayers: 0, sampleSize: 0 },
        },
      }),
    ).toEqual({
      animals: { medianMerges: 123, completedPlayers: 8, sampleSize: 12 },
      food: { medianMerges: 0, completedPlayers: 0, sampleSize: 0 },
    })
  })

  it('skips malformed entries and rejects bad bodies', () => {
    expect(parseCategoryMedians({ categories: 'nope' })).toBeNull()
    expect(
      parseCategoryMedians({
        categories: {
          good: { medianMerges: 10, completedPlayers: 1, sampleSize: 2 },
          negative: { medianMerges: -1, completedPlayers: 1, sampleSize: 2 },
          missing: { completedPlayers: 1, sampleSize: 2 },
          badCompleted: {
            medianMerges: 5,
            completedPlayers: -1,
            sampleSize: 2,
          },
          badSample: { medianMerges: 5, completedPlayers: 1, sampleSize: 1.5 },
        },
      }),
    ).toEqual({
      good: { medianMerges: 10, completedPlayers: 1, sampleSize: 2 },
    })
  })
})

describe('fetchCategoryMedians', () => {
  it('returns the parsed medians', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          categories: {
            animals: { medianMerges: 60, completedPlayers: 5, sampleSize: 8 },
          },
        }),
        { status: 200 },
      ),
    )

    await expect(
      fetchCategoryMedians({ fetchImpl: mockFetch(fetchMock), endpoint: '/medians' }),
    ).resolves.toEqual({
      animals: { medianMerges: 60, completedPlayers: 5, sampleSize: 8 },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/medians',
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('returns null on an HTTP error or network failure', async () => {
    const notFound = vi.fn().mockResolvedValue(new Response('nope', { status: 404 }))
    await expect(
      fetchCategoryMedians({ fetchImpl: mockFetch(notFound), endpoint: '/medians' }),
    ).resolves.toBeNull()

    const offline = vi.fn().mockRejectedValue(new Error('offline'))
    await expect(
      fetchCategoryMedians({ fetchImpl: mockFetch(offline), endpoint: '/medians' }),
    ).resolves.toBeNull()
  })
})
