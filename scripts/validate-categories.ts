import type { RawCategoriesFile } from '../src/data/schema.ts'
import { validateCategories } from '../src/data/validate.ts'
import { CATEGORIES_PATH, loadCategoriesFile } from './loadCategories.ts'

function main(): void {
  let file: RawCategoriesFile
  try {
    file = loadCategoriesFile()
  } catch (error) {
    console.error(`Could not load ${CATEGORIES_PATH}:`)
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
    return
  }

  const result = validateCategories(file)

  console.log(`Validating ${CATEGORIES_PATH}`)
  console.log(`Enabled categories: ${result.enabledCount}`)
  console.log(`Enabled items: ${result.enabledItemCount}`)

  if (result.ok) {
    console.log('✓ Categories are valid.')
    return
  }

  console.error(`✗ ${result.issues.length} validation issue(s):`)
  for (const issue of result.issues) {
    console.error(`  - [${issue.code}] ${issue.message}`)
  }
  process.exitCode = 1
}

main()
