import type { GameProgress } from '../game/progress.ts'

export interface HudOptions {
  onCenter: () => void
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
      <span class="hud-title">20 by 20</span>
      <span class="hud-stat" data-stat="mistakes">Mistakes <strong>0</strong></span>
      <span class="hud-stat" data-stat="categories">Categories <strong>0 / 20</strong></span>
      <button type="button" class="hud-button" data-action="center">Center</button>
      <button type="button" class="hud-button" data-action="new-game">New game</button>
    </div>
    <div class="hud-hint">Drag bubbles to merge · Scroll to zoom · Drag background to pan</div>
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
  const newGame = requireElement<HTMLButtonElement>(
    element,
    '[data-action="new-game"]',
  )

  center.addEventListener('click', options.onCenter)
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
