/**
 * Only same-origin relative paths are accepted as post-login redirects.
 * Rejects protocol-relative URLs ("//host"), backslash variants that browsers
 * normalise to "//host" ("/\host"), and control characters.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/')) return '/app'
  if (next[1] === '/' || next[1] === '\\') return '/app'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/app'
  return next
}
