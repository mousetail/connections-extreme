export interface SearchShortcutEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
  defaultPrevented: boolean
}

export type SearchShortcut =
  | { type: 'focus' }
  | { type: 'type'; text: string }
  | null

/**
 * Decide whether a keydown should move focus to the search box.
 *
 * Ctrl+F (or Cmd+F on macOS) focuses and selects the current query. A
 * printable character focuses the box and starts a new query with that
 * character. Modifier combinations and non-printable keys are left alone so
 * browser and game shortcuts keep working.
 */
export function searchShortcut(event: SearchShortcutEvent): SearchShortcut {
  if (event.defaultPrevented || event.isComposing) return null

  if (event.ctrlKey || event.metaKey) {
    if (event.altKey) return null
    return event.key.toLowerCase() === 'f' ? { type: 'focus' } : null
  }

  if (event.altKey) return null
  if (event.key.length !== 1) return null

  return { type: 'type', text: event.key }
}
