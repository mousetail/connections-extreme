import { describe, expect, it } from 'vitest'
import {
  searchShortcut,
  type SearchShortcutEvent,
} from '../src/ui/searchShortcut.ts'

function key(
  overrides: Partial<SearchShortcutEvent> = {},
): SearchShortcutEvent {
  return {
    key: 'a',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  }
}

describe('searchShortcut', () => {
  it('focuses the search box on Ctrl+F', () => {
    expect(searchShortcut(key({ key: 'f', ctrlKey: true }))).toEqual({
      type: 'focus',
    })
  })

  it('focuses the search box on Cmd+F', () => {
    expect(searchShortcut(key({ key: 'F', metaKey: true }))).toEqual({
      type: 'focus',
    })
  })

  it('starts a new query when a printable character is typed', () => {
    expect(searchShortcut(key({ key: 'C' }))).toEqual({
      type: 'type',
      text: 'C',
    })
    expect(searchShortcut(key({ key: ' ' }))).toEqual({
      type: 'type',
      text: ' ',
    })
  })

  it('ignores other Ctrl/Cmd combinations', () => {
    expect(searchShortcut(key({ key: 'a', ctrlKey: true }))).toBeNull()
    expect(searchShortcut(key({ key: 'c', metaKey: true }))).toBeNull()
  })

  it('ignores Alt combinations', () => {
    expect(searchShortcut(key({ key: 'f', altKey: true }))).toBeNull()
    expect(searchShortcut(key({ key: 'f', ctrlKey: true, altKey: true }))).toBeNull()
  })

  it('ignores non-printable keys', () => {
    expect(searchShortcut(key({ key: 'Enter' }))).toBeNull()
    expect(searchShortcut(key({ key: 'ArrowLeft' }))).toBeNull()
    expect(searchShortcut(key({ key: 'Backspace' }))).toBeNull()
  })

  it('ignores keys handled elsewhere or part of an IME composition', () => {
    expect(searchShortcut(key({ defaultPrevented: true }))).toBeNull()
    expect(searchShortcut(key({ isComposing: true }))).toBeNull()
  })
})
