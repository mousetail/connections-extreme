import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCategories, type CategoriesFile } from '../src/data/schema.ts'
import { validateCategories } from '../src/data/validate.ts'

const configUrl = new URL('../src/data/categories.yaml', import.meta.url)
const configPath = fileURLToPath(configUrl)

let source: string
try {
  source = readFileSync(configUrl, 'utf8')
} catch (error) {
  console.error(`Could not read ${configPath}:`)
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}

let file: CategoriesFile
try {
  file = parseCategories(source)
} catch (error) {
  console.error(`Could not parse ${configPath}:`)
  console.error(error instanceof Error ? error.message : error)
  console.error('')
  console.error(
    'If the problem persists, please contact mousetail@mousetail.nl and include the error above.',
  )
  process.exit(1)
}

const result = validateCategories(file)

console.log(`Validating ${configPath}`)
console.log(`Enabled categories: ${result.enabledCount}`)
console.log(`Enabled items: ${result.enabledItemCount}`)

if (result.ok) {
  console.log('✓ Categories are valid.')
  process.exit(0)
}

console.error(`✗ ${result.issues.length} validation issue(s):`)
for (const issue of result.issues) {
  console.error(`  - [${issue.code}] ${issue.message}`)
}
process.exit(1)
