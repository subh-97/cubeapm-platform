// The Alerts module's state: the seed, plus whatever this viewer has changed
// (docs/alerts/DESIGN.md D15; signed off as Q9).
//
// The seed is written relative to BASE_TIME — the snooze taken "nineteen
// minutes ago", the deploy window open "now" — so it is rebuilt fresh on every
// load. What is saved is only the viewer's EDITS, as an overlay keyed by id:
// a rule paused, a snooze added, a receiver group deleted. Saving the whole
// state instead would freeze the seed's relative times at the moment of the
// save, and a reload an hour later would show the demo's snooze long expired.
//
// One store for the page (`alertsStore`), read through useSyncExternalStore
// (hooks/useAlerts.js), so every component sees the same state and an edit on
// the rule page is there when the list mounts. Persisted to localStorage under
// a versioned key, inside try/catch: a private window, or storage that throws,
// keeps edits for the session and nothing breaks. A new seed version discards
// edits made against the old one rather than mixing them in.
//
// Two tabs share what is saved, so neither may write its own copy over the
// other's: every change is made on top of what is stored at that moment, and
// what another tab saves arrives here through the `storage` event, as a pin
// does (pins.js).
//
// Monitors and SLOs live here too, because rules are made of them: a monitor
// paused or an SLO tightened has to change what its rules say in the same
// breath. The Monitors and SLO pages read and write them through this store.

import {
  alertsSeed, ruleDefsFor, evaluateRules, ruleHistory, ruleTimelineForWindow, notificationLogForWindow,
  alertStatsForWindow, ruleSeriesForWindow, previousWindowOf, lastDeliveries, SEED_VERSION, ALERTS_NOW, HORIZON_SEC,
} from '@/data/alerts'
import { clearEngineCache } from '@/data/alertsEngine'
import { MONITORS_NOW, pausedMonitor, resumedMonitor, revisedMonitor, setLiveMonitors } from '@/data/monitors'
import { ruleView, sortRules } from './model.js'

const STORAGE_KEY = 'cubeapm.alerts.edits'
const COLLECTIONS = ['rules', 'receiverGroups', 'muteGroups', 'silences', 'monitors', 'slos', 'sloTargets']

// What evaluation adds to a rule; never stored.
const EVALUATED = ['state', 'health', 'lastEvaluation', 'lastError', 'alerts', 'seriesCount', 'readings']
const definitionOf = rule => Object.fromEntries(Object.entries(rule).filter(([k]) => !EVALUATED.includes(k)))

const emptyOverlay = () => Object.fromEntries(COLLECTIONS.map(name => [name, {}]))

/**
 * The seed with an overlay applied: an id mapped to an object replaces (or
 * adds) that item, mapped to null removes it. Seed order is kept; additions
 * follow in the order they were made.
 */
export function applyOverlay(seed, overlay) {
  const out = { ...seed }
  for (const name of COLLECTIONS) {
    const edits = overlay?.[name] ?? {}
    const list = (seed[name] ?? [])
      .filter(item => edits[String(item.id)] !== null)
      .map(item => (edits[String(item.id)] ? edits[String(item.id)] : item))
    const known = new Set((seed[name] ?? []).map(item => String(item.id)))
    for (const [id, item] of Object.entries(edits)) if (item && !known.has(id)) list.push(item)
    out[name] = list
  }
  return out
}

const isRecord = x => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * The edits in a stored text, or null when it holds none this version can read.
 * Damaged storage costs the entries that are damaged and not the page: an entry
 * is null (deleted) or the thing its key names, and anything else falls back to
 * the seed. One saved before a collection was editable has no entry for it.
 */
function overlayIn(raw) {
  let parsed = null
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (parsed?.version !== SEED_VERSION || !isRecord(parsed.overlay)) return null
  const entriesOf = saved => Object.entries(isRecord(saved) ? saved : {})
    .filter(([id, item]) => item === null || (isRecord(item) && String(item.id) === id))
  return Object.fromEntries(COLLECTIONS.map(name => [name, Object.fromEntries(entriesOf(parsed.overlay[name]))]))
}

