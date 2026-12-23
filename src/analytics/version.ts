/**
 * The git commit the client was built from.
 *
 * Vite replaces `__GIT_COMMIT__` with a string literal at build time (see
 * `vite.config.js`). Outside a Vite build the identifier is undeclared, so the
 * `typeof` guard keeps this safe and falls back to `"unknown"`.
 */
export const GIT_COMMIT: string =
  typeof __GIT_COMMIT__ === 'string' ? __GIT_COMMIT__ : 'unknown'
