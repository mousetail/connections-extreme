import {
  MAX_SEARCH_RESULTS,
  normalizeSearchText,
  searchBubbles,
  type SearchResult,
} from '../game/search.ts'
import {
  addSearch,
  loadSearchHistory,
  RECENT_SEARCH_COUNT,
  saveSearchHistory,
} from '../game/searchHistory.ts'
import type { Bubble, GameState } from '../game/types.ts'
import type { PointerController } from '../input/pointer.ts'
import type { Camera } from '../render/camera.ts'
import {
  ARROW_MARGIN,
  clampCenter,
  edgePoint,
  spreadArrows,
  type SearchArrow,
} from './searchLayout.ts'
import { resolveSearchCommit } from './searchCommit.ts'
import type { LastMatch } from './searchFallback.ts'
import { searchShortcut } from './searchShortcut.ts'

export interface SearchOptions {
  state: GameState
  camera: Camera
  pointer: PointerController
  /**
   * Called when a non-empty search is committed (Enter or a history chip).
   * Receives the query saved to history, or the typed query when nothing was
   * saved (zero or too many matches).
   */
  onSearch?: (query: string) => void
  /**
   * Called after the player pauses while typing a non-empty query, whether or
   * not they go on to commit it. Debounced so a burst of keystrokes counts once.
   */
  onPartialSearch?: () => void
}

/** How long the search box must be idle before a partial search is recorded. */
const PARTIAL_SEARCH_DEBOUNCE_MS = 500

export interface Search {
  /** The search controls, meant to be placed in the HUD bar. */
  element: HTMLElement
  /** A full-viewport layer for off-screen arrows. */
  overlay: HTMLElement
  /** Recompute matches after the game state changes (merge, label edit). */
  refresh(): void
  /** Update arrow positions. Call once per frame. */
  update(): void
  focus(): void
}

interface ArrowButton {
  element: HTMLButtonElement
  label: HTMLElement
  glyph: HTMLElement
  width: number
  height: number
  text: string
}

/**
 * Search box for words and player-chosen bubble labels.
 *
 * Matching bubbles that are on screen get a ring from the renderer. Matches
 * that are off screen get an arrow on the viewport edge; clicking an arrow
 * pans to the bubble. Enter cycles through off-screen matches. The last three
 * committed searches are shown next to the box, with the full history in a
 * dropdown.
 */
