// What the Rules tab filters by (docs/alerts/DESIGN.md D3): the rail's catalog
// of filters, each read the same way by its rail control, the counts and the
// URL, and the search bar's fields beside it.
//
// A filter is one of four `control`s:
//   enum   a set of values with counts — a checkbox / searchable list
//   toggle one of two values (On/Paused, Yes/No) — a tri-state toggle
//   text   a substring — a text box (Query contains)
//   tag    the rule's own labels, one section per tag key (`tag.<key>`)
// The selection is `{ [key]: Set(values) }`; a text key holds one substring, a
// tag key is written `tag.<key>`. Matching is OR within a key, AND across keys.
//
// The search bar is apart from the selection: its text is a query in the
// table-search language (`RULE_SEARCH_FIELDS`, below), and the list is the
// rules the rail keeps that the search also matches.

import { RECEIVER_TYPES, DEFAULT_GROUP } from '@/utils/alerts/catalog'
import { parsePodQuery, matchesPod } from '@/utils/tableQuery'
import { alertStateKey } from '@/utils/status'
import { displayName } from './adapters'

export const SOURCE_LABELS = {
  metrics: 'Metrics', logs: 'Logs', traces: 'Traces', mobile: 'Mobile', synthetic: 'Synthetic', slo: 'SLO',
}
const RECEIVER_TYPE_LABEL = Object.fromEntries(RECEIVER_TYPES.map(r => [r.type, r.label]))
const RECEIVER_TYPE_ORDER = RECEIVER_TYPES.map(r => r.type)

const mapLabel = m => v => m[v] ?? v
const ON_OFF = { on: 'On', off: 'Off' }
const YES_NO = { yes: 'Yes', no: 'No' }

// Where a rule's data comes from, as the Source filter names it (a managed
// rule by its manager). SLO rules are not listed, so 'slo' is unreachable here.
const sourceOf = v => (v.managedBy?.kind === 'synthetic' ? 'synthetic' : v.managedBy?.kind === 'slo' ? 'slo' : v.datasource)

// State decomposed to the three the spec filters by; a paused, erroring or
// no-data rule is none of them (it is reached through Enabled / Health).
const STATE_VALUE = { firing: 'firing', pending: 'pending', ok: 'normal' }

/**
 * The labels a rule carries, `{ key: [values] }`: what its alerts add (a key
 * with one value per host keeps them all), then its own tags. `label.host.name:`
 * finds any of the hosts; a tag section lists each value on its own. An alert's
 * `group` is left out: it is a monitor's, and Group here means the rule's.
 */
export function ruleLabels(view) {
  const values = new Map()
  for (const inst of view?.instances ?? []) {
    for (const [k, v] of Object.entries(inst?.labels ?? {})) {
      if (k === 'group' || v == null || v === '') continue
      if (!values.has(k)) values.set(k, new Set())
      values.get(k).add(String(v))
    }
  }
  const labels = Object.fromEntries([...values].map(([k, set]) => [k, [...set]]))
  for (const [k, v] of Object.entries(view?.tags ?? {})) labels[k] = [String(v)]
  return labels
}

/** The rule's name together with its alerts' rendered names, for the search's `name:`. */
export function ruleNameText(view) {
  const names = [displayName(view), ...(view?.instances ?? []).map(i => i?.name).filter(n => n && n !== view?.name)]
  return [...new Set(names)].join(' ')
}

const tagValuesOf = (view, key) => (ruleLabels(view)[key] ?? []).filter(Boolean)

/**
 * The filter catalog, in the rail's top-to-bottom order (the spec's, P0 above,
 * except that Group sits below Enabled).
 * `valuesOf(view)` is a rule's values for an enum/toggle key; `textOf(view)`
 * the haystack for a text key; `valueLabel(v)` how a value reads; `order` fixes
 * a closed set's order (open sets sort by count).
 */
