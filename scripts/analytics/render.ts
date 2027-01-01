import { REQUIRED_ITEMS_PER_CATEGORY } from '../../src/data/validate.ts'
import type { Analysis, PairStat, WordStat } from './types.ts'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`
}

function number(value: number, digits = 1): string {
  return value.toFixed(digits)
}

function integer(value: number): string {
  return Math.round(value).toLocaleString('en-US')
}

function formatDate(value: string | null): string {
  if (value === null) return '—'
  const time = Date.parse(value)
  if (Number.isNaN(time)) return escapeHtml(value)
  return new Date(time).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

interface Column {
  label: string
  numeric?: boolean
}

/** A table cell: plain HTML, or HTML plus an explicit value to sort by. */
type Cell = string | { html: string; sort: string }

function table(columns: readonly Column[], rows: readonly (readonly Cell[])[]): string {
  const head = columns
    .map((column) => `<th scope="col">${escapeHtml(column.label)}</th>`)
    .join('')
  const body = rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell, index) => {
            const numeric = columns[index]?.numeric === true
            const html = typeof cell === 'string' ? cell : cell.html
            const sort =
              typeof cell === 'string'
                ? ''
                : ` data-sort="${escapeHtml(cell.sort)}"`
            return `<td${numeric ? ' class="num"' : ''}${sort}>${html}</td>`
          })
          .join('')}</tr>`,
    )
    .join('\n')

  return `<table class="sortable">
  <thead><tr>${head}</tr></thead>
  <tbody>
${body}
  </tbody>
</table>`
}

function clampPercent(ratio: number): number {
  return Math.max(0, Math.min(1, ratio)) * 100
}

function barRow(
  label: string,
  completedRatio: number,
  almostRatio: number,
  valueLabel: string,
): string {
  return `<div class="bar-row">
  <span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
  <span class="bar-track">
    <span class="bar-fill bar-fill-almost" style="width:${clampPercent(almostRatio).toFixed(2)}%"></span>
    <span class="bar-fill bar-fill-done" style="width:${clampPercent(completedRatio).toFixed(2)}%"></span>
  </span>
  <span class="bar-value">${escapeHtml(valueLabel)}</span>
</div>`
}

function singleBarRow(label: string, ratio: number, valueLabel: string): string {
  return `<div class="bar-row">
  <span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
  <span class="bar-track">
    <span class="bar-fill bar-fill-done" style="width:${clampPercent(ratio).toFixed(2)}%"></span>
  </span>
  <span class="bar-value">${escapeHtml(valueLabel)}</span>
</div>`
}

function card(label: string, value: string, hint?: string): string {
  return `<div class="card">
  <div class="card-value">${escapeHtml(value)}</div>
  <div class="card-label">${escapeHtml(label)}</div>
  ${hint === undefined ? '' : `<div class="card-hint">${escapeHtml(hint)}</div>`}
</div>`
}

function renderHeader(analysis: Analysis): string {
  const { overview } = analysis
  return `<header class="hero">
  <div class="wrap">
    <h1>20 by 20 <span class="muted">analytics</span></h1>
    <p class="subtitle">
      ${integer(overview.totalPings)} pings from ${integer(overview.uniquePlayers)} players ·
      ${formatDate(overview.firstPing)} → ${formatDate(overview.lastPing)} ·
      generated ${formatDate(analysis.generatedAt)}
    </p>
  </div>
</header>`
}

function renderOverview(analysis: Analysis): string {
  const { overview } = analysis
  const cards = [
    card('Pings', integer(overview.totalPings)),
    card('Players', integer(overview.uniquePlayers)),
    card('Pings / player', number(overview.avgPingsPerPlayer, 2)),
    card('Merges / ping', number(overview.avgMergesPerPing, 2)),
    card('Merges / player', number(overview.avgMergesPerPlayer, 2), 'latest board'),
    card('Merges observed', integer(overview.totalMerges)),
    card('Words merged', integer(overview.totalMergedWords)),
    card('Mistakes / player', number(overview.avgMistakes, 1), 'highest count'),
    card('Drags w/o merge / player', number(overview.avgDrags, 1), 'highest count'),
    card('Searches / player', number(overview.avgSearches, 1), 'highest count'),
    card('Partial searches / player', number(overview.avgPartialSearches, 1), 'highest count'),
  ]

  return `<section>
  <h2>Overview</h2>
  <div class="cards">${cards.join('')}</div>
</section>`
}

