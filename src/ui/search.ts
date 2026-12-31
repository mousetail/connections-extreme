import {
  MAX_SEARCH_RESULTS,
  normalizeSearchText,
  searchBubbles,
  type SearchResult,
} from '../game/search.ts'
import type { GameState } from '../game/types.ts'
import type { PointerController } from '../input/pointer.ts'
import type { Camera } from '../render/camera.ts'
import { isButtonTarget, isEditableTarget, requireElement } from './dom.ts'
import { createSearchArrows, isBubbleVisible } from './searchArrows.ts'
import { resolveSearchCommit } from './searchCommit.ts'
import type { LastMatch } from './searchFallback.ts'
import { createSearchHistoryUi } from './searchHistoryUi.ts'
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
  `

  const inputElement = requireElement<HTMLInputElement>(
    element,
    '.search-input',
  )

  let results: SearchResult[] = []
  let query = ''
  let commitIndex = 0
  let lastMatch: LastMatch | null = null
  let partialTimer: number | null = null

  const cancelPartialSearch = (): void => {
    if (partialTimer !== null) {
      clearTimeout(partialTimer)
      partialTimer = null
    }
  }

  const focusSearch = (): void => {
    inputElement.focus()
    inputElement.select()
  }

  const history = createSearchHistoryUi({
    container: element,
    onSelect(entry) {
      inputElement.value = entry
      commit()
      inputElement.focus()
    },
    onDismiss() {
      inputElement.focus()
    },
  })
  element.append(history.element, history.dropdown)

  const arrows = createSearchArrows({
    camera,
    onArrowClick(index) {
      const result = results[index]
      if (result === undefined) return
      camera.focusOn(result.bubble.position)
      commitIndex = (index + 1) % results.length
    },
  })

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

  const commit = (): void => {
    const value = inputElement.value.trim()
    if (value === '') return

    cancelPartialSearch()
    history.close()
    refreshMatches()

    const outcome = resolveSearchCommit(value, results, lastMatch)
    if (outcome.historyEntry !== null) history.record(outcome.historyEntry)
    onSearch?.(outcome.historyEntry ?? value)

    const matches = outcome.matches
    if (matches === null) return

    const count = matches.length

    for (let offset = 0; offset < count; offset += 1) {
      const index = (commitIndex + offset) % count
      const match = matches[index]
      if (match === undefined) continue
      const bubble = match.bubble

      if (!isBubbleVisible(camera, bubble)) {
        camera.focusOn(bubble.position)
        commitIndex = (index + 1) % count
        return
      }
    }

    // Every match is already on screen; leave the camera alone.
    commitIndex = 0
  }

  const clear = (): void => {
    cancelPartialSearch()
    inputElement.value = ''
    refreshMatches()
    history.close()
  }

  const update = (): void => {
    arrows.update(results)
  }

  const schedulePartialSearch = (): void => {
    cancelPartialSearch()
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

  refreshMatches()

  return {
    element,
    overlay: arrows.overlay,
    refresh: refreshMatches,
    update,
    focus: focusSearch,
  }
}

/**
 * Whether a modal dialog is currently open.
 *
 * A hidden modal (such as the win screen after "View board") stays in the DOM,
 * so presence alone is not enough: the element must also be visible.
 */
function hasOpenModal(): boolean {
  const modals = document.querySelectorAll('[aria-modal="true"]')
  return Array.from(modals).some((modal) => modal.closest('[hidden]') === null)
}