export const ALERT_FILTERS = [
  { key: 'state', label: 'State', control: 'enum', order: ['firing', 'pending', 'normal'], valueLabel: mapLabel({ firing: 'Firing', pending: 'Pending', normal: 'Normal' }), valuesOf: v => (STATE_VALUE[v.state] ? [STATE_VALUE[v.state]] : []) },
  // A switched-off rule reads Paused, as the list's fold of them does ("7 paused
  // rules") — the user's call, 2 Dec 2026.
  { key: 'enabled', label: 'Enabled', control: 'toggle', order: ['on', 'off'], valueLabel: mapLabel({ on: 'On', off: 'Paused' }), valuesOf: v => [v.status === 'PAUSED' ? 'off' : 'on'] },
  // Below State and Enabled, not first (the user's call, 2 Dec 2026).
  { key: 'group', label: 'Group (Tags)', control: 'enum', valuesOf: v => [v.group || DEFAULT_GROUP] },
  { key: 'health', label: 'Health', control: 'enum', order: ['ok', 'error'], valueLabel: mapLabel({ ok: 'OK', error: 'Error' }), valuesOf: v => [v.health === 'error' ? 'error' : 'ok'] },
  { key: 'source', label: 'Source', control: 'enum', order: Object.keys(SOURCE_LABELS), valueLabel: mapLabel(SOURCE_LABELS), valuesOf: v => [sourceOf(v)] },
  { key: 'tag', label: 'Tags', control: 'tag' },
  { key: 'receiver_group', label: 'Receiver group', control: 'enum', searchable: true, valuesOf: v => (v.contactPoints ?? []).map(c => c.name).filter(Boolean) },
  { key: 'has_receiver', label: 'Has receiver', control: 'toggle', order: ['yes', 'no'], valueLabel: mapLabel(YES_NO), valuesOf: v => [(v.contactPoints ?? []).length ? 'yes' : 'no'] },
  { key: 'muted', label: 'Muted now', control: 'toggle', order: ['yes', 'no'], valueLabel: mapLabel(YES_NO), valuesOf: v => [v.suppression?.kind === 'mute' ? 'yes' : 'no'] },
  { key: 'type', label: 'Type', control: 'enum', order: ['static', 'anomaly'], valueLabel: mapLabel({ static: 'Static', anomaly: 'Anomaly' }), valuesOf: v => [v.kind] },
  { key: 'receiver_type', label: 'Receiver type', control: 'enum', order: RECEIVER_TYPE_ORDER, valueLabel: mapLabel(RECEIVER_TYPE_LABEL), valuesOf: v => [...new Set((v.receivers ?? []).map(r => r.type).filter(Boolean))] },
  { key: 'mute_group', label: 'Mute group', control: 'enum', searchable: true, valuesOf: v => (v.muteSchedules ?? []).map(m => m.name).filter(Boolean) },
  { key: 'grouping', label: 'Notification grouping', control: 'toggle', order: ['on', 'off'], valueLabel: mapLabel(ON_OFF), valuesOf: v => [v.groupingDisable ? 'off' : 'on'] },
  { key: 'query', label: 'Query contains', control: 'text', placeholder: 'PromQL contains…', textOf: v => `${v.query ?? ''} ${v.query2 ?? ''}` },
]

export const FILTER_BY_KEY = new Map(ALERT_FILTERS.map(f => [f.key, f]))
export const TEXT_KEYS = ALERT_FILTERS.filter(f => f.control === 'text').map(f => f.key)

/** A tag key's own filter entry, so `tag.<key>` reads like a catalog filter. */
export function tagFilter(tagKey) {
  return {
    key: `tag.${tagKey}`,
    label: `tag.${tagKey}`,
    control: 'enum',
    tagKey,
    searchable: true,
    valuesOf: v => tagValuesOf(v, tagKey),
  }
}

/** How a value reads under its key (`tag.*` values read as themselves). */
export function filterLabel(key, value) {
  return FILTER_BY_KEY.get(key)?.valueLabel?.(value) ?? value
}

/** How a key reads: a catalog label, or `tag.<key>` for a tag key. */
export function keyLabel(key) {
  return FILTER_BY_KEY.get(key)?.label ?? key
}

/** The distinct tag keys across the rules, sorted — one rail section each. */
export function tagKeysOf(rules) {
  const keys = new Set()
  for (const r of rules ?? []) for (const k of Object.keys(ruleLabels(r))) keys.add(k)
  return [...keys].sort((a, b) => a.localeCompare(b))
}

function matchKey(key, sel, view) {
  if (key.startsWith('tag.')) {
    const have = new Set(tagValuesOf(view, key.slice(4)))
    return [...sel].some(v => have.has(v))
  }
  const f = FILTER_BY_KEY.get(key)
  if (!f) return true // an unknown key (an old link's dropped filter) narrows nothing
  if (f.control === 'text') {
    const q = String([...sel][0] ?? '').trim()
    return !q || f.textOf(view).toLowerCase().includes(q.toLowerCase())
  }
  const vals = f.valuesOf(view).map(String)
  return [...sel].some(v => vals.includes(String(v)))
}

/** A rule carrying a selected value in every key that has one (OR within, AND across). */
export function matchSelection(view, selection) {
  for (const [key, sel] of Object.entries(selection ?? {})) {
    if (!sel?.size) continue
    if (!matchKey(key, sel, view)) return false
  }
  return true
}

