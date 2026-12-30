import {
  fetchCategoryMedians,
  type CategoryMedians,
} from '../analytics/categoryMedians.ts'
import type { AnalyticsStats } from '../analytics/types.ts'
import {
  latestCompletionMerges,
  totalMergeCount,
} from '../game/completion.ts'
import type { GameState } from '../game/types.ts'
import {
  buildTimeline,
  formatShareText,
  timelineMaxMerges,
  type TimelineEntry,
} from './winScreenModel.ts'

export interface WinScreenOptions {
  state: GameState
  stats: AnalyticsStats
  onNewGame(): void
  /** URL included in the copied result. Defaults to the current page. */
  url?: string
  /** Override the median-timeline request (used by tests). */
  fetchMedians?: () => Promise<CategoryMedians | null>
}

export interface WinScreen {
  element: HTMLElement
  focus(): void
  hide(): void
  show(): void
  isVisible(): boolean
}

/**
 * Full victory overlay: summary statistics, a category completion timeline
 * compared with the median player, and a shareable result.
 */
export function createWinScreen(options: WinScreenOptions): WinScreen {
  const { state, stats } = options

  const element = document.createElement('div')
  element.className = 'win-backdrop'
  element.innerHTML = `
    <div class="win-panel" role="dialog" aria-modal="true" aria-labelledby="win-title">
      <h1 class="win-title" id="win-title">You win!</h1>
      <p class="win-subtitle" data-field="subtitle"></p>

      <div class="win-stats">
        <div class="win-stat">
          <span class="win-stat-label">Merges</span>
          <strong class="win-stat-value" data-stat="merges"></strong>
        </div>
        <div class="win-stat">
          <span class="win-stat-label">Mistakes</span>
          <strong class="win-stat-value" data-stat="mistakes"></strong>
        </div>
        <div class="win-stat">
          <span class="win-stat-label">Drags without merge</span>
          <strong class="win-stat-value" data-stat="drags"></strong>
        </div>
        <div class="win-stat">
          <span class="win-stat-label">Searches</span>
          <strong class="win-stat-value" data-stat="searches"></strong>
        </div>
      </div>

      <section class="win-timeline-section">
        <div class="win-timeline-header">
          <h2 class="win-section-title">Category timeline</h2>
          <div class="win-legend" aria-hidden="true">
            <span class="win-legend-item">
              <span class="win-marker win-marker-you"></span> You
            </span>
            <span class="win-legend-item">
              <span class="win-marker win-marker-median"></span> Median player
            </span>
          </div>
        </div>
        <p class="win-timeline-status" data-field="median-status"></p>
        <ol class="win-timeline" data-field="timeline"></ol>
      </section>

      <div class="win-actions">
        <button type="button" class="dialog-button dialog-button-primary" data-action="copy">Copy result</button>
        <button type="button" class="dialog-button" data-action="hide">View board</button>
        <button type="button" class="dialog-button" data-action="new-game">New game</button>
        <span class="win-copy-status" role="status" data-field="copy-status"></span>
      </div>
    </div>
  `

  const subtitle = requireElement<HTMLElement>(element, '[data-field="subtitle"]')
  const mergesValue = requireElement<HTMLElement>(
    element,
    '[data-stat="merges"]',
  )
  const mistakesValue = requireElement<HTMLElement>(
    element,
    '[data-stat="mistakes"]',
  )
  const dragsValue = requireElement<HTMLElement>(element, '[data-stat="drags"]')
  const searchesValue = requireElement<HTMLElement>(
    element,
    '[data-stat="searches"]',
  )
  const medianStatus = requireElement<HTMLElement>(
    element,
    '[data-field="median-status"]',
  )
  const timelineList = requireElement<HTMLElement>(
    element,
    '[data-field="timeline"]',
  )
  const copyButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="copy"]',
  )
  const hideButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="hide"]',
  )
  const newGameButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="new-game"]',
  )
  const copyStatus = requireElement<HTMLElement>(
    element,
    '[data-field="copy-status"]',
  )

  const completionMerges = latestCompletionMerges(state)
  subtitle.textContent =
    completionMerges === null
      ? `All ${state.enabledCategories.length} categories completed`
      : `All ${state.enabledCategories.length} categories completed in ${completionMerges} merges`
  mergesValue.textContent = String(totalMergeCount(state))
  mistakesValue.textContent = String(state.mistakes)
  dragsValue.textContent = String(stats.dragsWithoutMerge)
  searchesValue.textContent = String(stats.searches)

  let medians: CategoryMedians | null = null
  let medianState: 'loading' | 'loaded' | 'unavailable' = 'loading'

  const renderTimeline = (): void => {
    const entries = buildTimeline(state, medians)
    const maxMerges = timelineMaxMerges(entries)
    timelineList.replaceChildren()

    for (const entry of entries) {
      timelineList.append(renderTimelineRow(entry, maxMerges))
    }

    if (medianState === 'loading') {
      setStatus(medianStatus, 'Loading median player merges…')
    } else if (medianState === 'unavailable') {
      setStatus(medianStatus, 'Median player data is unavailable right now.')
    } else if (!entries.some((entry) => entry.medianMerges !== null)) {
      setStatus(medianStatus, 'No median player data yet.')
    } else {
      setStatus(medianStatus, '')
    }
  }

  renderTimeline()

  const loadMedians =
    options.fetchMedians ?? (() => fetchCategoryMedians())

  void Promise.resolve()
    .then(loadMedians)
    .then((result) => {
      medians = result
      medianState = result === null ? 'unavailable' : 'loaded'
      renderTimeline()
    })
    .catch(() => {
      medianState = 'unavailable'
      renderTimeline()
    })

  const hide = (): void => {
    element.hidden = true
  }

  hideButton.addEventListener('click', hide)
  newGameButton.addEventListener('click', () => options.onNewGame())

  let statusTimer: number | undefined
  copyButton.addEventListener('click', () => {
    const text = formatShareText(state, stats, options.url ?? currentPageUrl())

    void copyToClipboard(text).then((copied) => {
      copyStatus.textContent = copied
        ? 'Result copied to clipboard!'
        : 'Could not copy the result.'
      if (statusTimer !== undefined) window.clearTimeout(statusTimer)
      statusTimer = window.setTimeout(() => {
        copyStatus.textContent = ''
      }, 3000)
    })
  })

  return {
    element,
    focus(): void {
      copyButton.focus()
    },
    hide,
    show(): void {
      element.hidden = false
    },
    isVisible(): boolean {
      return !element.hidden
    },
  }
}