function renderFeatureUsage(analysis: Analysis): string {
  const { overview } = analysis
  const cards = [
    card('Custom names / player', number(overview.avgCustomCategoryNames, 1), 'highest count'),
    card('Center / player', number(overview.avgCenterUses, 1), 'highest count'),
    card('Shuffle / player', number(overview.avgShuffleUses, 1), 'highest count'),
    card('DuckDuckGo / player', number(overview.avgDuckDuckGoLookups, 1), 'highest count'),
    card('Wikipedia / player', number(overview.avgWikipediaLookups, 1), 'highest count'),
    card('Colour changes / player', number(overview.avgColorChanges, 1), 'highest count'),
  ]

  return `<section>
  <h2>Feature usage</h2>
  <p class="note">Mean per player of each player's highest count. "Custom names" counts groups a player named or renamed; "colour changes" counts colour swatches picked.</p>
  <div class="cards">${cards.join('')}</div>
</section>`
}

function renderVersions(analysis: Analysis): string {
  const versions = analysis.versions
  if (versions.length === 0) {
    return `<section><h2>Config versions</h2><p class="empty">No versions recorded.</p></section>`
  }

  const rows = versions.map((version) => [
    `<code>${escapeHtml(version.commit)}</code>`,
    integer(version.pings),
    integer(version.players),
    { html: formatDate(version.firstPing), sort: version.firstPing ?? '' },
    { html: formatDate(version.lastPing), sort: version.lastPing ?? '' },
  ])

  return `<section>
  <h2>Config versions</h2>
  <p class="note">
    The git commit each client was built from. A ping is only comparable to the
    categories in that commit, so a group that looks incomplete may simply have
    been solved against an older config. Run <code>git show &lt;commit&gt;</code>
    to see the exact categories a player was using.
  </p>
  ${table(
    [
      { label: 'Commit' },
      { label: 'Pings', numeric: true },
      { label: 'Players', numeric: true },
      { label: 'First ping' },
      { label: 'Last ping' },
    ],
    rows,
  )}
</section>`
}