/**
 * The state as it stands by this tab's clock. A tab's now is the moment it was
 * loaded, so one opened later saves a pause or a snooze from a minute that has
 * not come here yet, and it would read here as one still to start. What is
 * already done is dated now at the latest; a snooze scheduled for later is not.
 */
function doneByNow(monitors, silences, nowSec) {
  const min = t => (t > MONITORS_NOW ? MONITORS_NOW : t)
  const late = m => [m.created_at, ...(m.pauses ?? []).flatMap(p => [p.from, p.to]), ...(m.versions ?? []).map(v => v.until)].some(t => t > MONITORS_NOW)
  const past = text => (Date.parse(text) / 1000 > nowSec ? iso(nowSec) : text)
  return {
    monitors: monitors.map(m => (!late(m) ? m : {
      ...m,
      ...(m.created_at != null && { created_at: min(m.created_at) }),
      ...(m.pauses && { pauses: m.pauses.map(p => ({ from: min(p.from), to: min(p.to) })) }),
      ...(m.versions && { versions: m.versions.map(v => ({ ...v, until: min(v.until) })) }),
    })),
    silences: silences.map(s => {
      const state = s.status?.state
      if (state !== 'active' && state !== 'expired') return s
      const startsAt = past(s.startsAt)
      const endsAt = state === 'expired' ? past(s.endsAt) : s.endsAt
      return startsAt === s.startsAt && endsAt === s.endsAt ? s : { ...s, startsAt, endsAt }
    }),
  }
}

const uuid = () => (globalThis.crypto?.randomUUID?.()
  ?? `s-${Date.now().toString(16)}-${Math.floor(Math.random() * 0xffffffff).toString(16)}`)

const iso = sec => new Date(sec * 1000).toISOString()

// What a default target says, for telling a changed one from one opened and
// saved as it was: a service with no row and a row of blanks say the same.
const targetSays = t => JSON.stringify([
  ...['errorBudget', 'slowThreshold', 'slowBudget', 'downtimeBudget'].map(k => t?.[k] ?? null), !!t?.errorExcluded, !!t?.slowExcluded,
])

/**
 * A store over the seed and a viewer's edits.
 *
 * `storage` is anything with getItem/setItem (localStorage by default; tests
 * pass a Map-backed one), and `win` is what `storage` events come from. `seed`,
 * `now` and `clock` (the second it really is) are injectable for the same reason.
 * Every action returns an `undo` function that restores exactly what it
 * changed — the Undo on the toast it raises (D16) — or null when it changed
 * nothing (a rule an SLO owns, a receiver group still in use). An item changed
 * again since is left as it is, and an undo that finds nothing else to put back
 * returns false, for the toast to say so (shared/undoNote.js).
 */
