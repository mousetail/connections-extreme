import { describe, expect, it } from 'vitest'
import { formatErrorDetail } from '../src/ui/fatalError.ts'

describe('formatErrorDetail', () => {
  it('returns the full message of an Error', () => {
    expect(formatErrorDetail(new Error('bad yaml'))).toBe('bad yaml')
  })

  it('keeps multi-line parser diagnostics intact', () => {
    const message = 'Nested mappings are not allowed at line 3, column 5:\n\n  foo: bar\n      ^'

    expect(formatErrorDetail(new Error(message))).toBe(message)
  })

  it('stringifies non-Error values', () => {
    expect(formatErrorDetail('oops')).toBe('oops')
    expect(formatErrorDetail(42)).toBe('42')
  })
})
