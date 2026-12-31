export interface ConfirmDialogOptions {
  title: string
  message: string
  /** Label for the confirming button. Defaults to `Confirm`. */
  confirmLabel?: string
  /** Label for the dismissing button. Defaults to `Cancel`. */
  cancelLabel?: string
  onConfirm(): void
  onCancel?(): void
}

export interface ConfirmDialog {
  element: HTMLElement
  focus(): void
  close(): void
}

/**
 * Reusable modal confirmation dialog.
 *
 * Focus starts on Cancel so a stray Enter never confirms a destructive action.
 * Escape, the backdrop, and Cancel all dismiss without confirming.
 */
export function createConfirmDialog(
  options: ConfirmDialogOptions,
): ConfirmDialog {
  const element = document.createElement('div')
  element.className = 'dialog-backdrop'
  element.innerHTML = `
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
      <h2 class="dialog-title" id="confirm-dialog-title"></h2>
      <p class="dialog-message" id="confirm-dialog-message"></p>
      <div class="dialog-actions">
        <span class="dialog-spacer"></span>
        <button type="button" class="dialog-button" data-action="cancel"></button>
        <button type="button" class="dialog-button dialog-button-primary" data-action="confirm"></button>
      </div>
    </div>
  `

  const title = requireElement<HTMLElement>(element, '#confirm-dialog-title')
  const message = requireElement<HTMLElement>(
    element,
    '#confirm-dialog-message',
  )
  const confirmButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="confirm"]',
  )
  const cancelButton = requireElement<HTMLButtonElement>(
    element,
    '[data-action="cancel"]',
  )

  title.textContent = options.title
  message.textContent = options.message
  confirmButton.textContent = options.confirmLabel ?? 'Confirm'
  cancelButton.textContent = options.cancelLabel ?? 'Cancel'

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const close = (): void => {
    element.remove()
    previousFocus?.focus()
  }

  const cancel = (): void => {
    options.onCancel?.()
    close()
  }

  confirmButton.addEventListener('click', () => {
    options.onConfirm()
    close()
  })
  cancelButton.addEventListener('click', cancel)

  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) cancel()
  })

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      cancel()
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
    focus(): void {
      cancelButton.focus()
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