export function createAlertsStore({ storage = null, win = null, seed = alertsSeed, now = () => ALERTS_NOW, clock = () => Date.now() / 1000 } = {}) {
  const textNow = () => {
    try {
      return storage?.getItem(STORAGE_KEY) ?? null
    } catch {
      return null
    }
  }
  // The text in storage when this tab last looked, its own writes included. A
  // write that failed leaves the old one there, so edits that live only for the
  // session are not taken for ones another tab undid.
  let stored = textNow()
  let overlay = overlayIn(stored) ?? emptyOverlay()
  let base = seed()
  let state = null
  const listeners = new Set()

  // The state the overlay makes of the seed. Explore's metrics and any rule the
  // engine reads are made from the monitors as they are now, so they are told
  // here, before a subscriber can ask either; an edit to something else leaves
  // the list, and with it everything they have worked out, as it was.
  let monitorsFrom = {}
  const derive = (refreshedAt) => {
    const applied = applyOverlay(base, overlay)
    const next = { ...applied, ...doneByNow(applied.monitors, applied.silences, now()), refreshedAt }
    if (state && monitorsFrom.base === base && monitorsFrom.edits === overlay.monitors) next.monitors = state.monitors
    else {
      monitorsFrom = { base, edits: overlay.monitors }
      setLiveMonitors(next.monitors)
      clearEngineCache()
    }
    state = next
  }
  derive(now())

  const persist = () => {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify({ version: SEED_VERSION, overlay }))
    } catch {
      // Not remembered across reloads; still applied for the session.
    }
    stored = textNow()
  }
  const publish = ({ save = true } = {}) => {
    derive(state.refreshedAt)
    if (save) persist()
    for (const fn of listeners) fn()
  }

  // Take in what another tab has saved since, writing nothing. Nothing stored
  // any more is no edits; a text this version cannot read leaves ours standing.
  const catchUp = () => {
    const text = textNow()
    if (text === stored) return
    stored = text
    const saved = text == null ? emptyOverlay() : overlayIn(text)
    if (!saved) return
    overlay = saved
    publish({ save: false })
  }
  // `key` is null when another tab cleared all of storage.
  win?.addEventListener?.('storage', (e) => {
    if (e.key === STORAGE_KEY || e.key === null) catchUp()
  })

  // Sets overlay entries, `[{ collection, id, value }]`, as one change with one
  // undo, which puts back exactly those entries and leaves later edits alone,
  // this tab's and any other's. An entry is one whole item, so one that no
  // longer says what this change wrote is somebody's later edit, and stays.
  const commitMany = (entries) => {
    const prev = entries.map(({ collection, id, value }) => ({
      collection, key: String(id), had: Object.hasOwn(overlay[collection], String(id)), value: overlay[collection][String(id)], wrote: JSON.stringify(value),
    }))
    const next = { ...overlay }
    for (const { collection, id, value } of entries) next[collection] = { ...next[collection], [String(id)]: value }
    overlay = next
    publish()
    return () => {
      catchUp()
      const back = { ...overlay }
      let undone = false
      for (const { collection, key, had, value, wrote } of prev) {
        if (JSON.stringify(back[collection][key]) !== wrote) continue
        undone = true
        back[collection] = { ...back[collection] }
        if (had) back[collection][key] = value
        else delete back[collection][key]
      }
      if (!undone) return false
      overlay = back
      publish()
      return true
    }
  }
  const commit = (collection, id, value) => commitMany([{ collection, id, value }])
  const find = (collection, id) => state[collection].find(item => String(item.id) === String(id))
  // As it is stored, for a change that keeps the times on it (doneByNow).
  const asSaved = (collection, id) => overlay[collection][String(id)] ?? find(collection, id)
  const ruleUses = (field, id) => state.rules.some(r => (r.config?.[field] ?? []).includes(id))
  const sloUses = id => state.slos.some(s => [...(s.fastBurnGroupIds ?? []), ...(s.slowBurnGroupIds ?? [])].includes(id))
  const isNew = id => id == null || id === 0 || id === ''
  // When a change to a monitor takes effect: the minute it is made in, which is
  // later than this page's now once it has been open for a while. Dated by the
  // page's, a monitor would come back from a reload checked before it was made,
  // and one paused or edited would have lost what was checked until then.
  const thisMinute = () => Math.max(MONITORS_NOW, Math.floor(clock() / 60) * 60)

  // The next id of a collection: past every one there has ever been, the
  // deleted and the undone included. A rule names its monitor by id, so a new
  // monitor on an old id would inherit alerts meant for something else.
  const highest = {}
  const nextId = (collection) => {
    const seen = [...base[collection] ?? [], ...state[collection]].map(x => Number(x.id) || 0)
    const id = Math.max(0, highest[collection] ?? 0, ...seen, ...Object.keys(overlay[collection]).map(k => Number(k) || 0)) + 1
    highest[collection] = id
    return id
  }

  const setStatus = (ruleId, status) => {
    const rule = find('rules', ruleId)
    if (!rule || rule.status === status) return null
    return commit('rules', ruleId, { ...definitionOf(rule), status })
  }

  const actions = {
    pause: ruleId => setStatus(ruleId, 'PAUSED'),
    resume: ruleId => setStatus(ruleId, 'ACTIVE'),

    /**
     * Snooze a rule: `minutes` from now (production's presets floor the start
     * to the minute), or `{ start, end, comment }` in unix seconds for Custom.
     * The whole rule, as production's snooze is (§10). Any rule can be
     * snoozed, an SLO's included (D18): a snooze holds notifications by
     * rule_id and changes nothing the rule's owner set.
     */
    snooze(ruleId, spec) {
      const t = now()
      const start = typeof spec === 'number' ? Math.floor(t / 60) * 60 : Math.floor(Number(spec?.start ?? t))
      const end = typeof spec === 'number' ? start + spec * 60 : Math.floor(Number(spec?.end))
      if (!(end > start)) return null
      const id = uuid()
      return commit('silences', id, {
        id,
        matchers: [{ name: 'rule_id', value: String(ruleId), isEqual: true, isRegex: false }],
        startsAt: iso(start),
        endsAt: iso(end),
        createdBy: 'you',
        comment: typeof spec === 'object' ? spec?.comment ?? '' : '',
        status: { state: start > t ? 'pending' : 'active' },
        updatedAt: iso(t),
      })
    },

    /**
     * End a snooze. One in force is expired now, so its history stays; one
     * that has not started yet never held anything and is simply removed.
     */
    unsnooze(silenceId) {
      const s = find('silences', silenceId)
      if (!s) return null
      const t = now()
      if (Date.parse(s.startsAt) / 1000 > t) return commit('silences', silenceId, null)
      if (Date.parse(s.endsAt) / 1000 <= t) return null
      return commit('silences', silenceId, { ...s, endsAt: iso(t), status: { state: 'expired' } })
    },

    remove(ruleId) {
      return find('rules', ruleId) ? commit('rules', ruleId, null) : null
    },

    /**
     * Save a rule from the editor. A rule without an id is new and gets the
     * next free one, never a deleted rule's: the overlay's keys hold the
     * deletions, so a delete's Undo cannot overwrite a newer rule, and what
     * the viewer keyed by the old id (a pin) does not pass to the new one.
     * The saved definition comes back with `undo`, so the editor can go to
     * its page. Null for a rule that has gone, as for a monitor: saving it
     * would bring back what somebody deleted. And as for a monitor, the form has
     * no say in whether an existing one is paused: it may have been paused or
     * resumed since the form was opened.
     */
    saveRule(rule) {
      let id = rule?.id
      let status = rule?.status
      if (isNew(id)) {
        id = Math.max(1000, ...state.rules.map(r => Number(r.id) || 0), ...Object.keys(overlay.rules).map(k => Number(k) || 0)) + 1
      } else {
        const now = find('rules', id)
        if (!now) return null
        status = now.status
      }
      const saved = { ...definitionOf(rule), id, status }
      const undo = commit('rules', id, saved)
      return { rule: saved, undo }
    },

    saveReceiverGroup(group) {
      let id = group?.id
      if (id == null || id === 0 || id === '') id = Math.max(100, ...state.receiverGroups.map(g => Number(g.id) || 0)) + 1
      const saved = { ...group, id }
      return { group: saved, undo: commit('receiverGroups', id, saved) }
    },
    /**
     * Refused while any rule still sends to it (D9), or an SLO names it for its
     * burn-rate rules, its alerts on or off: they would come back on with
     * nobody to tell.
     */
    removeReceiverGroup(id) {
      if (!find('receiverGroups', id) || ruleUses('receiver_group_ids', id) || sloUses(id)) return null
      return commit('receiverGroups', id, null)
    },

    saveMuteGroup(group) {
      let id = group?.id
      if (id == null || id === 0 || id === '') id = Math.max(100, ...state.muteGroups.map(g => Number(g.id) || 0)) + 1
      const saved = { ...group, id }
      return { group: saved, undo: commit('muteGroups', id, saved) }
    },
    /** Refused while any rule is still muted by it. */
    removeMuteGroup(id) {
      if (!find('muteGroups', id) || ruleUses('mute_group_ids', id)) return null
      return commit('muteGroups', id, null)
    },

    /**
     * Save a monitor from its form: `{ monitor, undo }`, or null for one that
     * has gone. One without an id is new: it starts now, active and with no
     * past, whatever it was copied from. For the rest, what was already checked
     * stands: `revisedMonitor` keeps the old address and codes for the minutes
     * they were in force, and neither the form nor its caller gets a say in when.
     */
    saveMonitor(monitor) {
      if (isNew(monitor?.id)) {
        const { pauses: _p, versions: _v, ...fields } = monitor
        const saved = { ...fields, id: nextId('monitors'), status: 'ACTIVE', created_at: thisMinute() }
        return { monitor: saved, undo: commit('monitors', saved.id, saved) }
      }
      const before = asSaved('monitors', monitor.id)
      if (!before) return null
      const saved = revisedMonitor(before, monitor, thisMinute())
      return { monitor: saved, undo: commit('monitors', saved.id, saved) }
    },
    /** 'PAUSED' or 'ACTIVE', from now on. */
    setMonitorStatus(id, status) {
      const m = asSaved('monitors', id)
      if (!m || m.status === status) return null
      return commit('monitors', id, (status === 'PAUSED' ? pausedMonitor : resumedMonitor)(m, thisMinute()))
    },
    /** Its rules stay, and read No data. */
    removeMonitor(id) {
      return find('monitors', id) ? commit('monitors', id, null) : null
    },

    /**
     * Save an endpoint's SLO: `{ slo, undo }`. An endpoint has one, so saving a
     * new one where there is one already replaces it, under its id, and the
     * rules it generates keep their links.
     */
    saveSlo(slo) {
      const id = isNew(slo?.id) ? state.slos.find(s => s.service === slo.service && s.endpoint === slo.endpoint)?.id ?? nextId('slos') : slo.id
      const saved = { ...slo, id }
      return { slo: saved, undo: commit('slos', id, saved) }
    },
    removeSlo(id) {
      return find('slos', id) ? commit('slos', id, null) : null
    },
    /**
     * Save the default targets, all of the form at once: one undo, or null when
     * none of them changed. `opened` is the list the form was opened with, when
     * its caller keeps it: a target the viewer did not touch is then left as it
     * is, whatever another tab has made of it in the meantime.
     */
    saveSloTargets(list, opened = null) {
      const was = new Map((opened ?? state.sloTargets).map(t => [t.id, targetSays(t)]))
      const changed = list.filter(t => targetSays(t) !== (was.get(t.id) ?? targetSays(null)))
      return changed.length ? commitMany(changed.map(t => ({ collection: 'sloTargets', id: t.id, value: t }))) : null
    },

    /** Forget every edit and go back to the seed. */
    reset() {
      overlay = emptyOverlay()
      base = seed()
      publish()
    },
  }

  // Every action starts from what is stored now, so an id it takes, a use it
  // checks and the thing it changes are the ones all the tabs have.
  const current = Object.fromEntries(Object.entries(actions).map(([name, act]) => [name, (...args) => {
    catchUp()
    return act(...args)
  }]))

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    actions: current,
    /**
     * Read again. The mock's evaluation is fixed at load, so this re-reads
     * the same answer; what it changes is when the page last asked, which is
     * what "Updated 12s ago" says (D16).
     */
    refresh() {
      catchUp()
      state = { ...state, refreshedAt: Math.floor(Date.now() / 1000) }
      for (const fn of listeners) fn()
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
/** The page's one store, made on first use. */
export function alertsStore() {
  if (!shared) shared = createAlertsStore(browser())
  return shared
}

/**
 * Everything the Alerts pages read, derived from a store state and a window:
 *
 *   { rules (views, worst first), byId(id), seriesFor(id), timeline, log,
 *     stats, receiverGroups, muteGroups, silences, slos, sloTargets, monitors,
 *     lookups, updatedAt, stale }
 *
 * `seriesFor(id)` is a rule's query over the window, for its chart and its
 * row's sparkline: `[{ key, labels, points, previousPoints, previous }]`,
 * where `previousPoints` is the same series one span earlier on the same
 * buckets (D3's delta, D5's dashed line) and `previous` its last reading.
 * Memoised per rule, so a page draws a rule without assembling the store's
 * state for the data module itself.
 *
 * `win` may be omitted by a page that reads no history; timeline, log and
 * stats are then empty. Pure: the hook adds the actions and memoises.
 */
export function alertsFor(state, win, nowSec = ALERTS_NOW) {
  const defs = ruleDefsFor(state)
  const defById = new Map(defs.map(d => [d.id, d]))
  const evaluated = evaluateRules(defs, state)
  const rules = sortRules(evaluated.map(r => ruleView(r, { ...state, history: ruleHistory(defById.get(r.id), state), nowSec })))
  const byIdMap = new Map(rules.map(v => [String(v.id), v]))
  const series = new Map()
  const prevWin = win ? previousWindowOf(win) : null
  const lastValue = points => {
    for (let i = points.length - 1; i >= 0; i--) if (points[i].value != null) return points[i].value
    return null
  }
  const seriesFor = id => {
    const key = String(id)
    if (!series.has(key)) {
      const view = byIdMap.get(key)
      if (!win || !view) series.set(key, [])
      else {
        const now = ruleSeriesForWindow(win, view.rule, state)
        const before = new Map(ruleSeriesForWindow(prevWin, view.rule, state).map(s => [s.key, s]))
        series.set(key, now.map(s => {
          const prev = before.get(s.key)
          const previousPoints = s.points.map((p, i) => ({ ...p, value: prev?.points[i]?.value ?? null }))
          return { ...s, previousPoints, previous: lastValue(previousPoints) }
        }))
      }
    }
    return series.get(key)
  }
  return {
    rules,
    byId: id => byIdMap.get(String(id)) ?? null,
    seriesFor,
    timeline: win ? ruleTimelineForWindow(win, defs, state) : [],
    log: win ? notificationLogForWindow(win, defs, state) : [],
    stats: win ? alertStatsForWindow(win, defs, state) : [],
    // The previous period's numbers, for Insights' deltas (D11): asked for, not
    // computed, and null when that period reaches past the evaluated history
    // (a week's previous week does), rather than a comparison with nothing.
    statsBefore: () => (prevWin && prevWin.start >= ALERTS_NOW - HORIZON_SEC ? alertStatsForWindow(prevWin, defs, state) : null),
    receiverGroups: state.receiverGroups,
    // Asked for, not computed: only the Receiver groups tab reads the whole
    // horizon's log (D9), and the data module memoises it on this state.
    deliveries: () => lastDeliveries(defs, state),
    muteGroups: state.muteGroups,
    silences: state.silences,
    slos: state.slos,
    sloTargets: state.sloTargets,
    monitors: state.monitors,
    lookups: {
      slackChannels: state.slackChannels,
      opsgenieTeams: state.opsgenieTeams,
      jiraProjects: state.jiraProjects,
      teams: state.teams,
      users: state.users,
    },
    updatedAt: state.refreshedAt ?? nowSec,
    // The mock never fails to refresh; the real API's failure state lands here (D16).
    stale: null,
  }
}