function renderTimelineRow(
  entry: TimelineEntry,
  maxMerges: number,
): HTMLLIElement {
  const row = document.createElement('li')
  row.className = 'win-timeline-row'

  const label = document.createElement('div')
  label.className = 'win-timeline-label'

  const name = document.createElement('span')
  name.className = 'win-timeline-name'
  name.textContent = entry.name

  const times = document.createElement('span')
  times.className = 'win-timeline-times'
  const yourText = entry.yourMerges === null ? '' : `You ${entry.yourMerges}`
  const medianText =
    entry.medianMerges === null ? '' : `Median ${entry.medianMerges}`
  const completedText = entry.medianCompletedPlayers === null ? '' : `${entry.medianCompletedPlayers} player${entry.medianCompletedPlayers > 1 ? 's' : ''} completed this category`
  times.textContent = [yourText, medianText, completedText].filter(i=>i!=='').join(' · ')

  if (entry.medianSampleSize !== null && entry.medianSampleSize > 0) {
    const completed = entry.medianCompletedPlayers ?? 0
    times.title = `Median of ${entry.medianSampleSize} players (${completed} completed this category)`
  }

  label.append(name, times)

  const track = document.createElement('div')
  track.className = 'win-timeline-track'
  track.setAttribute('aria-hidden', 'true')

  if (entry.medianMerges !== null) {
    const marker = document.createElement('span')
    marker.className = 'win-marker win-marker-median win-timeline-marker'
    marker.style.left = `${percentOf(entry.medianMerges, maxMerges)}%`
    track.append(marker)
  }

  if (entry.yourMerges !== null) {
    const marker = document.createElement('span')
    marker.className = 'win-marker win-marker-you win-timeline-marker'
    marker.style.left = `${percentOf(entry.yourMerges, maxMerges)}%`
    track.append(marker)
  }

  row.append(label, track)
  return row
}

function percentOf(merges: number, maxMerges: number): number {
  if (maxMerges <= 0) return 0
  return Math.max(0, Math.min(100, (merges / maxMerges) * 100))
}

function setStatus(element: HTMLElement, text: string): void {
  element.textContent = text
  element.hidden = text === ''
}

function currentPageUrl(): string {
  try {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return 'https://mousetail.github.io/20x20/'
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard !== undefined &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path below.
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.append(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    textarea.remove()
    return copied
  } catch {
    return false
  }
}

function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector)
  if (element === null) {
    throw new Error(`Win screen element not found: ${selector}`)
  }
  return element
}
