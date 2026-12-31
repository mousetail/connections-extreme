import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadCategories } from '../src/data/load.ts'
import { parseCategories, type CategoriesFile } from '../src/data/schema.ts'
import {
  MIN_ENABLED_CATEGORIES,
  normalizeItem,
  REQUIRED_ITEMS_PER_CATEGORY,
  validateCategories,
} from '../src/data/validate.ts'
import { must } from './support.ts'

const realConfig = parseCategories(
  readFileSync(new URL('../src/data/categories.yaml', import.meta.url), 'utf8'),
)

function makeCategory(
  id: string,
  items: string[],
  enabled = true,
): CategoriesFile['categories'][number] {
  return { id, name: id, enabled, items }
}

function makeFile(
  categories: CategoriesFile['categories'],
): CategoriesFile {
  return { categories }
}

function categoryAt(file: CategoriesFile, index: number) {
  return must(file.categories[index])
}

function itemAt(items: string[], index: number): string {
  return must(items[index])
}

function validFile(): CategoriesFile {
  return makeFile(
    Array.from({ length: 20 }, (_, categoryIndex) =>
      makeCategory(
        `category-${categoryIndex}`,
        Array.from(
          { length: 20 },
          (_, itemIndex) => `item-${categoryIndex}-${itemIndex}`,
        ),
      ),
    ),
  )
}

function codes(file: CategoriesFile): string[] {
  return validateCategories(file).issues.map((issue) => issue.code)
}

describe('real categories.yaml', () => {
  it('parses into a categories array', () => {
    expect(Array.isArray(realConfig.categories)).toBe(true)
    expect(realConfig.categories.length).toBeGreaterThan(0)
  })

  it('validates the shipped config without issues', () => {
    const result = validateCategories(realConfig)

    // The shipped config must be valid. Category *content* is curated
    // separately (and enforced by `npm run validate:categories`), but a config
    // that fails validation is a real bug worth catching here too.
    expect(result.ok).toBe(true)
    expect(result.issues).toEqual([])
    expect(result.enabledCount).toBeGreaterThanOrEqual(MIN_ENABLED_CATEGORIES)
    expect(result.enabledItemCount).toBe(
      result.enabledCount * REQUIRED_ITEMS_PER_CATEGORY,
    )
  })
})

describe('loadCategories', () => {
  it('loads the bundled YAML through the Vite raw import', () => {
    const file = loadCategories()

    expect(Array.isArray(file.categories)).toBe(true)
    expect(file.categories.length).toBeGreaterThan(0)
  })
})

describe('validateCategories', () => {
  it('accepts a valid file', () => {
    expect(validateCategories(validFile()).ok).toBe(true)
  })

  it('rejects fewer than the minimum number of enabled categories', () => {
    const file = validFile()
    categoryAt(file, 0).enabled = false

    expect(codes(file)).toContain('enabled-count')
  })

  it('accepts more than the minimum number of enabled categories', () => {
    const file = validFile()
    file.categories.push(
      makeCategory(
        'extra',
        Array.from({ length: 20 }, (_, itemIndex) => `extra-item-${itemIndex}`),
      ),
    )

    expect(validateCategories(file).ok).toBe(true)
  })

  it('rejects an enabled category with the wrong item count', () => {
    const file = validFile()
    categoryAt(file, 0).items.pop()

    expect(codes(file)).toContain('item-count')
  })

  it('rejects duplicate items within a category', () => {
    const file = validFile()
    categoryAt(file, 0).items[1] = itemAt(categoryAt(file, 0).items, 0)

    expect(codes(file)).toContain('item-duplicate')
  })

  it('rejects overlapping items across enabled categories', () => {
    const file = validFile()
    categoryAt(file, 1).items[0] = itemAt(categoryAt(file, 0).items, 0)

    expect(codes(file)).toContain('item-overlap')
  })

  it('normalizes case and whitespace when checking overlap', () => {
    const file = validFile()
    categoryAt(file, 1).items[0] =
      `  ${itemAt(categoryAt(file, 0).items, 0).toUpperCase()}  `

    expect(codes(file)).toContain('item-overlap')
  })

  it('rejects empty items', () => {
    const file = validFile()
    categoryAt(file, 0).items[0] = '   '

    expect(codes(file)).toContain('item-invalid')
  })

  it('rejects duplicate category ids', () => {
    const file = validFile()
    categoryAt(file, 1).id = categoryAt(file, 0).id

    expect(codes(file)).toContain('category-id-duplicate')
  })

  it('rejects duplicate category names', () => {
    const file = validFile()
    categoryAt(file, 1).name = categoryAt(file, 0).name

    expect(codes(file)).toContain('category-name-duplicate')
  })

  it('does not count disabled categories toward the enabled limit', () => {
    const file = validFile()
    file.categories.push(makeCategory('disabled', [], false))

    expect(validateCategories(file).ok).toBe(true)
  })

  it('reports a missing categories array', () => {
    const result = validateCategories({})

    expect(result.ok).toBe(false)
    expect(result.issues.map((issue) => issue.code)).toContain(
      'categories-missing',
    )
  })
})

describe('normalizeItem', () => {
  it('trims, collapses whitespace, normalizes unicode, and lowercases', () => {
    expect(normalizeItem('  Taj   Mahal  ')).toBe('taj mahal')
    expect(normalizeItem('Tết')).toBe('tết')
  })
})