function renderCategories(analysis: Analysis): string {
  const categories = analysis.categories
  if (categories.length === 0) {
    return `<section><h2>Category difficulty</h2><p class="empty">No categories configured.</p></section>`
  }

  const maxRate = Math.max(
    ...categories.map((category) => Math.max(category.completionRate, category.almostRate)),
    0.0001,
  )
  const bars = categories
    .map((category) =>
      barRow(
        category.name,
        category.completionRate / maxRate,
        category.almostRate / maxRate,
        `${percent(category.completionRate)} · ${percent(category.almostRate)}`,
      ),
    )
    .join('\n')

  // Rank by raw player count first so a 1-of-1 sample does not outrank a
  // category several players confused.
  const confused = [...categories]
    .filter((category) => category.mistakePlayers > 0)
    .sort(
      (a, b) =>
        b.mistakePlayers - a.mistakePlayers ||
        b.mistakeRate - a.mistakeRate ||
        a.name.localeCompare(b.name),
    )
  const maxMistakeRate = Math.max(
    ...confused.map((category) => category.mistakeRate),
    0.0001,
  )
  const mistakeBars = confused
    .map((category) =>
      singleBarRow(
        category.name,
        category.mistakeRate / maxMistakeRate,
        `${percent(category.mistakeRate)} · ${integer(category.mistakePlayers)}/${integer(category.mistakeDenominator)}`,
      ),
    )
    .join('\n')

  const rows = categories.map((category) => [
    escapeHtml(category.name),
    escapeHtml(category.id),
    integer(category.totalItems),
    integer(category.players),
    integer(category.mergedPlayers),
    integer(category.completions),
    percent(category.completionRate),
    integer(category.almostCompletions),
    percent(category.almostRate),
    percent(category.mergeRate),
    integer(category.mistakePlayers),
    integer(category.mistakeDenominator),
    percent(category.mistakeRate),
    {
      html: `${integer(category.maxLargestGroup)} / ${integer(category.totalItems)}`,
      sort: String(category.maxLargestGroup),
    },
  ])

  return `<section>
  <h2>Category difficulty</h2>
  <p class="note">
    Board statistics are <strong>per player</strong>, using each player's latest board, so a
    player who pings many times does not dominate. A category is only counted for a player who
    <em>engaged</em> with it: they merged at least one of its words, or made a rejected merge
    involving it. A category is <em>completed</em> when all of its words sit in a single group,
    or when a full group of ${integer(REQUIRED_ITEMS_PER_CATEGORY)} words is overwhelmingly
    that category (so a solve survives words being renamed or replaced). A category is
    <em>almost completed</em> when it is completed or reached one word short of the current
    config. Completion and almost rates are over players who merged at least one of its words;
    the merge rate is over all engaged players. Bars are scaled to the highest value in either
    column; the solid bar is the completion rate and the striped bar behind it is the
    almost-completion rate, which breaks ties when few players finish a category outright. The
    number after the bar is <span class="muted">completed · almost</span>.
  </p>
  <div class="legend">
    <span class="legend-item"><span class="legend-swatch legend-swatch-done"></span> completed</span>
    <span class="legend-item"><span class="legend-swatch legend-swatch-almost"></span> almost completed</span>
  </div>
  <div class="bars">${bars}</div>
  ${
    confused.length === 0
      ? ''
      : `<h3>Most confused categories</h3>
  <p class="note">
    Categories players tried to merge with another category, ranked by how many players confused
    them and then by the share of mistake-reporting players who engaged with them. Only newer
    clients report individual mistakes, so the denominator is the players whose client reports
    them. The number after the bar is <span class="muted">rate · players/reporters</span>.
  </p>
  <div class="bars">${mistakeBars}</div>`
  }
  <details>
    <summary>Full category table</summary>
    ${table(
      [
        { label: 'Category' },
        { label: 'Id' },
        { label: 'Items', numeric: true },
        { label: 'Players', numeric: true },
        { label: 'Merged', numeric: true },
        { label: 'Completions', numeric: true },
        { label: 'Completion rate', numeric: true },
        { label: 'Almost', numeric: true },
        { label: 'Almost rate', numeric: true },
        { label: 'Merge rate', numeric: true },
        { label: 'Mistake players', numeric: true },
        { label: 'Mistake reporters', numeric: true },
        { label: 'Mistake rate', numeric: true },
        { label: 'Max overlap', numeric: true },
      ],
      rows,
    )}
  </details>
</section>`
}

function wordRow(word: WordStat): string[] {
  return [
    escapeHtml(word.text),
    escapeHtml(word.categoryId),
    integer(word.players),
    integer(word.mergeCount),
    percent(word.mergeRate),
    number(word.avgGroupSize, 2),
    number(word.avgGroupSizeWhenMerged, 2),
    integer(word.maxGroupSize),
    integer(word.mistakePlayers),
    integer(word.mistakeDenominator),
    percent(word.mistakeRate),
    integer(word.leftOutCount),
  ]
}

const WORD_COLUMNS: Column[] = [
  { label: 'Word' },
  { label: 'Category' },
  { label: 'Players', numeric: true },
  { label: 'Merged in', numeric: true },
  { label: 'Merge rate', numeric: true },
  { label: 'Avg group size', numeric: true },
  { label: 'Avg size when merged', numeric: true },
  { label: 'Max group', numeric: true },
  { label: 'Mistake players', numeric: true },
  { label: 'Mistake reporters', numeric: true },
  { label: 'Mistake rate', numeric: true },
  { label: 'Left out', numeric: true },
]

function confusionRow(word: WordStat): string[] {
  return [
    escapeHtml(word.text),
    escapeHtml(word.categoryId),
    integer(word.players),
    integer(word.mistakePlayers),
    integer(word.mistakeDenominator),
    percent(word.mistakeRate),
  ]
}

