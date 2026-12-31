import { createModal, requireElement } from './dom.ts'

export interface WordDialogOptions {
  word: string
  /** Called when the player opens the DuckDuckGo lookup. */
  onDuckDuckGo?(): void
  /** Called when the player opens the Wikipedia lookup. */
  onWikipedia?(): void
  onClose?(): void
}

export interface WordDialog {
  element: HTMLElement
  /** The dialog box itself, used to measure the attached panel. */
  box: HTMLElement
  focus(): void
  close(): void
}

/**
 * Small modal offering external lookups for a single word.
 *
 * Both links open in a new tab. Escape or a click on the backdrop closes the
 * dialog.
 */
export function createWordDialog(options: WordDialogOptions): WordDialog {
  const modal = createModal({
    className: 'dialog-backdrop dialog-backdrop-clear',
    html: `
      <div class="dialog dialog-compact dialog-attached" role="dialog" aria-modal="true" aria-label="Look up word">
        <p class="dialog-word" data-field="word"></p>
        <div class="dialog-actions dialog-actions-stack">
          <a class="dialog-button dialog-button-external" data-action="duckduckgo" target="_blank" rel="noopener noreferrer">Search on DuckDuckGo</a>
          <a class="dialog-button dialog-button-external" data-action="wikipedia" target="_blank" rel="noopener noreferrer">Search on Wikipedia</a>
        </div>
      </div>
    `,
    onClose: options.onClose,
  })

  const word = requireElement<HTMLElement>(modal.element, '[data-field="word"]')
  const duckduckgo = requireElement<HTMLAnchorElement>(
    modal.element,
    '[data-action="duckduckgo"]',
  )
  const wikipedia = requireElement<HTMLAnchorElement>(
    modal.element,
    '[data-action="wikipedia"]',
  )

  word.textContent = options.word
  duckduckgo.href = `https://duckduckgo.com/?q=${encodeURIComponent(options.word)}`
  wikipedia.href = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(options.word)}`

  duckduckgo.addEventListener('click', () => options.onDuckDuckGo?.())
  wikipedia.addEventListener('click', () => options.onWikipedia?.())

  return {
    element: modal.element,
    box: modal.box,
    focus(): void {
      duckduckgo.focus()
    },
    close: modal.close,
  }
}
