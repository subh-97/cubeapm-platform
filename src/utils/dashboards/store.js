// The Dashboards module's state: the seed, plus this viewer's edits
// (docs/decisions/dashboards.md), on the Alerts store's pattern
// (utils/alerts/store.js): the seed is rebuilt on every load and only the
// EDITS are saved, as an overlay keyed by dashboard id — a dashboard mapped to
// an object replaces or adds it, mapped to null removes it. Persisted to
// localStorage under a versioned key inside try/catch, so a private window
// keeps edits for the session and nothing breaks; a new seed version discards
// edits made against the old one.

import { dashboardsSeed, DASHBOARDS_SEED_VERSION } from '@/data/dashboards'

const STORAGE_KEY = 'cubeapm.dashboards.edits'

export function applyOverlay(seed, overlay = {}) {
  const list = seed
    .filter(d => overlay[String(d.id)] !== null)
    .map(d => overlay[String(d.id)] ?? d)
  const known = new Set(seed.map(d => String(d.id)))
  for (const [id, d] of Object.entries(overlay)) if (d && !known.has(id)) list.push(d)
  return list
}

function readStored(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.version !== DASHBOARDS_SEED_VERSION || !parsed.overlay || typeof parsed.overlay !== 'object') return null
    return parsed.overlay
  } catch {
    return null
  }
}

const clone = v => structuredClone(v)

/**
 * A store over the seed and a viewer's edits. `storage` is anything with
 * getItem/setItem (tests pass a Map-backed one). Every action that changes
 * something returns an `undo` that puts back exactly what it changed.
 */
export function createDashboardsStore({ storage = null, seed = dashboardsSeed } = {}) {
  let overlay = readStored(storage) ?? {}
  const base = seed()
  let state = { dashboards: applyOverlay(base, overlay) }
  const listeners = new Set()

  const persist = () => {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify({ version: DASHBOARDS_SEED_VERSION, overlay }))
    } catch {
      // Kept for the session only.
    }
  }
  const emit = () => {
    state = { dashboards: applyOverlay(base, overlay) }
    persist()
    for (const l of listeners) l()
  }
  const setEntry = (id, value) => {
    const key = String(id)
    const before = Object.prototype.hasOwnProperty.call(overlay, key) ? overlay[key] : undefined
    overlay = { ...overlay, [key]: value }
    emit()
    return () => {
      const next = { ...overlay }
      if (before === undefined) delete next[key]
      else next[key] = before
      overlay = next
      emit()
    }
  }

  // Ids are numbers, as production's are, and never reused — not even one a
  // delete freed — so an Undo of that delete cannot collide with a newer one.
  let highest = Math.max(100, ...base.map(d => Number(d.id) || 0), ...Object.keys(overlay).map(Number).filter(Number.isFinite))
  const nextId = () => ++highest
  let highestPanel = Math.max(1000, ...[...base, ...Object.values(overlay).filter(Boolean)].flatMap(d => d.panels.map(p => Number(p.id) || 0)))
  const nextPanelId = () => ++highestPanel

  const actions = {
    /** Save a dashboard (new when its id is null). Returns { dashboard, undo }. */
    save(dashboard) {
      const d = clone(dashboard)
      if (d.id == null) d.id = nextId()
      // Dashboards have no group in this build; one saved before groups were
      // removed loses it here rather than carrying it around unseen.
      if (d.config && 'group' in d.config) {
        const { group: _group, ...config } = d.config
        d.config = config
      }
      d.panels = (d.panels ?? []).map(p => ({ ...p, id: Number.isFinite(Number(p.id)) && Number(p.id) > 0 ? Number(p.id) : nextPanelId() }))
      d.updatedAt = Date.now()
      const undo = setEntry(d.id, d)
      return { dashboard: d, undo }
    },
    /** Delete a dashboard. Returns an undo, or null when there was nothing. */
    remove(id) {
      if (!state.dashboards.some(d => String(d.id) === String(id))) return null
      return setEntry(id, null)
    },
    /** Put every seed dashboard back and drop the viewer's own. */
    reset() {
      overlay = {}
      emit()
    },
  }

  return {
    getState: () => state,
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
    actions,
    byId: id => state.dashboards.find(d => String(d.id) === String(id)) ?? null,
  }
}

let shared = null
/** The page's one store, over localStorage. */
export function dashboardsStore() {
  if (!shared) {
    let storage = null
    try { storage = globalThis.localStorage ?? null } catch { storage = null }
    shared = createDashboardsStore({ storage })
  }
  return shared
}
