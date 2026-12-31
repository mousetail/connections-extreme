import { WORDS_PER_CATEGORY } from '../game/constants.ts'
import type { Bubble } from '../game/types.ts'
import { borderColor } from '../render/colors.ts'

/** Evenly spaced hues offered by the colour swatches. */
const SWATCH_HUES = Array.from({ length: 8 }, (_, index) => index * 45)

export interface BubbleDialogResult {
  label: string | null
  /** Chosen hue, or `null` when the bubble keeps its colour unchanged. */
  hue: number | null
  /** Whether `hue` was picked by the player rather than left automatic. */
  hueManual: boolean
  reveal: boolean
}

export interface BubbleDialogOptions {
  bubble: Bubble
  /** Called whenever the player edits the name or colour, or reveals. */
  onChange(result: BubbleDialogResult): void
  /** Called when the player picks a different colour swatch. */
  onColorChange?(): void
  /** Called when the dialog closes. */
  onClose?(): void
}

export interface BubbleDialog {
  element: HTMLElement
  /** The dialog box itself, used to measure the attached panel. */
  box: HTMLElement
  focus(): void
  close(): void
}

/**
 * Compact modal for naming a group and choosing its hue.
 *
 * Changes are applied live as the player types or picks a colour, so there are
 * no Save/Cancel buttons. Escape, Enter, or a click on the backdrop closes the
 * dialog.
 */
export function createBubbleDialog(
  options: BubbleDialogOptions,
): BubbleDialog {
  const { bubble } = options
  const wordCount = bubble.wordIds.length
  const isFull = wordCount >= WORDS_PER_CATEGORY

  const element = document.createElement('div')
  element.className = 'dialog-backdrop dialog-backdrop-clear'
  element.innerHTML = `
    <div class="dialog dialog-compact dialog-attached" role="dialog" aria-modal="true" aria-label="Edit bubble">
      <div class="dialog-body">
        <label class="dialog-field">
          <span class="dialog-label">Name</span>
          <input class="dialog-input" type="text" data-field="label" maxlength="40" placeholder="Category name" />
        </label>
        <div class="dialog-field" data-field="colour">
          <span class="dialog-label">Colour</span>
          <div class="dialog-colour">
            <div class="dialog-swatches" data-field="swatches" role="group" aria-label="Colour"></div>
          </div>
        </div>
      </div>
      <div class="dialog-actions" data-field="actions" hidden>
        <button type="button" class="dialog-button" data-action="reveal">Reveal category</button>
      </div>
    </div>
  `

  const labelInput = requireElement<HTMLInputElement>(
    element,
    '[data-field="label"]',
  )
  const box = requireElement<HTMLElement>(element, '.dialog')
  const colourField = requireElement<HTMLElement>(
    element,
    '[data-field="colour"]',
  )
  const swatches = requireElement<HTMLElement>(element, '[data-field="swatches"]')
  const actions = requireElement<HTMLElement>(element, '[data-field="actions"]')
  const revealButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="reveal"]',
  )

  labelInput.value = bubble.label ?? ''
  const originalHue = bubble.hue
  const originalHueManual = bubble.hueManual === true
  let hue = bubble.hue ?? defaultHue(bubble)
  let hueManual = originalHueManual
  let selected = closestSwatch(hue)

  // A completed category cannot be recoloured, so its colour picker is hidden
  // and the dialog leaves the existing hue untouched.
  colourField.hidden = isFull
  actions.hidden = !isFull || bubble.revealed

  const result = (reveal: boolean): BubbleDialogResult => {
    const label = labelInput.value.trim()
    return {
      label: label === '' ? null : label,
      hue: isFull ? originalHue : hue,
      hueManual: isFull ? originalHueManual : hueManual,
      reveal,
    }
  }

  const emit = (reveal = false): void => {
    options.onChange(result(reveal))
  }

  const swatchButtons = SWATCH_HUES.map((swatchHue) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'dialog-swatch'
    button.setAttribute('aria-label', `Hue ${swatchHue}`)
    button.style.background = borderColor(swatchHue, wordCount)
    swatches.append(button)
    return button
  })

  const updateSwatches = (): void => {
    swatchButtons.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(index === selected))
    })
  }

  swatchButtons.forEach((button, index) => {
    button.addEventListener('click', () => {
      const swatchHue = SWATCH_HUES[index]
      if (swatchHue === undefined) return
      const changed = swatchHue !== hue
      hue = swatchHue
      hueManual = true
      selected = index
      updateSwatches()
      emit()
      if (changed) options.onColorChange?.()
    })
  })

  updateSwatches()

  // A group without a hue (for example from an older save) gets the stable
  // default shown in the dialog, so the preview and the bubble agree. A
  // completed category keeps whatever hue it already has.
  if (bubble.hue === null && !isFull) emit()

  labelInput.addEventListener('input', () => emit())

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const close = (): void => {
    element.remove()
    previousFocus?.focus()
    options.onClose?.()
  }

  revealButton.addEventListener('click', () => {
    emit(true)
    close()
  })

  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) close()
  })

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }

    if (event.key === 'Enter' && event.target === labelInput) {
      event.preventDefault()
      close()
      return
    }

    if (event.key === 'Tab') {
      const items = focusableElements(element)
      const first = items[0]
      const last = items[items.length - 1]
      if (first === undefined || last === undefined) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  })

  return {
    element,
    box,
    focus(): void {
      labelInput.focus()
      labelInput.select()
    },
    close,
  }
}

function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector)
  if (element === null) {
    throw new Error(`Dialog element not found: ${selector}`)
  }
  return element
}

function focusableElements(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([hidden]), input, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (element) =>
      !element.hasAttribute('disabled') && element.closest('[hidden]') === null,
  )
}

/** Index of the swatch closest to `hue`. */
function closestSwatch(hue: number): number {
  const normalized = ((hue % 360) + 360) % 360
  return Math.round(normalized / 45) % SWATCH_HUES.length
}

/** Stable default hue for a bubble that has not been coloured yet. */
function defaultHue(bubble: Bubble): number {
  let hash = 0
  for (let index = 0; index < bubble.id.length; index += 1) {
    hash = (hash * 31 + bubble.id.charCodeAt(index)) | 0
  }
  return Math.abs(hash) % 360
}
