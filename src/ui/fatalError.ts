export const CONTACT_EMAIL = 'mousetail@mousetail.nl'

export interface FatalErrorOptions {
  title: string
  message: string
  detail: string
}

/**
 * Render a friendly, full-page error screen.
 *
 * The technical detail is always shown so a bug report can include the exact
 * parser or validation output.
 */
export function showFatalError(
  app: HTMLElement,
  options: FatalErrorOptions,
): void {
  const container = document.createElement('div')
  container.className = 'fatal'

  const title = document.createElement('h1')
  title.className = 'fatal-title'
  title.textContent = options.title

  const message = document.createElement('p')
  message.className = 'fatal-message'
  message.textContent = options.message

  const contact = document.createElement('p')
  contact.className = 'fatal-contact'
  contact.append('If the problem persists, please contact ')
  const link = document.createElement('a')
  link.href = `mailto:${CONTACT_EMAIL}`
  link.textContent = CONTACT_EMAIL
  contact.append(link, ' and include the details below.')

  const detail = document.createElement('pre')
  detail.className = 'fatal-detail'
  detail.textContent = options.detail

  container.append(title, message, contact, detail)
  app.replaceChildren(container)
}

/** Extract the full error message, without truncating parser diagnostics. */
export function formatErrorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
