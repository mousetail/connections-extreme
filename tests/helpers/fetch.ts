/** The shape of a `fetch` implementation, matching `typeof fetch`. */
export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>

/**
 * Present a fetch stub as `typeof fetch`.
 *
 * Vitest mocks carry extra methods that do not match `typeof fetch`, so this
 * keeps the widening in one place instead of repeating a cast at every call
 * site.
 */
export function mockFetch(impl: FetchLike): typeof fetch {
  return impl
}