const CONFUSION_COLUMNS: Column[] = [
  { label: 'Word' },
  { label: 'Category' },
  { label: 'Players', numeric: true },
  { label: 'Mistake players', numeric: true },
  { label: 'Mistake reporters', numeric: true },
  { label: 'Mistake rate', numeric: true },
]

function leftOutRow(word: WordStat): string[] {
  return [
    escapeHtml(word.text),
    escapeHtml(word.categoryId),
    integer(word.players),
    integer(word.leftOutCount),
    percent(word.leftOutRate),
  ]
}

const LEFT_OUT_COLUMNS: Column[] = [
  { label: 'Word' },
  { label: 'Category' },
  { label: 'Players', numeric: true },
  { label: 'Left out', numeric: true },
  { label: 'Left out rate', numeric: true },
]

function renderWords(analysis: Analysis): string {
  const words = analysis.words
  if (words.length === 0) {
    return `<section><h2>Word difficulty</h2><p class="empty">No words configured.</p></section>`
  }

  const easiest = words.slice(0, 15)
  const merged = words.filter((word) => word.mergeCount > 0)
  const hardest = [...merged]
    .sort(
      (a, b) =>
        a.avgGroupSize - b.avgGroupSize ||
        b.leftOutCount - a.leftOutCount ||
        b.mistakeRate - a.mistakeRate ||
        a.text.localeCompare(b.text),
    )
    .slice(0, 15)

  const confusing = [...words]
    .filter((word) => word.mistakePlayers > 0)
    .sort(
      (a, b) =>
        b.mistakePlayers - a.mistakePlayers ||
        b.mistakeRate - a.mistakeRate ||
        a.text.localeCompare(b.text),
    )
    .slice(0, 15)

  const leftOut = [...words]
    .filter((word) => word.leftOutCount > 0)
    .sort(
      (a, b) =>
        b.leftOutCount - a.leftOutCount ||
        b.leftOutRate - a.leftOutRate ||
        a.text.localeCompare(b.text),
    )
    .slice(0, 15)

  const neverMerged = words.length - merged.length

  return `<section>
  <h2>Word difficulty</h2>
  <p class="note">
    Board statistics are <strong>per player</strong>, using each player's latest board. A word is
    only counted for a player who merged at least one word of its category, or confused that
    specific word, so a player who gave up before touching a category does not drag its words
    down. "Avg group size" counts an unmerged word as size 1, so a word that is easy to place
    climbs toward 20. ${integer(neverMerged)} of ${integer(words.length)} words were never merged
    by any player.
  </p>
  <div class="split">
    <div>
      <h3>Easiest words</h3>
      ${table(WORD_COLUMNS, easiest.map(wordRow))}
    </div>
    <div>
      <h3>Hardest words <span class="muted">(merged at least once)</span></h3>
      ${table(WORD_COLUMNS, hardest.map(wordRow))}
    </div>
  </div>
  ${
    confusing.length === 0
      ? ''
      : `<h3>Most confusing words</h3>
  <p class="note">
    Words that appeared in a rejected merge, ranked by how many players confused them and then
    by the share of mistake-reporting players who engaged with their category.
  </p>
  ${table(CONFUSION_COLUMNS, confusing.map(confusionRow))}`
  }
  ${
    leftOut.length === 0
      ? ''
      : `<h3>Last word left</h3>
  <p class="note">
    Words that were the single missing word when a player had all but one of a category's words
    in one group. This is the most direct signal for the hardest word in a category.
  </p>
  ${table(LEFT_OUT_COLUMNS, leftOut.map(leftOutRow))}`
  }
  <details>
    <summary>All ${integer(words.length)} words</summary>
    ${table(WORD_COLUMNS, words.map(wordRow))}
  </details>
</section>`
}

function pairRows(pairs: readonly PairStat[], limit: number): string[][] {
  return pairs.slice(0, limit).map((pair) => [
    escapeHtml(pair.a),
    escapeHtml(pair.b),
    integer(pair.players),
  ])
}

const PAIR_COLUMNS: Column[] = [
  { label: 'Word A' },
  { label: 'Word B' },
  { label: 'Players', numeric: true },
]

