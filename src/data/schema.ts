import { parse } from 'yaml'

export interface CategoryConfig {
  id: string
  name: string
  enabled: boolean
  items: string[]
}

export interface CategoriesFile {
  categories: CategoryConfig[]
}

/**
 * Parse the category YAML source into the raw config shape.
 *
 * This only checks the top-level structure. Semantic rules (enabled count,
 * item counts, overlaps) live in `validateCategories`.
 */
export function parseCategories(source: string): CategoriesFile {
  const parsed: unknown = parse(source)

  if (!isRecord(parsed) || !Array.isArray(parsed.categories)) {
    throw new Error(
      'Invalid categories YAML: expected a top-level "categories" array.',
    )
  }

  return parsed as unknown as CategoriesFile
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
