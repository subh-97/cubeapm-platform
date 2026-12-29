/**
 * What `kept`, a Map, holds for `key`, made when it holds nothing, with only the
 * `most` used last kept. For an answer worth keeping that is asked for once per
 * keystroke: the numbers passed through on the way to the one meant would
 * otherwise stay for the session.
 */
export function keepRecent(kept, key, most, make) {
  const value = kept.has(key) ? kept.get(key) : make()
  // Back to the end of the Map: the first in it is the one unused longest.
  kept.delete(key)
  kept.set(key, value)
  if (kept.size > most) kept.delete(kept.keys().next().value)
  return value
}