function renderPairs(analysis: Analysis): string {
  const { coOccurrence, independentMerges } = analysis.pairs
  return `<section>
  <h2>Word pairs</h2>
  <p class="note">
    <strong>Independent merges</strong> are pairs that merged while neither word was already part
    of a group, i.e. the associations players reach for first. The merge tree is reconstructed
    exactly, so every sub-group merged in whole contributes its own pair. <strong>Co-occurring
    pairs</strong> are any two words that ended up in the same group; completed categories
    contribute every pair, so this view is dominated by the categories that get solved. Counts
    are the number of distinct players, using each player's latest board, so a player who pings
    many times is not counted more than once.
  </p>
  <div class="split">
    <div>
      <h3>Most common independent merges</h3>
      ${table(PAIR_COLUMNS, pairRows(independentMerges, 25))}
    </div>
    <div>
      <h3>Most common co-occurring pairs</h3>
      ${table(PAIR_COLUMNS, pairRows(coOccurrence, 25))}
    </div>
  </div>
</section>`
}

function renderSearches(analysis: Analysis): string {
  const searches = analysis.searches
  if (searches.length === 0) {
    return `<section><h2>Search terms</h2><p class="empty">No searches recorded.</p></section>`
  }

  const rows = searches.slice(0, 50).map((search) => [
    escapeHtml(search.term),
    integer(search.players),
    integer(search.occurrences),
  ])

  return `<section>
  <h2>Search terms</h2>
  <p class="note">
    "Players" counts distinct players who searched the term; "occurrences" counts every ping it
    appeared in (inflated when a player pings repeatedly).
  </p>
  ${table(
    [
      { label: 'Term' },
      { label: 'Players', numeric: true },
      { label: 'Occurrences', numeric: true },
    ],
    rows,
  )}
</section>`
}

function renderCategoryNames(analysis: Analysis): string {
  const categories = analysis.categoryNames
  if (categories.length === 0) {
    return `<section><h2>Category names</h2><p class="empty">No custom names recorded.</p></section>`
  }

  const rows: string[][] = []
  for (const category of categories) {
    for (const entry of category.names) {
      rows.push([
        escapeHtml(category.name),
        escapeHtml(entry.name),
        integer(entry.players),
      ])
    }
  }

  return `<section>
  <h2>Category names</h2>
  <p class="note">Custom names players gave a category's groups, using each player's latest names. A category appears once per distinct name; players who named several of its groups contribute to each.</p>
  ${table(
    [
      { label: 'Category' },
      { label: 'Custom name' },
      { label: 'Players', numeric: true },
    ],
    rows,
  )}
</section>`
}

function renderMistakes(analysis: Analysis): string {
  const mistakes = analysis.mistakes
  if (mistakes.length === 0) {
    return `<section><h2>Mistakes</h2><p class="empty">No mistakes recorded.</p></section>`
  }

  const rows = mistakes.slice(0, 50).map((mistake) => [
    escapeHtml(mistake.a),
    escapeHtml(mistake.b),
    integer(mistake.players),
    integer(mistake.occurrences),
  ])

  return `<section>
  <h2>Mistakes</h2>
  <p class="note">
    Pairs of categories players tried to merge. The client reports the mistakes it has not yet
    sent, so each ping carries a window since the player's previous ping. "Players" counts
    distinct players who made the mistake; "occurrences" counts every time it was reported.
  </p>
  ${table(
    [
      { label: 'Category A' },
      { label: 'Category B' },
      { label: 'Players', numeric: true },
      { label: 'Occurrences', numeric: true },
    ],
    rows,
  )}
</section>`
}

