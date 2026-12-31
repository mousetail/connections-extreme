import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMMIT_HASH_PATH,
  fetchDeployedCommit,
  startUpdateChecker,
  UPDATE_CHECK_INTERVAL_MS,
} from '../src/update/updateCheck.ts'
import { mockFetch } from './helpers/index.ts'

const OLD_COMMIT = 'a'.repeat(40)
const NEW_COMMIT = 'b'.repeat(40)

/** A fetch stub that always answers with `body` and `status`. */
function respondWith(body: string, status = 200): typeof fetch {
  return mockFetch(vi.fn().mockResolvedValue(new Response(body, { status })))
}

describe('fetchDeployedCommit', () => {
  it('returns the trimmed commit from the marker', async () => {
    const fetchMock = respondWith(`${NEW_COMMIT}\n`)
    await expect(fetchDeployedCommit(fetchMock, '/.commit-hash')).resolves.toBe(
      NEW_COMMIT,
    )
  })

  it('requests the marker without caching', async () => {
    const fetchMock = respondWith(NEW_COMMIT)
    await fetchDeployedCommit(fetchMock, '/.commit-hash')

    expect(fetchMock).toHaveBeenCalledWith('/.commit-hash', { cache: 'no-store' })
  })

  it('returns null when the marker is missing', async () => {
    const fetchMock = respondWith('not found', 404)
    await expect(fetchDeployedCommit(fetchMock, '/.commit-hash')).resolves.toBeNull()
  })

  it('returns null when the marker is empty', async () => {
    const fetchMock = respondWith('   \n')
    await expect(fetchDeployedCommit(fetchMock, '/.commit-hash')).resolves.toBeNull()
  })

  it('returns null when the response is not a commit', async () => {
    // Vite's dev and preview servers answer a missing file with the app shell.
    const fetchMock = respondWith('<!doctype html><html></html>')
    await expect(fetchDeployedCommit(fetchMock, '/.commit-hash')).resolves.toBeNull()
  })

  it('returns null when the request fails', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'))
    await expect(
      fetchDeployedCommit(mockFetch(fetchMock), '/.commit-hash'),
    ).resolves.toBeNull()
  })
})

describe('startUpdateChecker', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports an update when the deployed commit differs', async () => {
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: respondWith(NEW_COMMIT),
      intervalMs: 0,
      onOutdated,
    })

    await expect(checker.check()).resolves.toBe(true)
    expect(onOutdated).toHaveBeenCalledTimes(1)
  })

  it('stays quiet when the deployed commit matches', async () => {
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: respondWith(OLD_COMMIT),
      intervalMs: 0,
      onOutdated,
    })

    await expect(checker.check()).resolves.toBe(false)
    expect(onOutdated).not.toHaveBeenCalled()
  })

  it('ignores a local build marked dirty', async () => {
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: `${OLD_COMMIT}-dirty`,
      fetchImpl: respondWith(OLD_COMMIT),
      intervalMs: 0,
      onOutdated,
    })

    await expect(checker.check()).resolves.toBe(false)
    expect(onOutdated).not.toHaveBeenCalled()
  })

  it('does nothing when this build has no known commit', async () => {
    const fetchMock = respondWith(NEW_COMMIT)
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: 'unknown',
      fetchImpl: fetchMock,
      intervalMs: 0,
      onOutdated,
    })

    await expect(checker.check()).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onOutdated).not.toHaveBeenCalled()
  })

  it('does nothing when the marker cannot be read', async () => {
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: respondWith('', 404),
      intervalMs: 0,
      onOutdated,
    })

    await expect(checker.check()).resolves.toBe(false)
    expect(onOutdated).not.toHaveBeenCalled()
  })

  it('reports an update at most once', async () => {
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: respondWith(NEW_COMMIT),
      intervalMs: 0,
      onOutdated,
    })

    await checker.check()
    await checker.check()
    await checker.check()

    expect(onOutdated).toHaveBeenCalledTimes(1)
  })

  it('polls on the interval and stops when asked', async () => {
    vi.useFakeTimers()
    const fetchMock = respondWith(NEW_COMMIT)
    const onOutdated = vi.fn()
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: fetchMock,
      onOutdated,
    })

    expect(fetchMock).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(onOutdated).toHaveBeenCalledTimes(1)

    checker.stop()
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL_MS * 3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('defaults the marker path to the deployed commit file', async () => {
    const fetchMock = respondWith(NEW_COMMIT)
    const checker = startUpdateChecker({
      currentCommit: OLD_COMMIT,
      fetchImpl: fetchMock,
      intervalMs: 0,
    })

    await checker.check()
    expect(fetchMock).toHaveBeenCalledWith(COMMIT_HASH_PATH, { cache: 'no-store' })
  })
})
