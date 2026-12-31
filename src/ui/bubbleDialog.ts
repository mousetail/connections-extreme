import { WORDS_PER_CATEGORY } from '../game/constants.ts'
import type { Bubble } from '../game/types.ts'
import { borderColor } from '../render/colors.ts'
import { hashString } from '../util/hash.ts'
import { createModal, requireElement } from './dom.ts'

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

  const modal = createModal({
    className: 'dialog-backdrop dialog-backdrop-clear',
    html: `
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
    `,
    onClose: options.onClose,
  })

  const labelInput = requireElement<HTMLInputElement>(
    modal.element,
    '[data-field="label"]',
  )
  const colourField = requireElement<HTMLElement>(
    modal.element,
    '[data-field="colour"]',
  )
  const swatches = requireElement<HTMLElement>(
    modal.element,
    '[data-field="swatches"]',
  )
  const actions = requireElement<HTMLElement>(
    modal.element,
    '[data-field="actions"]',
  )
  const revealButton = requireElement<HTMLButtonElement>(
    modal.element,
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

  revealButton.addEventListener('click', () => {
    emit(true)
    modal.close()
  })

  // Enter in the name field commits, matching the live-edit behaviour.
  modal.element.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target === labelInput) {
      event.preventDefault()
      modal.close()
    }
  })

  return {
    element: modal.element,
    box: modal.box,
    focus(): void {
      labelInput.focus()
      labelInput.select()
    },
    close: modal.close,
  }
}

/** Index of the swatch closest to `hue`. */
function closestSwatch(hue: number): number {
  const normalized = ((hue % 360) + 360) % 360
  return Math.round(normalized / 45) % SWATCH_HUES.length
}

/** Stable default hue for a bubble that has not been coloured yet. */
function defaultHue(bubble: Bubble): number {
  return Math.abs(hashString(bubble.id)) % 360
}
