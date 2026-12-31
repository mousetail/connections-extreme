import { isRecord } from '../util/guards.ts'
import type { CategoryConfig } from './schema.ts'

/** Minimum number of enabled categories. More are allowed. */
export const MIN_ENABLED_CATEGORIES = 20
export const REQUIRED_ITEMS_PER_CATEGORY = 20

export type ValidationCode =
  | 'categories-missing'
  | 'category-invalid'
  | 'category-id-missing'
  | 'category-id-duplicate'
  | 'category-name-missing'
  | 'category-name-duplicate'
  | 'category-enabled-invalid'
  | 'category-items-invalid'
  | 'enabled-count'
  | 'item-count'
  | 'item-invalid'
  | 'item-duplicate'
  | 'item-overlap'

export interface ValidationIssue {
  code: ValidationCode
  message: string
  categoryId?: string
  item?: string
}

export interface ValidationResult {
  ok: boolean
  issues: ValidationIssue[]
  /**
   * The normalized categories: ids and names trimmed, non-string items dropped.
   * Only meaningful when `ok` is true.
   */
  categories: CategoryConfig[]
  enabledCount: number
  enabledItemCount: number
}

/**
 * Normalize an item for duplicate/overlap comparisons.
 *
 * Trims, collapses whitespace, applies Unicode NFKC normalization, and
 * lowercases. Punctuation is preserved so distinct names stay distinct.
 */
export function normalizeItem(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function validateCategories(file: unknown): ValidationResult {
  const issues: ValidationIssue[] = []
  const rawCategories = isRecord(file) ? file.categories : undefined

  if (!Array.isArray(rawCategories)) {
    return {
      ok: false,
      issues: [
        {
          code: 'categories-missing',
          message: 'Expected a top-level "categories" array.',
        },
      ],
      categories: [],
      enabledCount: 0,
      enabledItemCount: 0,
    }
  }

  const categories: CategoryConfig[] = []
  const ids = new Map<string, number>()
  const names = new Map<string, number>()

  rawCategories.forEach((raw, index) => {
    if (!isRecord(raw)) {
      issues.push({
        code: 'category-invalid',
        message: `Category #${index + 1} is not an object.`,
      })
      return
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    const enabled = raw.enabled
    const items = raw.items
    const label = id || `#${index + 1}`

    if (!id) {
      issues.push({
        code: 'category-id-missing',
        message: `Category #${index + 1} is missing a non-empty "id".`,
      })
    } else {
      const key = id.toLowerCase()
      const previous = ids.get(key)
      if (previous !== undefined) {
        issues.push({
          code: 'category-id-duplicate',
          message: `Category id "${id}" is used more than once (categories #${previous + 1} and #${index + 1}).`,
          categoryId: id,
        })
      } else {
        ids.set(key, index)
      }
    }

    if (!name) {
      issues.push({
        code: 'category-name-missing',
        message: `Category "${label}" is missing a non-empty "name".`,
        categoryId: id || undefined,
      })
    } else {
      const key = name.toLowerCase()
      const previous = names.get(key)
      if (previous !== undefined) {
        issues.push({
          code: 'category-name-duplicate',
          message: `Category name "${name}" is used more than once (categories #${previous + 1} and #${index + 1}).`,
          categoryId: id || undefined,
        })
      } else {
        names.set(key, index)
      }
    }

    if (typeof enabled !== 'boolean') {
      issues.push({
        code: 'category-enabled-invalid',
        message: `Category "${label}" must have a boolean "enabled" field.`,
        categoryId: id || undefined,
      })
    }

    const normalizedItems: string[] = []
    if (!Array.isArray(items)) {
      issues.push({
        code: 'category-items-invalid',
        message: `Category "${label}" must have an "items" array.`,
        categoryId: id || undefined,
      })
    } else {
      items.forEach((item, itemIndex) => {
        if (typeof item !== 'string') {
          issues.push({
            code: 'item-invalid',
            message: `Category "${label}" item #${itemIndex + 1} is not a string.`,
            categoryId: id || undefined,
          })
        } else {
          normalizedItems.push(item)
        }
      })
    }

    categories.push({
      id,
      name,
      enabled: enabled === true,
      items: normalizedItems,
    })
  })

  const enabledCategories = categories.filter((category) => category.enabled)

  if (enabledCategories.length < MIN_ENABLED_CATEGORIES) {
    issues.push({
      code: 'enabled-count',
      message: `Expected at least ${MIN_ENABLED_CATEGORIES} enabled categories, found ${enabledCategories.length}.`,
    })
  }

  let enabledItemCount = 0
  const itemOwners = new Map<string, { categoryId: string; item: string }>()

  for (const category of enabledCategories) {
    const label = category.id || category.name || 'unknown'

    if (category.items.length !== REQUIRED_ITEMS_PER_CATEGORY) {
      issues.push({
        code: 'item-count',
        message: `Enabled category "${label}" has ${category.items.length} items; expected ${REQUIRED_ITEMS_PER_CATEGORY}.`,
        categoryId: category.id || undefined,
      })
    }

    const seen = new Map<string, string>()

    for (const item of category.items) {
      enabledItemCount += 1

      if (!item.trim()) {
        issues.push({
          code: 'item-invalid',
          message: `Enabled category "${label}" contains an empty item.`,
          categoryId: category.id || undefined,
        })
        continue
      }

      const key = normalizeItem(item)
      const duplicate = seen.get(key)

      if (duplicate !== undefined) {
        issues.push({
          code: 'item-duplicate',
          message: `Enabled category "${label}" contains duplicate item "${item}".`,
          categoryId: category.id || undefined,
          item,
        })
        continue
      }

      seen.set(key, item)

      const owner = itemOwners.get(key)
      if (owner !== undefined && owner.categoryId !== category.id) {
        issues.push({
          code: 'item-overlap',
          message: `Item "${item}" appears in both "${owner.categoryId}" and "${label}".`,
          categoryId: category.id || undefined,
          item,
        })
      } else if (owner === undefined) {
        itemOwners.set(key, { categoryId: category.id, item })
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    categories,
    enabledCount: enabledCategories.length,
    enabledItemCount,
  }
}
