/** Assert a value is present, narrowing away `undefined`. */
export function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected a defined value')
  return value
}

/** Assert an array has at least 2 entries and return them as a tuple. */
export function pair<T>(items: readonly T[]): [T, T] {
  const first = items[0]
  const second = items[1]
  if (first === undefined || second === undefined) {
    throw new Error(`Expected at least 2 items, got ${items.length}`)
  }
  return [first, second]
}

/** Assert an array has at least 3 entries and return them as a tuple. */
export function triple<T>(items: readonly T[]): [T, T, T] {
  const first = items[0]
  const second = items[1]
  const third = items[2]
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error(`Expected at least 3 items, got ${items.length}`)
  }
  return [first, second, third]
}

/** Assert an array has at least 4 entries and return them as a tuple. */
export function quad<T>(items: readonly T[]): [T, T, T, T] {
  const first = items[0]
  const second = items[1]
  const third = items[2]
  const fourth = items[3]
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined
  ) {
    throw new Error(`Expected at least 4 items, got ${items.length}`)
  }
  return [first, second, third, fourth]
}

/** Read the raw bubble records out of a parsed save object. */
export function savedBubbles(
  saved: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const bubbles = saved.bubbles
  if (!Array.isArray(bubbles)) throw new Error('expected saved bubbles')
  return bubbles.filter(
    (bubble): bubble is Record<string, unknown> =>
      typeof bubble === 'object' && bubble !== null,
  )
}

/** Read a raw string array out of an untyped save field. */
export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error('expected a string array')
  return value.filter((item): item is string => typeof item === 'string')
}
