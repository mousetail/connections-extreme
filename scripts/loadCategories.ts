import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCategories, type RawCategoriesFile } from '../src/data/schema.ts'

const CONFIG_URL = new URL('../src/data/categories.yaml', import.meta.url)

/** Absolute path of the bundled category file, for error messages. */
export const CATEGORIES_PATH = fileURLToPath(CONFIG_URL)

/** Read and parse `src/data/categories.yaml` from disk. */
export function loadCategoriesFile(): RawCategoriesFile {
  return parseCategories(readFileSync(CONFIG_URL, 'utf8'))
}
