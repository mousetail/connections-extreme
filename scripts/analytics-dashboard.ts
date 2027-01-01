#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { PRODUCTION_BASE_URL } from '../src/analytics/endpoint.ts'
import { validateCategories } from '../src/data/validate.ts'
import { analyze } from './analytics/analyze.ts'
import { fetchAllPings } from './analytics/fetch.ts'
import { renderDashboard } from './analytics/render.ts'
import { loadCategoriesFile } from './loadCategories.ts'

/**
 * Read-only analytics token for `GET /20x20-stats`.
 *
 * Override with the `TWENTY_BY_TWENTY_TOKEN` environment variable. This is a
 * read-only token for a private dashboard, not a secret worth protecting.
 */
const DEFAULT_TOKEN = 'bcc20226-ccf3-44e9-886e-9021eb1781d9'
const DEFAULT_OUTPUT = 'analytics/dashboard.html'
const DEFAULT_JSON = 'analytics/analysis.json'

interface CliOptions {
  out: string
  json: string | null
  baseUrl: string
  token: string
  limit: number
  help: boolean
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    out: DEFAULT_OUTPUT,
    json: DEFAULT_JSON,
    baseUrl: PRODUCTION_BASE_URL,
    token: process.env.TWENTY_BY_TWENTY_TOKEN ?? DEFAULT_TOKEN,
    limit: 500,
    help: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    switch (arg) {
      case '--help':
      case '-h':
        options.help = true
        break
      case '--out':
        options.out = requireValue(argv, ++i, arg)
        break
      case '--json':
        options.json = requireValue(argv, ++i, arg)
        break
      case '--no-json':
        options.json = null
        break
      case '--base-url':
        options.baseUrl = requireValue(argv, ++i, arg)
        break
      case '--token':
        options.token = requireValue(argv, ++i, arg)
        break
      case '--limit':
        options.limit = Number.parseInt(requireValue(argv, ++i, arg), 10)
        break
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  return options
}

function requireValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index]
  if (value === undefined) throw new Error(`Missing value for ${flag}`)
  return value
}

function printHelp(): void {
  console.log(`Usage: npm run analytics -- [options]

Fetch 20 by 20 gameplay pings from the analytics backend, analyse them, and
write a self-contained HTML dashboard.

Options:
  --out <path>       Dashboard output path (default: ${DEFAULT_OUTPUT})
  --json <path>      Also write the raw analysis JSON (default: ${DEFAULT_JSON})
  --no-json          Skip the JSON output
  --base-url <url>   Backend base URL (default: ${PRODUCTION_BASE_URL})
  --token <token>    Bearer token (default: $TWENTY_BY_TWENTY_TOKEN)
  --limit <n>        Page size, 1-500 (default: 500)
  -h, --help         Show this help
`)
}

function writeOutput(path: string, content: string): void {
  const absolute = resolve(path)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content)
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    printHelp()
    return
  }

  if (!Number.isFinite(options.limit) || options.limit < 1) {
    throw new Error(`Invalid --limit: ${options.limit}`)
  }

  const validation = validateCategories(loadCategoriesFile())
  if (!validation.ok) {
    throw new Error(
      `Invalid categories.yaml: ${validation.issues
        .map((issue) => issue.message)
        .join('; ')}`,
    )
  }

  console.log(`Fetching analytics from ${options.baseUrl} ...`)
  const pings = await fetchAllPings({
    token: options.token,
    baseUrl: options.baseUrl,
    limit: options.limit,
    onPage: ({ received }) => process.stdout.write(`\r  fetched ${received} pings`),
  })
  process.stdout.write('\n')

  if (pings.length === 0) {
    console.warn('No pings returned; the dashboard will be empty.')
  } else {
    console.log(`Fetched ${pings.length} pings.`)
  }

  const analysis = analyze({
    pings,
    categories: validation.categories,
    generatedAt: new Date().toISOString(),
  })

  writeOutput(options.out, renderDashboard(analysis))
  console.log(`Wrote dashboard to ${resolve(options.out)}`)

  if (options.json !== null) {
    writeOutput(options.json, `${JSON.stringify(analysis, null, 2)}\n`)
    console.log(`Wrote analysis JSON to ${resolve(options.json)}`)
  }
}

main().catch((error: unknown) => {
  console.error('')
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
