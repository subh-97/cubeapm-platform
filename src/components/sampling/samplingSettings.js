import { useSyncExternalStore } from 'react'
import { SAMPLING_DEFAULTS } from '@/data/sampling'

// The two sampling settings (docs/decisions/smart-sampling.md). In production
// they are the collector's configuration; here they are kept in this browser, as
// the pinned alert rules are (utils/alerts/pins.js): in localStorage inside
// try/catch, so storage that throws keeps them for the session, and picked up
// from another tab through the `storage` event.

const STORAGE_KEY = 'cubeapm.sampling.settings'
const VERSION = 1

/** The most errors of one kind a sampling window can be told to keep. */
export const MAX_ERROR_COUNT = 10_000

const isCount = n => Number.isInteger(n) && n >= 0 && n <= MAX_ERROR_COUNT
const same = (a, b) => a.disabled === b.disabled && a.errorCount === b.errorCount

function readStored(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null')
    if (parsed?.version !== VERSION || typeof parsed.disabled !== 'boolean' || !isCount(parsed.errorCount)) return SAMPLING_DEFAULTS
    return { disabled: parsed.disabled, errorCount: parsed.errorCount }
  } catch {
    return SAMPLING_DEFAULTS
  }
}

/**
 * A store of `{ disabled, errorCount }`. `save(next)` returns its undo, which
 * gives false when the settings have been changed since, or null when `next` is
 * what they were. `storage` and `win` are the browser's, which tests stand in for.
 */
export function createSamplingStore({ storage = null, win = null } = {}) {
  let current = readStored(storage)
  const listeners = new Set()
  const publish = (next, { save = true } = {}) => {
    current = next
    if (save) {
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, ...current }))
      } catch {
        // Not remembered across reloads; still set for the session.
      }
    }
    for (const fn of listeners) fn()
  }

  // `key` is null when another tab cleared all of storage.
  win?.addEventListener?.('storage', (e) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return
    const next = readStored(storage)
    if (!same(next, current)) publish(next, { save: false })
  })

  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getSnapshot: () => current,
    save({ disabled, errorCount }) {
      const before = current
      const next = { disabled, errorCount }
      if (same(next, before)) return null
      publish(next)
      return () => {
        if (current !== next) return false
        publish(before)
        return true
      }
    },
  }
}

function browser() {
  try {
    return typeof window !== 'undefined' ? { storage: window.localStorage, win: window } : {}
  } catch {
    return {}
  }
}

let shared = null
function samplingStore() {
  if (!shared) shared = createSamplingStore(browser())
  return shared
}

/** The settings as they stand, and `saveSettings(next)`, which returns its undo. */
export function useSamplingSettings() {
  const store = samplingStore()
  const settings = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { settings, saveSettings: store.save }
}