function renderPlayers(analysis: Analysis): string {
  const players = analysis.players
  if (players.length === 0) {
    return `<section><h2>Players</h2><p class="empty">No players recorded.</p></section>`
  }

  const rows = players.slice(0, 50).map((player) => [
    `<code>${escapeHtml(player.playerId)}</code>`,
    integer(player.pings),
    integer(player.mistakes),
    integer(player.drags),
    integer(player.searches),
    integer(player.partialSearches),
    integer(player.customCategoryNames),
    integer(player.centerUses),
    integer(player.shuffleUses),
    integer(player.duckduckgoLookups),
    integer(player.wikipediaLookups),
    integer(player.colorChanges),
  ])

  return `<section>
  <h2>Players</h2>
  <p class="note">Counters are the highest value each player reported (they are cumulative).</p>
  ${table(
    [
      { label: 'Player id' },
      { label: 'Pings', numeric: true },
      { label: 'Mistakes', numeric: true },
      { label: 'Drags w/o merge', numeric: true },
      { label: 'Searches', numeric: true },
      { label: 'Partial searches', numeric: true },
      { label: 'Custom names', numeric: true },
      { label: 'Center', numeric: true },
      { label: 'Shuffle', numeric: true },
      { label: 'DuckDuckGo', numeric: true },
      { label: 'Wikipedia', numeric: true },
      { label: 'Colour changes', numeric: true },
    ],
    rows,
  )}
</section>`
}

function renderMethodology(): string {
  return `<section class="methodology">
  <h2>Methodology</h2>
  <ul>
    <li>Board statistics (categories and words) are <strong>per player</strong>, using each
      player's latest board. A player who pings many times therefore does not dominate the
      averages.</li>
    <li>A category is only counted for a player who <em>engaged</em> with it: they merged at
      least one of its words, or made a rejected merge involving it. A player who gave up before
      touching a category does not drag it down.</li>
    <li>A word is only counted for a player who merged at least one word of its category, or
      confused that specific word.</li>
    <li>A word is "merged" when it appears inside a group of 2+ words.</li>
    <li>A category is "completed" when all of its words sit in a single group, or when a full
      group of 20 words is overwhelmingly that category (tolerating up to 3 words renamed or
      replaced since the solve).</li>
    <li>A category is "almost completed" when it is completed or reached one word short of the
      current config.</li>
    <li>"Left out" counts the times a word was the single missing word when a player had all
      but one of a category's words in one group. It is a direct signal for the hardest word in
      a category.</li>
    <li>Mistake statistics come from the rejected merges newer clients report. "Mistake rate"
      is the share of mistake-reporting players who engaged with the category (or word) and
      confused it. Only players whose client reports mistakes are in the denominator, so older
      pings do not dilute the rate.</li>
    <li>Merges are always within a category (cross-category merges fail), so word pairs are
      always same-category associations.</li>
    <li>The merge tree is reconstructed exactly: the larger group is always the base and the
      smaller one is appended, so the first two elements of a list are the pair that started the
      base group and every nested list is a group merged in whole. "Independent merges" are the
      pairs that merged while neither word was already in a group.</li>
    <li>Counters are cumulative per player; averages use each player's highest reported value.</li>
    <li>Each ping carries the git commit the client was built from, so a solve can be
      checked against the exact categories in that revision.</li>
  </ul>
</section>`
}

