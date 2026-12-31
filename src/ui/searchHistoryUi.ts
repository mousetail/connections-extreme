import {
  addSearch,
  loadSearchHistory,
  RECENT_SEARCH_COUNT,
  saveSearchHistory,
} from '../game/searchHistory.ts'

export interface SearchHistoryUiOptions {
  /** The search box, so clicking inside it keeps the dropdown open. */
  container: HTMLElement
  /** Called when the player picks a history entry. */
  onSelect(entry: string): void
  /** Called when Escape closes the dropdown, to restore focus. */
  onDismiss(): void
}

export interface SearchHistoryUi {
  /** The recents row: chips plus the overflow toggle. */
  element: HTMLElement
  /** The dropdown panel listing the full history. */
  dropdown: HTMLElement
  /** Add `value` to the history and re-render. */
  record(value: string): void
  /** Close the dropdown if it is open. */
  close(): void
}

/**
 * Recent-search chips and the full-history dropdown.
 *
 * The last few committed searches are shown next to the box; an overflow toggle
 * reveals the complete history.
 */
export function createSearchHistoryUi(
  options: SearchHistoryUiOptions,
): SearchHistoryUi {
  const element = document.createElement('div')
  element.className = 'search-recents'

  const dropdown = document.createElement('div')
  dropdown.className = 'search-dropdown'
  dropdown.id = 'search-history'
  dropdown.hidden = true

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'search-dropdown-toggle'
  toggle.setAttribute('aria-label', 'Show all recent searches')
  toggle.setAttribute('aria-controls', 'search-history')
  toggle.setAttribute('aria-expanded', 'false')
  toggle.innerHTML =
    'Recent searches <span class="search-dropdown-caret" aria-hidden="true">▾</span>'
  toggle.hidden = true

  let history = loadSearchHistory()

  const openDropdown = (): void => {
    dropdown.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
  }

  const closeDropdown = (): void => {
    dropdown.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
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
      closeDropdown()
      options.onSelect(entry)
    })

    return button
  }

  const render = (): void => {
    element.replaceChildren()
    const recent = history.slice(0, RECENT_SEARCH_COUNT)
    element.hidden = recent.length === 0

    for (const entry of recent) {
      element.append(createHistoryButton(entry, 'search-recent'))
    }

    dropdown.replaceChildren()
    for (const entry of history) {
      dropdown.append(createHistoryButton(entry, 'search-dropdown-item'))
    }

    // Only offer the overflow menu when there are more searches than chips.
    toggle.hidden = history.length <= RECENT_SEARCH_COUNT
    if (toggle.hidden) closeDropdown()
    element.append(toggle)
  }

  const record = (value: string): void => {
    history = addSearch(history, value)
    saveSearchHistory(history)
    render()
  }

  const handleEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || dropdown.hidden) return
    event.preventDefault()
    closeDropdown()
    options.onDismiss()
  }

  toggle.addEventListener('click', () => {
    if (dropdown.hidden) openDropdown()
    else closeDropdown()
  })

  element.addEventListener('keydown', handleEscape)
  dropdown.addEventListener('keydown', handleEscape)

  document.addEventListener('pointerdown', (event) => {
    if (dropdown.hidden) return
    if (event.target instanceof Node && options.container.contains(event.target)) {
      return
    }
    closeDropdown()
  })

  render()

  return { element, dropdown, record, close: closeDropdown }
}
