import { REQUIRED_ITEMS_PER_CATEGORY } from '../../src/data/validate.ts'
import type { CategoryMedian } from '../../src/analytics/categoryMedians.ts'
import { DIFFICULTY_PRIOR_STRENGTH, MIN_DIFFICULTY_SAMPLE } from './analyze.ts'
import {
  MIN_CONFUSION_PLAYERS,
  renderConfusionDiagram,
  type ConfusionEdge,
} from './confusionDiagram.ts'
import { DIAGRAM_FONT_SIZE, renderLineDiagram } from './diagram.ts'
import { escapeHtml } from './html.ts'
import type { Analysis, CategoryStat, PairStat, WordStat } from './types.ts'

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

  const solved = categories.filter(
    (category): category is CategoryStat & { solveTime: CategoryMedian } =>
      category.solveTime !== null,
  )
  const diagram =
    solved.length === 0
      ? `<p class="empty">No median solve times are available yet, so there is no difficulty graph to show.</p>`
      : renderLineDiagram(
          solved.map((category) => ({
            value: category.solveTime.medianMerges,
            label: category.name,
            note: integer(category.solveTime.medianMerges),
            title: `${category.name}: median ${integer(category.solveTime.medianMerges)} merge attempts · ${integer(category.solveTime.completedPlayers)} of ${integer(category.solveTime.sampleSize)} players completed it`,
          })),
          {
            min: 0,
            caption: 'median merge attempts to complete the category',
            description: 'Median merge attempts to complete each category',
          },
        )

  const rows = categories.map((category) => [
    escapeHtml(category.name),
    escapeHtml(category.id),
    integer(category.totalItems),
    category.solveTime === null ? '—' : integer(category.solveTime.medianMerges),
    category.solveTime === null ? '—' : integer(category.solveTime.completedPlayers),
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
    Difficulty is the <strong>median solve time</strong> reported by the backend's aggregate
    category-medians endpoint: the number of merge attempts a player needed to complete the
    category, where every successful merge and every rejected merge (a mistake) counts as one.
    Each player contributes their most recent completion per category, and players who never
    completed any category are ranked after every completer, so a category only a few players
    finished does not look easy. The median is always the value of a real player. A category is
    <em>completed</em> when all of its words sit in a single group, or when a full group of
    ${integer(REQUIRED_ITEMS_PER_CATEGORY)} words is overwhelmingly that category (so a solve
    survives words being renamed or replaced). The number after each label is the median merge
    attempts.
  </p>
  ${diagram}
  <details>
    <summary>Full category table</summary>
    ${table(
      [
        { label: 'Category' },
        { label: 'Id' },
        { label: 'Items', numeric: true },
        { label: 'Median solve', numeric: true },
        { label: 'Solved ever', numeric: true },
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

function wordRow(word: WordStat): Cell[] {
  return [
    escapeHtml(word.text),
    escapeHtml(word.categoryId),
    difficultyCell(word),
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

/** A word's difficulty score, muted when it rests on too few engaged players. */
function difficultyCell(word: WordStat): Cell {
  if (word.players === 0) return '—'
  const value = number(word.difficulty, 2)
  if (!word.lowSample) return value
  return {
    html: `<span class="muted" title="Fewer than ${integer(MIN_DIFFICULTY_SAMPLE)} engaged players">${value}</span>`,
    sort: value,
  }
}

const WORD_COLUMNS: Column[] = [
  { label: 'Word' },
  { label: 'Category' },
  { label: 'Difficulty', numeric: true },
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

function leftOutRow(word: WordStat, categoryName: string): string[] {
  return [
    escapeHtml(categoryName),
    escapeHtml(word.text),
    integer(word.players),
    integer(word.leftOutCount),
    percent(word.leftOutRate),
  ]
}

const LEFT_OUT_COLUMNS: Column[] = [
  { label: 'Category' },
  { label: 'Last word' },
  { label: 'Players', numeric: true },
  { label: 'Left out', numeric: true },
  { label: 'Left out rate', numeric: true },
]

function renderWords(analysis: Analysis): string {
  const words = analysis.words
  if (words.length === 0) {
    return `<section><h2>Word difficulty</h2><p class="empty">No words configured.</p></section>`
  }

  // Words no player engaged with carry no difficulty signal; keep them out of
  // the rankings. Reliable words (enough engaged players) rank ahead of
  // low-sample ones, so a word seen by only a handful of players cannot top a
  // list on noise.
  const scored = words.filter((word) => word.players > 0)
  const merged = words.filter((word) => word.mergeCount > 0)

  const easiest = [...scored]
    .sort(
      (a, b) =>
        Number(a.lowSample) - Number(b.lowSample) ||
        a.difficulty - b.difficulty ||
        b.mergeRate - a.mergeRate ||
        a.text.localeCompare(b.text),
    )
    .slice(0, 15)

  const hardest = [...merged]
    .sort(
      (a, b) =>
        Number(a.lowSample) - Number(b.lowSample) ||
        b.difficulty - a.difficulty ||
        b.leftOutCount - a.leftOutCount ||
        a.text.localeCompare(b.text),
    )
    .slice(0, 15)

  const neverMerged = words.length - merged.length

  const easiestDiagram = renderLineDiagram(
    easiest.map((word) => ({
      value: word.difficulty,
      label: word.text,
      note: number(word.difficulty, 2),
      title: `${word.text} (${word.categoryId}): difficulty ${number(word.difficulty, 2)}`,
    })),
    {
      caption: 'difficulty score (lower is easier)',
      description: 'Easiest words by difficulty score',
    },
  )
  const hardestDiagram = renderLineDiagram(
    hardest.map((word) => ({
      value: word.difficulty,
      label: word.text,
      note: number(word.difficulty, 2),
      title: `${word.text} (${word.categoryId}): difficulty ${number(word.difficulty, 2)}`,
    })),
    {
      caption: 'difficulty score (higher is harder)',
      description: 'Hardest words by difficulty score',
    },
  )

  return `<section>
  <h2>Word difficulty</h2>
  <p class="note">
    Per player, using each player's latest board. Difficulty is
    <code>z(left-out rate) + z(mistake rate) + z(1 − merge rate)</code>, where each signal is
    z-scored within its category and shrunk toward the category mean by sample size:
    <code>z(x) = (x − mean) / std × n / (n + ${integer(DIFFICULTY_PRIOR_STRENGTH)})</code>.
    Higher is harder. Words with fewer than ${integer(MIN_DIFFICULTY_SAMPLE)} engaged players are marked
    <span class="muted">like this</span> and rank after the reliable ones.
    ${integer(neverMerged)} of ${integer(words.length)} words were never merged.
  </p>
  <h3>Easiest words</h3>
  ${easiestDiagram}
  <h3>Hardest words <span class="muted">(merged at least once)</span></h3>
  ${hardestDiagram}
  <details>
    <summary>All ${integer(words.length)} words</summary>
    ${table(WORD_COLUMNS, words.map(wordRow))}
  </details>
</section>`
}

function renderLeftOut(analysis: Analysis): string {
  const words = analysis.words

  // The most-often-left-out word in each category, so the table shows the
  // stumper per category rather than a flat list.
  const leftOutByCategory = new Map<string, WordStat>()
  for (const word of words) {
    if (word.leftOutCount === 0) continue
    const current = leftOutByCategory.get(word.categoryId)
    if (
      current === undefined ||
      word.leftOutCount > current.leftOutCount ||
      (word.leftOutCount === current.leftOutCount &&
        word.leftOutRate > current.leftOutRate)
    ) {
      leftOutByCategory.set(word.categoryId, word)
    }
  }
  const leftOut = [...leftOutByCategory.values()].sort(
    (a, b) =>
      b.leftOutCount - a.leftOutCount ||
      b.leftOutRate - a.leftOutRate ||
      a.text.localeCompare(b.text),
  )
  if (leftOut.length === 0) {
    return `<section><h2>Last word left</h2><p class="empty">No word was ever left as the single missing word.</p></section>`
  }

  const categoryNames = new Map(
    analysis.categories.map((category) => [category.id, category.name]),
  )

  return `<section>
  <h2>Last word left</h2>
  <p class="note">
    The word most often left as the single missing word when a player had all but one of a
    category's words in one group, one row per category.
  </p>
  ${table(
    LEFT_OUT_COLUMNS,
    leftOut.map((word) =>
      leftOutRow(word, categoryNames.get(word.categoryId) ?? word.categoryId),
    ),
  )}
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

  const rows = searches.slice(0, 10).map((search) => [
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

function renderConfusion(analysis: Analysis): string {
  const mistakes = analysis.mistakes
  if (mistakes.length === 0) {
    return `<section><h2>Category confusion</h2><p class="empty">No mistakes recorded.</p></section>`
  }

  // For each category, the single category it is most often confused with. The
  // stored pairs are unordered, so each pair counts for both of its categories.
  const best = new Map<string, { other: string; players: number; occurrences: number }>()
  const consider = (
    category: string,
    other: string,
    players: number,
    occurrences: number,
  ): void => {
    const current = best.get(category)
    if (
      current === undefined ||
      players > current.players ||
      (players === current.players && occurrences > current.occurrences)
    ) {
      best.set(category, { other, players, occurrences })
    }
  }
  for (const mistake of mistakes) {
    consider(mistake.a, mistake.b, mistake.players, mistake.occurrences)
    consider(mistake.b, mistake.a, mistake.players, mistake.occurrences)
  }

  // Only draw an arrow when enough players made the confusion for it to be
  // meaningful; a category whose strongest confusion is weaker than that is
  // left out of the graph entirely.
  const edges: ConfusionEdge[] = [...best.entries()]
    .filter(([, entry]) => entry.players >= MIN_CONFUSION_PLAYERS)
    .map(([from, entry]) => ({ from, to: entry.other, players: entry.players }))

  if (edges.length === 0) {
    return `<section><h2>Category confusion</h2><p class="empty">No two categories were confused by ${integer(MIN_CONFUSION_PLAYERS)} or more players.</p></section>`
  }

  return `<section>
  <h2>Category confusion</h2>
  <p class="note">
    Each circle is a category and each arrow points from a category to the category it is most
    often confused with. Only confusions made by at least ${integer(MIN_CONFUSION_PLAYERS)} players are
    drawn. Most pairs are reciprocal, so they show an arrow in each direction.
  </p>
  ${renderConfusionDiagram(edges)}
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
    <li>Category difficulty is the <strong>median solve time</strong> from the backend's
      <code>/20x20-stats/category-medians</code> endpoint, measured in merge attempts: every
      successful merge and every rejected merge (a mistake) counts as one. The backend records a
      completion at the first ping whose board shows the category complete, keeps each player's
      most recent completion per category, and ranks players who never completed any category
      after every completer, so a category only a few players finished is not reported as easy;
      the median itself is always the value of a real player.</li>
    <li>"Left out" counts the times a word was the single missing word when a player had all
      but one of a category's words in one group. It is a direct signal for the hardest word in
      a category.</li>
    <li>Word difficulty is a <strong>composite score</strong>: the sum of three signals — the
      left-out rate, the mistake rate, and the inverse of the merge rate — each standardized
      within the word's category and shrunk toward the category mean by sample size. Judging a
      word against its own category's peers stops a hard category from making all its words look
      hard, and shrinking by sample size stops a word seen by only a few players from topping the
      ranking on noise. Higher is harder. Words with fewer than
      ${integer(MIN_DIFFICULTY_SAMPLE)} engaged players are marked low-sample and rank after the
      reliable ones.</li>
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
.diagram { display: block; width: 100%; height: auto; margin: 0 0 12px; }
.diagram-axis { stroke: var(--ink); stroke-width: 1.5; }
.diagram-tick { stroke: var(--ink); stroke-width: 1; }
.diagram-tick-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  fill: var(--muted);
  paint-order: stroke;
  stroke: var(--paper);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.diagram-leader { fill: none; stroke: var(--muted); stroke-width: 1; }
.diagram-dot { fill: var(--ink); stroke: var(--paper); stroke-width: 1.5; }
.diagram-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: ${DIAGRAM_FONT_SIZE}px;
  fill: var(--ink);
  paint-order: stroke;
  stroke: var(--paper);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.diagram-note { fill: var(--muted); }
.diagram-caption {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  fill: var(--muted);
}
.confusion-edge { fill: none; stroke: var(--ink); stroke-width: 1.2; }
.confusion-head { fill: var(--ink); }
.confusion-node { fill: var(--ink); }
.confusion-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: ${DIAGRAM_FONT_SIZE}px;
  fill: var(--ink);
  paint-order: stroke;
  stroke: var(--paper);
  stroke-width: 3px;
  stroke-linejoin: round;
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
    ${renderCategories(analysis)}
    ${renderWords(analysis)}
    ${renderLeftOut(analysis)}
    ${renderPairs(analysis)}
    ${renderSearches(analysis)}
    ${renderCategoryNames(analysis)}
    ${renderConfusion(analysis)}
    ${renderPlayers(analysis)}
    ${renderVersions(analysis)}
    ${renderMethodology()}
  </main>
  <script>${SCRIPT}</script>
</body>
</html>
`
}
