import { MAX_SEARCH_RESULTS, type SearchResult } from '../game/search.ts'
import type { Bubble } from '../game/types.ts'
import type { Camera } from '../render/camera.ts'
import { requireElement } from './dom.ts'
import {
  ARROW_MARGIN,
  clampCenter,
  edgePoint,
  spreadArrows,
  type SearchArrow,
} from './searchLayout.ts'

interface ArrowButton {
  element: HTMLButtonElement
  label: HTMLElement
  glyph: HTMLElement
  width: number
  height: number
  text: string
}

/** Placeholder arrow size before the first measurement, in pixels. */
const ARROW_INITIAL_SIZE = 34

export interface SearchArrowsOptions {
  camera: Camera
  /** Called when an arrow is clicked, with the match's index in `results`. */
  onArrowClick(index: number): void
}

export interface SearchArrows {
  /** A full-viewport layer for off-screen arrows. */
  overlay: HTMLElement
  /** Reposition the arrows for the current matches. Call once per frame. */
  update(results: readonly SearchResult[]): void
}

/** Whether `bubble` is at least partly inside the viewport. */
export function isBubbleVisible(camera: Camera, bubble: Bubble): boolean {
  const screen = camera.worldToScreen(bubble.position)
  const radius = bubble.radius * camera.zoom

  return (
    screen.x + radius >= 0 &&
    screen.x - radius <= camera.viewportWidth &&
    screen.y + radius >= 0 &&
    screen.y - radius <= camera.viewportHeight
  )
}

/**
 * Edge arrows for search matches that are off screen.
 *
 * Each off-screen match gets a pill on the viewport edge pointing at its
 * bubble; clicking one pans to it. Arrows pointing in the same direction are
 * fanned out so each stays clickable.
 */
export function createSearchArrows(options: SearchArrowsOptions): SearchArrows {
  const { camera } = options

  const overlay = document.createElement('div')
  overlay.className = 'search-arrows'

  const buttons = new Map<string, ArrowButton>()
  let results: readonly SearchResult[] = []

  const setArrows = (arrows: readonly SearchArrow[]): void => {
    const seen = new Set<string>()

    for (const arrow of arrows) {
      seen.add(arrow.bubbleId)

      let entry = buttons.get(arrow.bubbleId)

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
          const index = results.findIndex(
            (candidate) => candidate.bubble.id === arrow.bubbleId,
          )
          if (index === -1) return
          options.onArrowClick(index)
        })

        overlay.append(element)
        entry = {
          element,
          label,
          glyph,
          width: ARROW_INITIAL_SIZE,
          height: ARROW_INITIAL_SIZE,
          text: '',
        }
        buttons.set(arrow.bubbleId, entry)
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

    for (const [id, entry] of buttons) {
      if (seen.has(id)) continue
      entry.element.remove()
      buttons.delete(id)
    }
  }

  const update = (nextResults: readonly SearchResult[]): void => {
    results = nextResults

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
      if (isBubbleVisible(camera, bubble)) continue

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

    setArrows(spreadArrows(arrows))
  }

  return { overlay, update }
}