const STYLES = `
:root {
  --ink: #000;
  --paper: #fff;
  --muted: #666;
  --border: 2px solid var(--ink);
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
  background: var(--paper);
  line-height: 1.45;
}
.wrap { max-width: 1180px; margin: 0 auto; padding: 0 24px; }
.hero {
  border-bottom: var(--border);
  padding: 28px 0 20px;
  margin-bottom: 24px;
}
.hero h1 { margin: 0; font-size: 30px; letter-spacing: -0.02em; }
.hero .muted { color: var(--muted); font-weight: 400; }
.subtitle { margin: 8px 0 0; color: var(--muted); font-size: 14px; }
main { padding-bottom: 64px; }
section { margin: 0 0 40px; }
h2 {
  font-size: 20px;
  margin: 0 0 12px;
  padding-bottom: 6px;
  border-bottom: var(--border);
}
h3 { font-size: 15px; margin: 0 0 8px; }
.note { color: var(--muted); font-size: 13px; max-width: 80ch; margin: 0 0 16px; }
.empty { color: var(--muted); font-style: italic; }
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 12px;
}
.card { border: var(--border); padding: 12px 14px; }
.card-value { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
.card-label { font-size: 13px; margin-top: 2px; }
.card-hint { font-size: 11px; color: var(--muted); margin-top: 2px; }
.bars { display: grid; gap: 6px; margin-bottom: 16px; }
.bar-row {
  display: grid;
  grid-template-columns: minmax(140px, 240px) 1fr 160px;
  gap: 10px;
  align-items: center;
  font-size: 13px;
}
.bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar-track { border: var(--border); height: 18px; display: block; position: relative; }
.bar-fill { position: absolute; top: 0; left: 0; height: 100%; }
.bar-fill-done { background: var(--ink); }
.bar-fill-almost {
  background: repeating-linear-gradient(
    45deg,
    var(--ink) 0 3px,
    transparent 3px 6px
  );
  opacity: 0.5;
  border-right: 2px solid var(--ink);
}
.bar-value { text-align: right; font-variant-numeric: tabular-nums; color: var(--muted); }
.legend { display: flex; gap: 18px; margin: 0 0 12px; font-size: 12px; color: var(--muted); }
.legend-item { display: inline-flex; align-items: center; gap: 6px; }
.legend-swatch { width: 22px; height: 12px; border: var(--border); display: inline-block; }
.legend-swatch-done { background: var(--ink); }
.legend-swatch-almost {
  background: repeating-linear-gradient(45deg, var(--ink) 0 3px, transparent 3px 6px);
  opacity: 0.5;
}
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
@media (max-width: 900px) { .split { grid-template-columns: 1fr; } }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { border: var(--border); padding: 4px 8px; text-align: left; vertical-align: top; }
th {
  background: var(--ink);
  color: var(--paper);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}
th::after { content: " \\2195"; opacity: 0.5; font-size: 11px; }
th[data-dir="asc"]::after { content: " \\2191"; opacity: 1; }
th[data-dir="desc"]::after { content: " \\2193"; opacity: 1; }
td.num { text-align: right; font-variant-numeric: tabular-nums; }
tbody tr:nth-child(even) { background: #f4f4f4; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
details { margin-top: 16px; }
summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
details > table { margin-top: 8px; }
.methodology ul { margin: 0; padding-left: 20px; color: var(--muted); font-size: 13px; }
.methodology li { margin-bottom: 4px; }
`

const SCRIPT = `
(function () {
  function cellValue(row, index) {
    var cell = row.children[index];
    var sort = cell.getAttribute('data-sort');
    if (sort !== null) {
      var n = parseFloat(sort);
      return isNaN(n) ? sort.trim().toLowerCase() : n;
    }
    var raw = cell.textContent || '';
    var num = parseFloat(raw.replace(/[^0-9.\-]/g, ''));
    return isNaN(num) ? raw.trim().toLowerCase() : num;
  }
  document.querySelectorAll('table.sortable').forEach(function (table) {
    var headers = Array.prototype.slice.call(table.querySelectorAll('thead th'));
    headers.forEach(function (th, index) {
      th.addEventListener('click', function () {
        var tbody = table.tBodies[0];
        var rows = Array.prototype.slice.call(tbody.rows);
        var dir = th.getAttribute('data-dir') === 'asc' ? -1 : 1;
        headers.forEach(function (h) { h.removeAttribute('data-dir'); });
        th.setAttribute('data-dir', dir === 1 ? 'asc' : 'desc');
        rows.sort(function (a, b) {
          var av = cellValue(a, index);
          var bv = cellValue(b, index);
          if (av < bv) return -1 * dir;
          if (av > bv) return 1 * dir;
          return 0;
        });
        rows.forEach(function (row) { tbody.appendChild(row); });
      });
    });
  });
})();
`

/** Render the full, self-contained dashboard HTML document. */
export function renderDashboard(analysis: Analysis): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>20 by 20 — Analytics</title>
  <style>${STYLES}</style>
</head>
<body>
  ${renderHeader(analysis)}
  <main class="wrap">
    ${renderOverview(analysis)}
    ${renderFeatureUsage(analysis)}
    ${renderVersions(analysis)}
    ${renderCategories(analysis)}
    ${renderWords(analysis)}
    ${renderPairs(analysis)}
    ${renderSearches(analysis)}
    ${renderCategoryNames(analysis)}
    ${renderMistakes(analysis)}
    ${renderPlayers(analysis)}
    ${renderMethodology()}
  </main>
  <script>${SCRIPT}</script>
</body>
</html>
`
}
