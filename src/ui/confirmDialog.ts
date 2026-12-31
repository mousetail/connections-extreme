import { createModal, requireElement, uniqueId } from './dom.ts'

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
  const titleId = uniqueId('confirm-dialog-title')
  const messageId = uniqueId('confirm-dialog-message')

  const modal = createModal({
    html: `
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="${titleId}" aria-describedby="${messageId}">
        <h2 class="dialog-title" id="${titleId}"></h2>
        <p class="dialog-message" id="${messageId}"></p>
        <div class="dialog-actions">
          <span class="dialog-spacer"></span>
          <button type="button" class="dialog-button" data-action="cancel"></button>
          <button type="button" class="dialog-button dialog-button-primary" data-action="confirm"></button>
        </div>
      </div>
    `,
    onDismiss: () => options.onCancel?.(),
  })

  const title = requireElement<HTMLElement>(modal.element, `#${titleId}`)
  const message = requireElement<HTMLElement>(modal.element, `#${messageId}`)
  const confirmButton = requireElement<HTMLButtonElement>(
    modal.element,
    '[data-action="confirm"]',
  )
  const cancelButton = requireElement<HTMLButtonElement>(
    modal.element,
    '[data-action="cancel"]',
  )

  title.textContent = options.title
  message.textContent = options.message
  confirmButton.textContent = options.confirmLabel ?? 'Confirm'
  cancelButton.textContent = options.cancelLabel ?? 'Cancel'

  confirmButton.addEventListener('click', () => {
    options.onConfirm()
    modal.close()
  })
  cancelButton.addEventListener('click', () => {
    options.onCancel?.()
    modal.close()
  })

  return {
    element: modal.element,
    focus(): void {
      cancelButton.focus()
    },
    close: modal.close,
  }
}
