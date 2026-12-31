import categoriesYaml from './categories.yaml?raw'
import { parseCategories, type RawCategoriesFile } from './schema.ts'

/**
 * Load the bundled category configuration.
 *
 * The YAML is imported as raw text so the same parser can be used by the
 * browser bundle and the validation CLI. The result is unvalidated; pass it to
 * `validateCategories` before use.
 */
export function loadCategories(): RawCategoriesFile {
  return parseCategories(categoriesYaml)
}
