import { parse } from 'yaml'
import { isRecord } from '../util/guards.ts'

export interface CategoryConfig {
  id: string
  name: string
  enabled: boolean
  items: string[]
}

/** A category configuration whose fields have all been validated. */
export interface CategoriesFile {
  categories: CategoryConfig[]
}

/** The parsed YAML before validation: only the top-level shape is known. */
export interface RawCategoriesFile {
  categories: unknown[]
}

/**
 * Parse the category YAML source.
 *
 * Only the top-level shape is checked, so the result is the raw parsed value:
 * each category's fields are not yet known to be valid. Pass it to
 * `validateCategories`, the only function that produces validated categories.
 */
export function parseCategories(source: string): RawCategoriesFile {
  const parsed: unknown = parse(source)

  if (!isRecord(parsed) || !Array.isArray(parsed.categories)) {
    throw new Error(
      'Invalid categories YAML: expected a top-level "categories" array.',
    )
  }

  return { categories: parsed.categories }
}
