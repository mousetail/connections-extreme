import { readFileSync } from 'node:fs'
import { decompressPings } from '../src/analytics/mergeCompression.ts'
import { collectLeaves } from './analytics/analyze.ts'
import type { Ping } from './analytics/types.ts'

const data = JSON.parse(readFileSync('/tmp/pings.json', 'utf8'))
const pings = decompressPings((data.pings ?? data) as Ping[])

const byPlayer = new Map<string, Ping[]>()
for (const p of pings) {
  const list = byPlayer.get(p.playerId) ?? []
  list.push(p)
  byPlayer.set(p.playerId, list)
}

for (const [playerId, list] of byPlayer) {
  list.sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt))
  console.log(`\n=== ${playerId} (${list.length} pings) ===`)
  let bestWords = 0
  let bestGroups20 = 0
  for (const p of list) {
    const groups = Array.isArray(p.merges) ? p.merges : []
    let words = 0
    let g20 = 0
    let maxSize = 0
    for (const g of groups) {
      const leaves = collectLeaves(g)
      words += leaves.length
      if (leaves.length === 20) g20 += 1
      if (leaves.length > maxSize) maxSize = leaves.length
    }
    bestWords = Math.max(bestWords, words)
    bestGroups20 = Math.max(bestGroups20, g20)
    console.log(
      `${p.receivedAt.slice(0, 19)}  groups=${String(groups.length).padStart(2)}  words=${String(words).padStart(3)}  size20=${g20}  maxSize=${maxSize}`,
    )
  }
  console.log(`  BEST: words=${bestWords}  groups-of-20=${bestGroups20}`)
}
