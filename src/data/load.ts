import categoriesYaml from './categories.yaml?raw'
import { parseCategories, type CategoriesFile } from './schema.ts'

/**
 * Load the bundled category configuration.
 *
 * The YAML is imported as raw text so the same parser can be used by the
 * browser bundle and the validation CLI.
 */
export function loadCategories(): CategoriesFile {
  return parseCategories(categoriesYaml)
}
