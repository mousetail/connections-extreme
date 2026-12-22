import type { GameProgress } from '../game/progress.ts'

export interface HudOptions {
  onCenter: () => void
  onShuffle: () => void
  onNewGame: () => void
}

export interface Hud {
  element: HTMLElement
  /** The top tool bar, so features can add controls to it. */
  bar: HTMLElement
  update(progress: GameProgress): void
}

/**
 * Minimal HUD for the M3 prototype.
 *
 * M4 will extend this with the full tool bar, dialogs, and win screen. The
 * container ignores pointer events so only the controls block the canvas.
 */
export function createHud(options: HudOptions): Hud {
  const element = document.createElement('div')
  element.className = 'hud'
  element.innerHTML = `
    <div class="hud-bar">
      <div class="hud-controls">
        <span class="hud-title">Connections Extreme</span>
        <span class="hud-stat" data-stat="mistakes">Mistakes <strong>0</strong></span>
        <span class="hud-stat" data-stat="categories">Categories <strong>0 / --</strong></span>
        <button
          type="button"
          class="hud-button hud-button-icon"
          data-action="center"
          aria-label="Center"
          title="Center"
        ></button>
        <button type="button" class="hud-button" data-action="shuffle">Shuffle</button>
        <button type="button" class="hud-button" data-action="new-game">New game</button>
      </div>
    </div>
    <div class="hud-hint">Drag to move or merge bubbles, and double click to rename or search</div>
    <div class="hud-win" hidden>You win!</div>
  `

  const mistakes = requireElement<HTMLElement>(element, '[data-stat="mistakes"]')
  const bar = requireElement<HTMLElement>(element, '.hud-bar')
  const mistakesValue = requireElement<HTMLElement>(mistakes, 'strong')
  const categories = requireElement<HTMLElement>(
    element,
    '[data-stat="categories"]',
  )
  const categoriesValue = requireElement<HTMLElement>(categories, 'strong')
  const win = requireElement<HTMLElement>(element, '.hud-win')
  const center = requireElement<HTMLButtonElement>(
    element,
    '[data-action="center"]',
  )
  const shuffle = requireElement<HTMLButtonElement>(
    element,
    '[data-action="shuffle"]',
  )
  const newGame = requireElement<HTMLButtonElement>(
    element,
    '[data-action="new-game"]',
  )

  center.addEventListener('click', options.onCenter)
  shuffle.addEventListener('click', options.onShuffle)
  newGame.addEventListener('click', options.onNewGame)

  let lastMistakes = -1
  let lastCompleted = -1
  let lastTotal = -1
  let lastComplete = false

  return {
    element,
    bar,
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

      if (progress.complete !== lastComplete) {
        win.hidden = !progress.complete
        lastComplete = progress.complete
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
