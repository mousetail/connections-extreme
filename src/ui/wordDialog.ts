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
 * Both links open in a new tab. Escape, Enter, or a click on the backdrop
 * closes the dialog.
 */
export function createWordDialog(options: WordDialogOptions): WordDialog {
  const element = document.createElement('div')
  element.className = 'dialog-backdrop dialog-backdrop-clear'
  element.innerHTML = `
    <div class="dialog dialog-compact dialog-attached" role="dialog" aria-modal="true" aria-label="Look up word">
      <p class="dialog-word" data-field="word"></p>
      <div class="dialog-actions dialog-actions-stack">
        <a class="dialog-button dialog-button-external" data-action="duckduckgo" target="_blank" rel="noopener noreferrer">Search on DuckDuckGo</a>
        <a class="dialog-button dialog-button-external" data-action="wikipedia" target="_blank" rel="noopener noreferrer">Search on Wikipedia</a>
      </div>
    </div>
  `

  const word = requireElement<HTMLElement>(element, '[data-field="word"]')
  const box = requireElement<HTMLElement>(element, '.dialog')
  const duckduckgo = requireElement<HTMLAnchorElement>(
    element,
    '[data-action="duckduckgo"]',
  )
  const wikipedia = requireElement<HTMLAnchorElement>(
    element,
    '[data-action="wikipedia"]',
  )

  word.textContent = options.word
  duckduckgo.href = `https://duckduckgo.com/?q=${encodeURIComponent(options.word)}`
  wikipedia.href = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(options.word)}`

  duckduckgo.addEventListener('click', () => options.onDuckDuckGo?.())
  wikipedia.addEventListener('click', () => options.onWikipedia?.())

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const close = (): void => {
    element.remove()
    previousFocus?.focus()
    options.onClose?.()
  }

  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) close()
  })

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }

    if (event.key === 'Enter' && event.target === element) {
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
      duckduckgo.focus()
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
      'a[href], button:not([hidden]), input, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (element) =>
      !element.hasAttribute('disabled') && element.closest('[hidden]') === null,
  )
}
