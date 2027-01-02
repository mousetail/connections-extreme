import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { PageCache } from './fetch.ts'

/**
 * A page cache backed by one JSON file per page.
 *
 * Files are named by a hash of the cache key, so an opaque cursor never has to
 * be a valid filename. Writes go to a temporary file first, so an interrupted
 * run cannot leave a half-written page behind.
 *
 * The cache is best effort: an unreadable entry is treated as a miss and an
 * unwritable one is ignored, because the next run can always refetch.
 */
export function createFilePageCache(directory: string): PageCache {
  const root = resolve(directory)

  return {
    read(key) {
      try {
        return readFileSync(fileFor(root, key), 'utf8')
      } catch {
        return null
      }
    },
    write(key, body) {
      try {
        mkdirSync(root, { recursive: true })
        const path = fileFor(root, key)
        const temporary = `${path}.tmp`
        writeFileSync(temporary, body)
        renameSync(temporary, path)
      } catch {
        // A cache that cannot be written is not fatal; the next run refetches.
      }
    },
  }
}

function fileFor(root: string, key: string): string {
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 32)
  return join(root, `${hash}.json`)
}