export function createSearch(options: SearchOptions): Search {
  const { state, camera, pointer, onSearch, onPartialSearch } = options

  const element = document.createElement('div')
  element.className = 'search'
  element.innerHTML = `
    <div class="search-bar">
      <input
        class="search-input"
        type="search"
        placeholder="Search words or labels"
        aria-label="Search words and labels"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
      />
    </div>
    <div class="search-recents" data-field="recents"></div>
    <div class="search-dropdown" id="search-history" data-field="dropdown" hidden></div>
  `

  const inputElement = requireElement<HTMLInputElement>(
    element,
    '.search-input',
  )
  const recents = requireElement<HTMLElement>(element, '[data-field="recents"]')
  const dropdown = requireElement<HTMLElement>(
    element,
    '[data-field="dropdown"]',
  )

  // The overflow toggle lives in the recents row, next to the visible chips.
  const dropdownToggle = document.createElement('button')
  dropdownToggle.type = 'button'
  dropdownToggle.className = 'search-dropdown-toggle'
  dropdownToggle.dataset.field = 'dropdown-toggle'
  dropdownToggle.setAttribute('aria-label', 'Show all recent searches')
  dropdownToggle.setAttribute('aria-controls', 'search-history')
  dropdownToggle.setAttribute('aria-expanded', 'false')
  dropdownToggle.innerHTML =
    'Recent searches <span class="search-dropdown-caret" aria-hidden="true">▾</span>'
  dropdownToggle.hidden = true

  const overlay = document.createElement('div')
  overlay.className = 'search-arrows'

  let history = loadSearchHistory()
  let results: SearchResult[] = []
  let query = ''
  let commitIndex = 0
  let lastMatch: LastMatch | null = null
  const arrowButtons = new Map<string, ArrowButton>()

  const focusSearch = (): void => {
    inputElement.focus()
    inputElement.select()
  }

  const isBubbleVisible = (bubble: Bubble): boolean => {
    const screen = camera.worldToScreen(bubble.position)
    const radius = bubble.radius * camera.zoom

    return (
      screen.x + radius >= 0 &&
      screen.x - radius <= camera.viewportWidth &&
      screen.y + radius >= 0 &&
      screen.y - radius <= camera.viewportHeight
    )
  }

  const refreshMatches = (): void => {
    const nextQuery = inputElement.value

    if (nextQuery !== query) {
      query = nextQuery
      commitIndex = 0
    }

    results = searchBubbles(state, query)

    if (lastMatch !== null && !state.bubbles.includes(lastMatch.result.bubble)) {
      lastMatch = null
    }

    const hasQuery = normalizeSearchText(query) !== ''
    const noMatches = hasQuery && results.length === 0

    if (noMatches) {
      inputElement.setAttribute('aria-invalid', 'true')
    } else {
      inputElement.removeAttribute('aria-invalid')
    }

    if (results.length === 1) {
      const only = results[0]
      if (only !== undefined) lastMatch = { result: only, query }
    } else if (results.length > 1 || !hasQuery) {
      lastMatch = null
    }

    const show =
      results.length > 0 && results.length <= MAX_SEARCH_RESULTS
    pointer.setSearchIds(
      show ? results.map((result) => result.bubble.id) : [],
    )
  }

  const openDropdown = (): void => {
    dropdown.hidden = false
    dropdownToggle.setAttribute('aria-expanded', 'true')
  }

  const closeDropdown = (): void => {
    dropdown.hidden = true
    dropdownToggle.setAttribute('aria-expanded', 'false')
  }

  const createHistoryButton = (
    entry: string,
    className: string,
  ): HTMLButtonElement => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.textContent = entry
    button.title = entry

    button.addEventListener('click', () => {
      inputElement.value = entry
      closeDropdown()
      commit()
      inputElement.focus()
    })

    return button
  }

  const renderHistory = (): void => {
    recents.replaceChildren()
    const recent = history.slice(0, RECENT_SEARCH_COUNT)
    recents.hidden = recent.length === 0

    for (const entry of recent) {
      recents.append(createHistoryButton(entry, 'search-recent'))
    }

    dropdown.replaceChildren()
    for (const entry of history) {
      dropdown.append(createHistoryButton(entry, 'search-dropdown-item'))
    }

    // Only offer the overflow menu when there are more searches than chips.
    dropdownToggle.hidden = history.length <= RECENT_SEARCH_COUNT
    if (dropdownToggle.hidden) closeDropdown()
    recents.append(dropdownToggle)
  }

  const recordHistory = (value: string): void => {
    history = addSearch(history, value)
    saveSearchHistory(history)
    renderHistory()
  }

  const commit = (): void => {
    const value = inputElement.value.trim()
    if (value === '') return

    closeDropdown()
    refreshMatches()

    const outcome = resolveSearchCommit(value, query, results, lastMatch)
    if (outcome.historyEntry !== null) recordHistory(outcome.historyEntry)
    onSearch?.(outcome.historyEntry ?? value)

    const matches = outcome.matches
    if (matches === null) return

    const count = matches.length

    for (let offset = 0; offset < count; offset += 1) {
      const index = (commitIndex + offset) % count
      const match = matches[index]
      if (match === undefined) continue
      const bubble = match.bubble

      if (!isBubbleVisible(bubble)) {
        camera.focusOn(bubble.position)
        commitIndex = (index + 1) % count
        return
      }
    }

    // Every match is already on screen; leave the camera alone.
    commitIndex = 0
  }

  const clear = (): void => {
    inputElement.value = ''
    refreshMatches()
    closeDropdown()
  }

  const setArrows = (arrows: readonly SearchArrow[]): void => {
    const seen = new Set<string>()

    for (const arrow of arrows) {
      seen.add(arrow.bubbleId)

      let entry = arrowButtons.get(arrow.bubbleId)

      if (entry === undefined) {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = 'search-arrow'
        element.innerHTML = `
          <span class="search-arrow-label"></span>
          <span class="search-arrow-glyph" aria-hidden="true">➤</span>
        `

        const label = requireElement<HTMLElement>(
          element,
          '.search-arrow-label',
        )
        const glyph = requireElement<HTMLElement>(
          element,
          '.search-arrow-glyph',
        )

        element.addEventListener('click', () => {
          const result = results.find(
            (candidate) => candidate.bubble.id === arrow.bubbleId,
          )
          if (result === undefined) return

          camera.focusOn(result.bubble.position)
          const index = results.indexOf(result)
          commitIndex = (index + 1) % results.length
        })

        overlay.append(element)
        entry = {
          element,
          label,
          glyph,
          width: 34,
          height: 34,
          text: '',
        }
        arrowButtons.set(arrow.bubbleId, entry)
      }

      if (entry.text !== arrow.label) {
        entry.text = arrow.label
        entry.label.textContent = arrow.label
        entry.element.title = arrow.label
        entry.element.setAttribute('aria-label', `Go to ${arrow.label}`)

        // Measure once per label change so the pill can be kept on screen.
        entry.width = entry.element.offsetWidth
        entry.height = entry.element.offsetHeight
      }

      entry.glyph.style.transform = `rotate(${arrow.angle}rad)`
      entry.element.style.flexDirection =
        Math.cos(arrow.angle) < 0 ? 'row-reverse' : 'row'

      const x = clampCenter(
        arrow.x,
        entry.width / 2,
        camera.viewportWidth,
        ARROW_MARGIN,
      )
      const y = clampCenter(
        arrow.y,
        entry.height / 2,
        camera.viewportHeight,
        ARROW_MARGIN,
      )

      entry.element.style.left = `${x}px`
      entry.element.style.top = `${y}px`
    }

    for (const [id, entry] of arrowButtons) {
      if (seen.has(id)) continue
      entry.element.remove()
      arrowButtons.delete(id)
    }
  }

  const update = (): void => {
    if (results.length === 0 || results.length > MAX_SEARCH_RESULTS) {
      setArrows([])
      return
    }

    const width = camera.viewportWidth
    const height = camera.viewportHeight

    if (width <= 1 || height <= 1) {
      setArrows([])
      return
    }

    const arrows: SearchArrow[] = []

    for (const result of results) {
      const bubble = result.bubble
      if (isBubbleVisible(bubble)) continue

      const screen = camera.worldToScreen(bubble.position)
      const dx = screen.x - width / 2
      const dy = screen.y - height / 2
      const angle = Math.atan2(dy, dx)
      const point = edgePoint(
        width / 2,
        height / 2,
        dx,
        dy,
        Math.max(1, width / 2 - ARROW_MARGIN),
        Math.max(1, height / 2 - ARROW_MARGIN),
      )

      arrows.push({
        bubbleId: bubble.id,
        x: point.x,
        y: point.y,
        angle,
        label: result.matchedText,
      })
    }

    const spread = spreadArrows(arrows)

    setArrows(spread)
  }

  let partialTimer: number | null = null

  const schedulePartialSearch = (): void => {
    if (partialTimer !== null) clearTimeout(partialTimer)
    partialTimer = window.setTimeout(() => {
      partialTimer = null
      if (inputElement.value.trim() !== '') onPartialSearch?.()
    }, PARTIAL_SEARCH_DEBOUNCE_MS)
  }

  const handleInput = (): void => {
    refreshMatches()
    schedulePartialSearch()
  }

  inputElement.addEventListener('input', handleInput)

  document.addEventListener('keydown', (event) => {
    const action = searchShortcut(event)
    if (action === null) return

    const target = event.target
    const isSearchInput = target === inputElement

    // Let other text fields handle their own typing. Ctrl/Cmd+F still works
    // from the search box itself so it can select the current query.
    if (isEditableTarget(target) && !(isSearchInput && action.type === 'focus')) {
      return
    }

    // Space activates a focused button; don't turn it into a search query.
    if (action.type === 'type' && action.text === ' ' && isButtonTarget(target)) {
      return
    }

    // Never steal keys from an open modal, such as the bubble editor.
    if (hasOpenModal()) return

    event.preventDefault()

    if (action.type === 'focus') {
      focusSearch()
      return
    }

    focusSearch()
    inputElement.setRangeText(action.text, 0, inputElement.value.length, 'end')
    handleInput()
  })

  inputElement.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      clear()
    }
  })

  dropdownToggle.addEventListener('click', () => {
    if (dropdown.hidden) openDropdown()
    else closeDropdown()
  })

  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || dropdown.hidden) return

    event.preventDefault()
    closeDropdown()
    inputElement.focus()
  })

  document.addEventListener('pointerdown', (event) => {
    if (dropdown.hidden) return
    if (event.target instanceof Node && element.contains(event.target)) return
    closeDropdown()
  })

  renderHistory()
  refreshMatches()

  return {
    element,
    overlay,
    refresh: refreshMatches,
    update,
    focus: focusSearch,
  }
}

function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector)
  if (element === null) {
    throw new Error(`Search element not found: ${selector}`)
  }
  return element
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.matches('input, textarea, select')
}

function isButtonTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('button, a[href], summary, [role="button"]') !== null
  )
}

/**
 * Whether a modal dialog is currently open.
 *
 * A hidden modal (such as the win screen after "View board") stays in the DOM,
 * so presence alone is not enough: the element must also be visible.
 */
function hasOpenModal(): boolean {
  for (const modal of document.querySelectorAll('[aria-modal="true"]')) {
    if (modal.closest('[hidden]') === null) return true
  }
  return false
}
