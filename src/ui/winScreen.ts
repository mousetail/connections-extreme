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
import { requireElement } from './dom.ts'
import {
  buildTimeline,
  formatShareText,
  timelineMaxMerges,
  type TimelineEntry,
} from './winScreenModel.ts'

interface WinScreenLink {
  label: string
  href: string
  /** Optional 512x64 thumbnail, relative to the site root. */
  image?: string
}

/**
 * "More from the mousetail" links shown at the bottom of the victory screen.
 * Thumbnails are pre-cropped 512x64 banners served from `public/links`.
 */
const WIN_SCREEN_LINKS: readonly WinScreenLink[] = [
  {
    label: 'Bluesky',
    href: 'https://bsky.app/profile/themousetail.bsky.social',
    image: 'links/bsky.png',
  },
  {
    label: 'Fairy Chess',
    href: 'https://fairy-chess.com',
    image: 'links/fairy-chess.png',
  },
  {
    label: 'Travel Deckbuilder',
    href: 'https://mousetail.github.io/travel-deckbuilder/',
    image: 'links/travel-deckbuilder.png',
  },
  {
    label: 'How Normal Am I',
    href: 'https://mousetail.github.io/how-normal-am-i/',
    image: 'links/how-normal-am-i.png',
  },
  {
    label: 'Improv or Dream',
    href: 'https://mousetail.github.io/improv-or-dream/',
    image: 'links/improv-or-dream.png',
  },
  {
    label: 'mousetail.nl',
    href: 'https://mousetail.nl',
    image: 'links/mousetail.png',
  },
]

export interface WinScreenOptions {
  state: GameState
  /** Current analytics counters; read on every render so reuse stays fresh. */
  stats(): AnalyticsStats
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
}

/**
 * Full victory overlay: summary statistics, a category completion timeline
 * compared with the median player, and a shareable result.
 */
export function createWinScreen(options: WinScreenOptions): WinScreen {
  const { state } = options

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

      <section class="win-links">
        <h2 class="win-section-title">Check my other stuff also</h2>
        <ul class="win-links-list" data-field="links"></ul>
      </section>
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
  const linksList = requireElement<HTMLElement>(element, '[data-field="links"]')

  for (const link of WIN_SCREEN_LINKS) {
    linksList.append(renderLink(link))
  }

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

  const renderStats = (): void => {
    const stats = options.stats()
    const completionMerges = latestCompletionMerges(state)
    subtitle.textContent =
      completionMerges === null
        ? `All ${state.enabledCategories.length} categories completed`
        : `All ${state.enabledCategories.length} categories completed in ${completionMerges} merges`
    mergesValue.textContent = String(totalMergeCount(state))
    mistakesValue.textContent = String(state.mistakes)
    dragsValue.textContent = String(stats.dragsWithoutMerge)
    searchesValue.textContent = String(stats.searches)
  }

  const render = (): void => {
    renderStats()
    renderTimeline()
  }

  render()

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
    // The focused control is now hidden; drop focus so it does not linger on it.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }

  hideButton.addEventListener('click', hide)
  newGameButton.addEventListener('click', () => options.onNewGame())

  let statusTimer: number | undefined
  copyButton.addEventListener('click', () => {
    const text = formatShareText(
      state,
      options.stats(),
      options.url ?? currentPageUrl(),
    )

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
      render()
    },
  }
}

function renderLink(link: WinScreenLink): HTMLLIElement {
  const item = document.createElement('li')
  item.className = 'win-link'

  const anchor = document.createElement('a')
  anchor.className = 'win-link-anchor'
  anchor.href = link.href
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'

  if (link.image !== undefined) {
    const thumb = document.createElement('img')
    thumb.className = 'win-link-thumb'
    thumb.src = link.image
    thumb.alt = ''
    thumb.width = 512
    thumb.height = 64
    // Fall back to a text-only card if the banner is missing.
    thumb.addEventListener('error', () => {
      thumb.remove()
      item.classList.add('win-link-no-thumb')
    })
    anchor.append(thumb)
  } else {
    item.classList.add('win-link-no-thumb')
  }

  const label = document.createElement('span')
  label.className = 'win-link-label'
  label.textContent = link.label
  anchor.append(label)

  item.append(anchor)
  return item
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
  times.textContent = [yourText, medianText, completedText]
    .filter((text) => text !== '')
    .join(' · ')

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
