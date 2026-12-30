import type { GameProgress } from '../game/progress.ts'

export interface HudOptions {
  onCenter: () => void
  onShuffle: () => void
  onNewGame: () => void
  onShowResults: () => void
}

export interface Hud {
  element: HTMLElement
  /**
   * The collapsible menu panel, so features can add controls to it. On desktop
   * it sits in the tool bar; on mobile it is revealed by the hamburger toggle.
   */
  menu: HTMLElement
  /** Show or hide the Results button (available once the game is won). */
  setResultsAvailable(available: boolean): void
  update(progress: GameProgress): void
}

/**
 * Minimal HUD for the M3 prototype.
 *
 * The win screen is a separate overlay managed by the app. The container
 * ignores pointer events so only the controls block the canvas.
 */
export function createHud(options: HudOptions): Hud {
  const element = document.createElement('div')
  element.className = 'hud'
  element.innerHTML = `
    <div class="hud-bar">
      <button
        type="button"
        class="hud-menu-toggle"
        data-action="menu"
        aria-label="Menu"
        aria-expanded="false"
        aria-controls="hud-menu"
      >
        <span class="hud-menu-icon" aria-hidden="true"></span>
      </button>
      <div class="hud-status">
        <span class="hud-title">Connections Extreme</span>
        <span class="hud-stat" data-stat="mistakes">Mistakes <strong>0</strong></span>
        <span class="hud-stat" data-stat="categories">Categories <strong>0 / --</strong></span>
      </div>
      <div class="hud-menu" id="hud-menu">
        <div class="hud-actions">
          <button
            type="button"
            class="hud-button hud-button-icon"
            data-action="center"
            aria-label="Center"
            title="Center"
          ></button>
          <button type="button" class="hud-button" data-action="shuffle">Shuffle</button>
          <button type="button" class="hud-button" data-action="results" hidden>Results</button>
          <button type="button" class="hud-button" data-action="new-game">New game</button>
        </div>
        <p class="hud-menu-hint">Double tap to view word details</p>
      </div>
    </div>
    <div class="hud-hint">Drag to move or merge bubbles, and double click to rename or search</div>
  `

  const mistakes = requireElement<HTMLElement>(element, '[data-stat="mistakes"]')
  const bar = requireElement<HTMLElement>(element, '.hud-bar')
  const menu = requireElement<HTMLElement>(element, '.hud-menu')
  const menuToggle = requireElement<HTMLButtonElement>(
    element,
    '[data-action="menu"]',
  )
  const mistakesValue = requireElement<HTMLElement>(mistakes, 'strong')
  const categories = requireElement<HTMLElement>(
    element,
    '[data-stat="categories"]',
  )
  const categoriesValue = requireElement<HTMLElement>(categories, 'strong')
  const center = requireElement<HTMLButtonElement>(
    element,
    '[data-action="center"]',
  )
  const shuffle = requireElement<HTMLButtonElement>(
    element,
    '[data-action="shuffle"]',
  )
  const results = requireElement<HTMLButtonElement>(
    element,
    '[data-action="results"]',
  )
  const newGame = requireElement<HTMLButtonElement>(
    element,
    '[data-action="new-game"]',
  )

  const setMenuOpen = (open: boolean): void => {
    bar.classList.toggle('hud-menu-open', open)
    menuToggle.setAttribute('aria-expanded', String(open))
  }

  const closeMenu = (): void => setMenuOpen(false)

  menuToggle.addEventListener('click', () => {
    setMenuOpen(!bar.classList.contains('hud-menu-open'))
  })

  // Collapse the menu after an action so the board is visible again.
  center.addEventListener('click', () => {
    closeMenu()
    options.onCenter()
  })
  shuffle.addEventListener('click', () => {
    closeMenu()
    options.onShuffle()
  })
  results.addEventListener('click', () => {
    closeMenu()
    options.onShowResults()
  })
  newGame.addEventListener('click', () => {
    closeMenu()
    options.onNewGame()
  })

  // Tapping outside the bar dismisses the menu.
  document.addEventListener('pointerdown', (event) => {
    if (!bar.classList.contains('hud-menu-open')) return
    if (event.target instanceof Node && bar.contains(event.target)) return
    closeMenu()
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    if (!bar.classList.contains('hud-menu-open')) return

    const target = event.target
    if (
      target instanceof HTMLElement &&
      target.matches('input, textarea, select')
    ) {
      return
    }

    closeMenu()
  })

  let lastMistakes = -1
  let lastCompleted = -1
  let lastTotal = -1

  return {
    element,
    menu,
    setResultsAvailable(available: boolean): void {
      results.hidden = !available
    },
    update(progress: GameProgress): void {
      if (progress.mistakes !== lastMistakes) {
        mistakesValue.textContent = String(progress.mistakes)

        if (lastMistakes >= 0) {
          mistakes.classList.remove('flash')
          // Force a reflow so the animation can restart.
          void mistakes.offsetWidth
          mistakes.classList.add('flash')
        }

        lastMistakes = progress.mistakes
      }

      if (
        progress.completedCategories !== lastCompleted ||
        progress.totalCategories !== lastTotal
      ) {
        categoriesValue.textContent = `${progress.completedCategories} / ${progress.totalCategories}`
        lastCompleted = progress.completedCategories
        lastTotal = progress.totalCategories
      }
    },
  }
}

function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector)
  if (element === null) {
    throw new Error(`HUD element not found: ${selector}`)
  }
  return element
}
