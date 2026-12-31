/**
 * Shared DOM helpers for the UI layer: element lookup, focus management, and
 * the modal scaffolding used by the bubble, word, and confirm dialogs.
 */

/** Elements that can receive keyboard focus inside a modal. */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([hidden]), input, [tabindex]:not([tabindex="-1"])'

/** Look up a required descendant, throwing if the markup is missing it. */
export function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector)
  if (element === null) {
    throw new Error(`Required element not found: ${selector}`)
  }
  return element
}

/**
 * Focusable elements inside `root`, in DOM order, excluding disabled elements
 * and anything hidden by a `[hidden]` ancestor.
 */
export function focusableElements(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) =>
      !element.hasAttribute('disabled') && element.closest('[hidden]') === null,
  )
}

/** Keep Tab focus cycling within `root`. Call from a `keydown` handler. */
export function trapFocus(root: ParentNode, event: KeyboardEvent): void {
  const items = focusableElements(root)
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

/** Whether the event target is a text field that should keep its own keys. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.matches('input, textarea, select')
}

/** Whether the event target is a control that activates on Space or Enter. */
export function isButtonTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('button, a[href], summary, [role="button"]') !== null
  )
}

let idCounter = 0

/** A document-unique id, so multiple instances of a dialog never collide. */
export function uniqueId(prefix: string): string {
  idCounter += 1
  return `${prefix}-${idCounter}`
}

export interface ModalOptions {
  /** Extra classes for the backdrop, e.g. `dialog-backdrop-clear`. */
  className?: string
  /** Markup for the dialog box, which must contain a `.dialog` element. */
  html: string
  /** Called after the modal is removed, once focus has been restored. */
  onClose?(): void
  /** Called when Escape or the backdrop dismisses the modal, before closing. */
  onDismiss?(): void
}

export interface Modal {
  /** The backdrop element to append to the document. */
  element: HTMLElement
  /** The `.dialog` box, used to measure the attached panel. */
  box: HTMLElement
  /** Remove the modal and restore focus to the previously focused element. */
  close(): void
}

/**
 * Build a modal dialog: a backdrop that closes on Escape or an outside click,
 * traps Tab focus, and restores focus to the opener when it closes.
 */
export function createModal(options: ModalOptions): Modal {
  const element = document.createElement('div')
  element.className = options.className ?? 'dialog-backdrop'
  element.innerHTML = options.html

  const box = requireElement<HTMLElement>(element, '.dialog')

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const close = (): void => {
    element.remove()
    previousFocus?.focus()
    options.onClose?.()
  }

  const dismiss = (): void => {
    options.onDismiss?.()
    close()
  }

  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) dismiss()
  })

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      dismiss()
      return
    }

    if (event.key === 'Tab') trapFocus(element, event)
  })

  return { element, box, close }
}
