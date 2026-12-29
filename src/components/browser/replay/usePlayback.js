import { useSyncExternalStore } from 'react'

/**
 * One fact of a playback (playback.js), and a render when that fact changes:
 * `read` picks it, and has to give a plain value, since that is what tells a
 * change. A clock that reads whole seconds draws once a second.
 */
export function usePlayback(playback, read) {
  const snapshot = () => read(playback)
  return useSyncExternalStore(playback.subscribe, snapshot, snapshot)
}