const byOrder = order => (a, b) => {
  const ia = order.indexOf(a.value)
  const ib = order.indexOf(b.value)
  return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib) || a.value.localeCompare(b.value)
}
const byCount = (a, b) => b.count - a.count || a.value.localeCompare(b.value)
function sortValues(entries, order) {
  return entries.map(([value, count]) => ({ value: String(value), count })).sort(order ? byOrder(order) : byCount)
}

function countValues(rules, valuesOf, selectedKey, selection, order) {
  const counts = new Map()
  for (const r of rules ?? []) for (const v of new Set(valuesOf(r))) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1)
  for (const v of selection[selectedKey] ?? []) if (!counts.has(v)) counts.set(v, 0)
  return sortValues([...counts], order)
}

/**
 * Each enum/toggle filter's values with counts, `{ key: [{ value, count }] }`,
 * plus one entry per tag key (`tag.<key>`). Counts are over every rule, never
 * narrowed by the other filters (the reading Logs/Traces/Errors teach); a value
 * a link seeded that no rule carries stays listed at 0 so it can be unticked.
 */
export function buildFilterValues(rules, selection = {}, tagKeys = []) {
  const out = {}
  for (const f of ALERT_FILTERS) {
    if (f.control === 'text' || f.control === 'tag') continue
    out[f.key] = countValues(rules, f.valuesOf, f.key, selection, f.order)
  }
  for (const k of tagKeys) {
    const key = `tag.${k}`
    out[key] = countValues(rules, v => tagValuesOf(v, k), key, selection, null)
  }
  return out
}

/**
 * The quick chips above the list: a one-press preset, active when its values
 * are all selected. Each is a partial selection folded into the live one.
 */
export const QUICK_CHIPS = [
  { id: 'firing', label: 'Firing', sel: { state: ['firing'] } },
  { id: 'off', label: 'Switched off', sel: { enabled: ['off'] } },
  { id: 'no_receiver', label: 'No receiver', sel: { has_receiver: ['no'] } },
  { id: 'muted', label: 'Muted now', sel: { muted: ['yes'] } },
]

// ---------- The search bar ----------
//
// The bar is the shared TableQuerySearch, the field Home's services table and
// Infrastructure's tables use (revised 2026-12-02, at the user's request; the
// chip bar of 2026-11-26 is gone): its own small language, applied as it is
// typed, its text in the URL's `q`.

/**
 * A rule's state in one word, as the state counts above the list and the
 * search's `state:` both read it, so a count is always what its filter keeps:
 * critical or warning (firing at that severity), pending, error (it can't
 * evaluate), nodata, normal, or off (paused).
 */
export const RULE_STATE_WORDS = ['critical', 'warning', 'pending', 'error', 'nodata', 'normal', 'off']
export function ruleStateWord(view) {
  if (view?.status === 'PAUSED' || view?.state === 'paused') return 'off'
  const key = alertStateKey(view?.state, view?.severity)
  return key === 'ok' ? 'normal' : key ?? null
}

/**
 * `name:`, `group:`, `service:` and `label:`, plus free text: the fields the
 * Rules search had before the chip bar, so old `?q=` links read as they did.
 * One label is `label.team:alpha`, any label `label:alpha`; free text reads
 * names, groups, services and label values alike. `state:` (2026-12-03) is
 * what the state counts set — one of RULE_STATE_WORDS — and only when named:
 * a plain "error" still searches names, not rules that can't evaluate.
 */
export const RULE_SEARCH_FIELDS = [
  { name: 'name', key: 'name' },
  { name: 'group', key: 'group' },
  { name: 'service', key: 'service' },
  { name: 'label', key: 'labelText', tags: 'labels' },
  { name: 'state', key: 'state', free: false },
]

/** A rule as the search reads it. Its alerts' rendered names are searched with its own. */
export function searchRow(view) {
  const labels = Object.entries(ruleLabels(view))
  return {
    name: ruleNameText(view),
    group: view?.group || DEFAULT_GROUP,
    service: view?.scope?.service ?? '',
    state: ruleStateWord(view) ?? '',
    labelText: labels.flatMap(([k, values]) => values.map(v => `${k}=${v}`)).join(' '),
    labels: Object.fromEntries(labels.map(([k, values]) => [k, values.join(' ')])),
  }
}

/**
 * The search text as a query, or null when there is nothing to apply. Text
 * that does not parse filters nothing: the field says what is wrong with it.
 */
export function parseRuleSearch(q) {
  const parsed = parsePodQuery(q ?? '', RULE_SEARCH_FIELDS)
  return parsed.ok ? parsed.node : null
}

export const matchesRuleSearch = (node, view) => !node || matchesPod(node, searchRow(view), RULE_SEARCH_FIELDS)
