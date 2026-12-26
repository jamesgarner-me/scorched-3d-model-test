export type Mode = 'play' | 'demo';

const parts = (search: string): string[] => search.replace(/^\?/, '').split('&').filter(Boolean);

/** Only the exact pair `mode=demo` starts a demo; anything else is the normal game. */
export function modeFromSearch(search: string): Mode {
  return parts(search).includes('mode=demo') ? 'demo' : 'play';
}

/** Rewrites only the `mode` parameter, leaving every other part of the query byte-for-byte alone. */
export function searchForMode(search: string, mode: Mode): string {
  const rest = parts(search).filter((p) => p !== 'mode' && !p.startsWith('mode='));
  if (mode === 'demo') rest.push('mode=demo');
  return rest.length ? `?${rest.join('&')}` : '';
}

/** Makes the address bar follow the mode without a reload or a new history entry. */
export function syncUrl(mode: Mode): void {
  const { pathname, search, hash } = window.location;
  const next = searchForMode(search, mode);
  if (next !== search) window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`);
}
