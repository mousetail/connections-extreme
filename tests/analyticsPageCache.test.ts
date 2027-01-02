import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFilePageCache } from '../scripts/analytics/pageCache.ts'

describe('createFilePageCache', () => {
  const directories: string[] = []

  function cacheDirectory(): string {
    const directory = mkdtempSync(join(tmpdir(), '20x20-cache-'))
    directories.push(directory)
    return directory
  }

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('round-trips a page body', () => {
    const cache = createFilePageCache(cacheDirectory())
    cache.write('key', '{"pings":[]}')
    expect(cache.read('key')).toBe('{"pings":[]}')
  })

  it('returns null for a missing key', () => {
    const cache = createFilePageCache(cacheDirectory())
    expect(cache.read('missing')).toBeNull()
  })

  it('creates the directory on first write', () => {
    const cache = createFilePageCache(join(cacheDirectory(), 'nested', 'cache'))
    cache.write('key', 'body')
    expect(cache.read('key')).toBe('body')
  })

  it('hashes the key so an opaque cursor is a safe filename', () => {
    const directory = cacheDirectory()
    const cache = createFilePageCache(directory)
    const key = 'https://example.test\u0000500\u0000../../etc/passwd'

    cache.write(key, 'body')

    expect(readdirSync(directory)).toHaveLength(1)
    expect(cache.read(key)).toBe('body')
  })

  it('overwrites an existing entry', () => {
    const cache = createFilePageCache(cacheDirectory())
    cache.write('key', 'first')
    cache.write('key', 'second')
    expect(cache.read('key')).toBe('second')
  })
})
