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

export interface SearchOptions {
  state: GameState
  camera: Camera
  pointer: PointerController
}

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
  const { state, camera, pointer } = options

  const element = document.createElement('div')
  element.className = 'search'
  element.innerHTML = `
    <div class="search-row">
      <input
        class="search-input"
        type="search"
        placeholder="Search words or labels"
        aria-label="Search words and labels"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
      />
      <div class="search-recents" data-field="recents"></div>
      <button
        type="button"
        class="search-dropdown-toggle"
        data-field="dropdown-toggle"
        aria-label="Show all searches"
        aria-controls="search-history"
        aria-expanded="false"
        hidden
      >▾</button>
    </div>
    <span
      class="search-status"
      data-field="status"
      role="status"
      aria-live="polite"
    ></span>
    <div class="search-dropdown" id="search-history" data-field="dropdown" hidden></div>
  `

  const inputElement = requireElement<HTMLInputElement>(
    element,
    '.search-input',
  )
  const recents = requireElement<HTMLElement>(element, '[data-field="recents"]')
  const dropdownToggle = requireElement<HTMLButtonElement>(
    element,
    '[data-field="dropdown-toggle"]',
  )
  const dropdown = requireElement<HTMLElement>(
    element,
    '[data-field="dropdown"]',
  )
  const status = requireElement<HTMLElement>(element, '[data-field="status"]')

  const overlay = document.createElement('div')
  overlay.className = 'search-arrows'

  let history = loadSearchHistory()
  let results: SearchResult[] = []
  let query = ''
  let commitIndex = 0
  const arrowButtons = new Map<string, ArrowButton>()

  const setStatus = (message: string | null): void => {
    const text = message ?? ''
    status.textContent = text
    status.title = text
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

    const show =
      results.length > 0 && results.length <= MAX_SEARCH_RESULTS
    pointer.setSearchIds(
      show ? results.map((result) => result.bubble.id) : [],
    )

    if (normalizeSearchText(query) === '') {
      setStatus(null)
    } else if (results.length === 0) {
      setStatus('No matches')
    } else if (results.length > MAX_SEARCH_RESULTS) {
      setStatus(`Too many matches (${results.length}) — keep typing`)
    } else {
      setStatus(null)
    }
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

    dropdownToggle.hidden = history.length === 0
    if (history.length === 0) closeDropdown()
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
    recordHistory(value)
    refreshMatches()

    if (results.length === 0 || results.length > MAX_SEARCH_RESULTS) return

    const count = results.length

    for (let offset = 0; offset < count; offset += 1) {
      const index = (commitIndex + offset) % count
      const bubble = results[index].bubble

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

  inputElement.addEventListener('input', refreshMatches)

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
    focus(): void {
      inputElement.focus()
      inputElement.select()
    },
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
