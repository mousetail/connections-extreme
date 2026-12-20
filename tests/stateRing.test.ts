import { describe, expect, it } from 'vitest'
import { stateRingColor } from '../src/render/stateRing.ts'

describe('stateRingColor', () => {
  it('returns null when the bubble has no state', () => {
    expect(
      stateRingColor({ overlap: false, search: false, hint: false }),
    ).toBeNull()
  })

  it('uses red for a merge zone', () => {
    expect(
      stateRingColor({ overlap: true, search: false, hint: false }),
    ).toBe('#e11d48')
  })

  it('uses blue for a search match', () => {
    expect(
      stateRingColor({ overlap: false, search: true, hint: false }),
    ).toBe('#2563eb')
  })

  it('uses amber for a hint', () => {
    expect(
      stateRingColor({ overlap: false, search: false, hint: true }),
    ).toBe('#f59e0b')
  })

  it('lets merge override search', () => {
    expect(
      stateRingColor({ overlap: true, search: true, hint: false }),
    ).toBe('#e11d48')
  })

  it('lets search override hint', () => {
    expect(
      stateRingColor({ overlap: false, search: true, hint: true }),
    ).toBe('#2563eb')
  })
})
