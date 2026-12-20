import { WORDS_PER_CATEGORY } from '../game/constants.ts'
import type { Bubble } from '../game/types.ts'
import { borderColor } from '../render/colors.ts'

export interface BubbleDialogResult {
  label: string | null
  hue: number
  reveal: boolean
}

export interface BubbleDialogOptions {
  bubble: Bubble
  onSave(result: BubbleDialogResult): void
  onCancel(): void
}

export interface BubbleDialog {
  element: HTMLElement
  focus(): void
  close(): void
}

/**
 * Modal for naming a bubble, choosing its hue, and (when full) revealing the
 * hidden category name. The dialog only reports the chosen values; the caller
 * applies them to the model and persists the game.
 */
export function createBubbleDialog(
  options: BubbleDialogOptions,
): BubbleDialog {
  const { bubble } = options
  const wordCount = bubble.wordIds.length
  const isFull = wordCount >= WORDS_PER_CATEGORY

  const element = document.createElement('div')
  element.className = 'dialog-backdrop'
  element.innerHTML = `
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="bubble-dialog-title">
      <h2 class="dialog-title" id="bubble-dialog-title">Edit bubble</h2>
      <p class="dialog-subtitle">${wordCount} ${wordCount === 1 ? 'word' : 'words'}</p>
      <div class="dialog-body">
        <label class="dialog-field">
          <span class="dialog-label">Name</span>
          <input class="dialog-input" type="text" data-field="label" maxlength="40" placeholder="Category name" />
        </label>
        <div class="dialog-field">
          <span class="dialog-label">Colour</span>
          <div class="dialog-colour">
            <span class="dialog-preview" data-field="preview"></span>
            <input class="dialog-range" type="range" min="0" max="359" step="1" data-field="hue" aria-label="Hue" />
            <span class="dialog-hue-value" data-field="hue-value"></span>
          </div>
        </div>
      </div>
      <div class="dialog-actions">
        <button type="button" class="dialog-button" data-action="reveal" hidden>Reveal category</button>
        <span class="dialog-spacer"></span>
        <button type="button" class="dialog-button" data-action="cancel">Cancel</button>
        <button type="button" class="dialog-button dialog-button-primary" data-action="save">Save</button>
      </div>
    </div>
  `

  const labelInput = requireElement<HTMLInputElement>(
    element,
    '[data-field="label"]',
  )
  const hueInput = requireElement<HTMLInputElement>(
    element,
    '[data-field="hue"]',
  )
  const preview = requireElement<HTMLElement>(element, '[data-field="preview"]')
  const hueValue = requireElement<HTMLElement>(
    element,
    '[data-field="hue-value"]',
  )
  const revealButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="reveal"]',
  )
  const saveButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="save"]',
  )
  const cancelButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="cancel"]',
  )

  labelInput.value = bubble.label ?? ''
  let hue = bubble.hue ?? defaultHue(bubble)
  hueInput.value = String(hue)

  revealButton.hidden = !isFull || bubble.revealed

  const updatePreview = (): void => {
    preview.style.borderColor = borderColor(hue, wordCount)
    hueValue.textContent = `${hue}°`
  }
  updatePreview()

  hueInput.addEventListener('input', () => {
    hue = Number(hueInput.value)
    updatePreview()
  })

  const result = (reveal: boolean): BubbleDialogResult => {
    const label = labelInput.value.trim()
    return { label: label === '' ? null : label, hue, reveal }
  }

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const close = (): void => {
    element.remove()
    previousFocus?.focus()
  }

  saveButton.addEventListener('click', () => {
    options.onSave(result(false))
    close()
  })
  revealButton.addEventListener('click', () => {
    options.onSave(result(true))
    close()
  })
  cancelButton.addEventListener('click', () => {
    options.onCancel()
    close()
  })

  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) {
      options.onCancel()
      close()
    }
  })

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      options.onCancel()
      close()
      return
    }

    if (event.key === 'Enter' && event.target === labelInput) {
      event.preventDefault()
      saveButton.click()
      return
    }

    if (event.key === 'Tab') {
      const items = focusableElements(element)
      if (items.length === 0) return

      const first = items[0]
      const last = items[items.length - 1]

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
  ).filter((element) => !element.hasAttribute('disabled'))
}

/** Stable default hue for a bubble that has not been coloured yet. */
function defaultHue(bubble: Bubble): number {
  let hash = 0
  for (let index = 0; index < bubble.id.length; index += 1) {
    hash = (hash * 31 + bubble.id.charCodeAt(index)) | 0
  }
  return Math.abs(hash) % 360
}
