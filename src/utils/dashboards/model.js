// The Dashboards module's model (docs/decisions/dashboards.md): the eight
// panel types, their sizes on the grid, where a new panel lands, how the list
// sorts and searches, how a variable reaches a query, and how a value picks
// its colour. Pure functions only; the store and the pages build on these.
//
// The saved shape is production's (docs/dashboards/reference/production-study
// §19) less its group: a dashboard is { id, title, config, permissions,
// variables, panels }, a panel is { id, type, title, layout: { x, y, w, h }, config }, and
// a panel's queries are { title, unit, datasource, query, model } with the
// model the Explore and alert editors already read. Keeping the shape means a
// real backend later is a change to the store, not to the pages.

import {
  buildQuickQuery, buildAdvancedQuery, buildLogsqlQuery, defaultQuickModel, defaultBuilderModel, emptyPair,
} from '@/utils/explore/builders'
import { cleanModel } from '@/utils/explore/editorState'
import { statusColor } from '@/utils/status'
import { parsePodQuery, matchesPod } from '@/utils/tableQuery'

// ---------- The grid ----------

/** react-grid-layout's props, as production sets them (study §4). */
export const GRID = Object.freeze({
  cols: 12,
  rowHeight: 32,
  margin: [8, 8],
  containerPadding: [0, 0],
  compactType: 'vertical',
  draggableHandle: '.dbp-drag',
  resizeHandles: ['se'],
})

/** A panel's height in px for `h` rows: 32·h + 8·(h−1). */
export const rowsToPx = h => GRID.rowHeight * h + GRID.margin[1] * (h - 1)

// ---------- Panel types ----------

/**
 * Every panel type, in the palette's order. `size` is where a new one starts
 * (production starts every panel full width and six rows tall, study D14;
 * these are sized for what each type draws). `queries` is how many queries the
 * editor offers: many (columns) or one. A scorecard is one: its secondary
 * figure went at the user's request (2026-12-02).
 */
export const PANEL_TYPES = Object.freeze([
  { type: 'linechart', label: 'Line Chart', size: { w: 6, h: 8 }, queries: 'many', min: { w: 3, h: 4 } },
  { type: 'scorecard', label: 'Scorecard', size: { w: 3, h: 4 }, queries: 'one', min: { w: 2, h: 3 } },
  { type: 'table', label: 'Table', size: { w: 6, h: 8 }, queries: 'many', min: { w: 3, h: 4 } },
  { type: 'logs', label: 'Logs Table', size: { w: 12, h: 9 }, queries: 'one', min: { w: 4, h: 4 } },
  { type: 'markdown', label: 'Markdown', size: { w: 4, h: 4 }, queries: 'none', min: { w: 2, h: 2 } },
  { type: 'bar_horizontal', label: 'Horizontal Bar Chart', size: { w: 6, h: 8 }, queries: 'one', min: { w: 3, h: 4 } },
  { type: 'pie', label: 'Pie Chart', size: { w: 4, h: 8 }, queries: 'one', min: { w: 3, h: 4 } },
  { type: 'treemap', label: 'TreeMap', size: { w: 6, h: 8 }, queries: 'one', min: { w: 3, h: 4 } },
])

const TYPE_BY_ID = new Map(PANEL_TYPES.map(t => [t.type, t]))
export const panelType = type => TYPE_BY_ID.get(type) ?? null
export const panelTypeLabel = type => panelType(type)?.label ?? type

// ---------- Placement ----------

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Where a panel of `w`×`h` goes: the first slot, top to bottom then left to
 * right, that it fits into without moving anything. Production drops every new
 * panel full width under the first row and pushes the rest down (study D14),
 * which undoes whatever arrangement the reader had made.
 */
export function firstFreeSlot(layouts, w, h, cols = GRID.cols) {
  const width = Math.min(Math.max(1, w), cols)
  const bottom = layouts.reduce((m, l) => Math.max(m, l.y + l.h), 0)
  for (let y = 0; y <= bottom; y++) {
    for (let x = 0; x + width <= cols; x++) {
      const box = { x, y, w: width, h }
      if (!layouts.some(l => overlaps(l, box))) return { x, y }
    }
  }
  return { x: 0, y: bottom }
}

// ---------- Queries ----------

/** The unit a Quick calculation reads in: latency is time, the rest a number. */
export function unitForModel(model) {
  return /^latency_/.test(model?.calculate ?? '') ? 'time' : 'number'
}

/** The query a model spells, or the stored text when the model is Code. */
export function queryText(q) {
  const model = cleanModel(q?.model)
  if (model?.type === 'quick') return buildQuickQuery(model)
  if (model?.type === 'advanced') return buildAdvancedQuery(model)
  if (model?.type === 'builder') return buildLogsqlQuery(model)
  return String(q?.query ?? '')
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A query with the dashboard's variables put in (`{{name}}`, as production
 * spells them). One value replaces the placeholder as it is. Several, where
 * the placeholder is a label matcher's value (`service="{{service}}"`), turn
 * the matcher into a regex over all of them; anywhere else they are joined
 * with `|`. Nothing picked reads the initial selection; a multi-value variable
 * with nothing picked and no initial one matches everything ("All"). Otherwise
 * the placeholder is left as written, so the query fails loudly rather than
 * matching an empty string (study D4).
 */
export function substituteVariables(query, variables = [], values = {}) {
  let out = String(query ?? '')
  for (const v of variables) {
    if (!v?.name) continue
    const token = `{{${v.name}}}`
    if (!out.includes(token)) continue
    const given = (values[v.name] ?? []).filter(x => x !== '')
    const picked = given.length ? given : initialValues(v).filter(x => x !== '')
    if (!picked.length) {
      // A multi-value variable with nothing picked means all of them.
      if (v.multi) out = out.replace(new RegExp(`([\\w.]+)\\s*=\\s*"${escapeRe(token)}"`, 'g'), '$1=~".*"')
      continue
    }
    if (picked.length > 1) {
      const alt = picked.map(escapeRe).join('|')
      out = out.replace(new RegExp(`([\\w.]+)\\s*(!?)=\\s*"${escapeRe(token)}"`, 'g'), (_, label, neg) => `${label}${neg ? '!~' : '=~'}"${alt}"`)
      out = out.split(token).join(picked.join('|'))
    } else {
      out = out.split(token).join(picked[0])
    }
  }
  return out
}

/** The names of the variables a query mentions. */
export function variablesIn(query) {
  return [...new Set([...String(query ?? '').matchAll(/\{\{([\w:.-]+)\}\}/g)].map(m => m[1]))]
}

/** A variable's starting selection, as a list. */
export function initialValues(variable) {
  const items = variable?.initialValue?.items
  if (Array.isArray(items) && items.length) return items.map(String)
  return variable?.multi ? [] : (variable?.options?.[0] != null ? [String(variable.options[0])] : [])
}

// ---------- Colour ----------

/**
 * Severities a threshold or a mapping can paint with. Production lets a
 * threshold be any hex (study §15); here every one resolves through status.js
 * (CLAUDE.md rule 1), so a scorecard's red is the same red as a service's.
 */
export const SEVERITIES = Object.freeze([
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warning' },
  { value: 'healthy', label: 'Healthy' },
  { value: 'info', label: 'Info' },
])

/** Steps sorted high to low, numbers only. */
export function sortedSteps(steps) {
  return (steps ?? [])
    .filter(s => Number.isFinite(Number(s?.value)))
    .map(s => ({ ...s, value: Number(s.value) }))
    .sort((a, b) => b.value - a.value)
}

/** The severity of the highest threshold `v` reaches, or null below them all. */
export function thresholdStatus(v, thresholds) {
  if (!Number.isFinite(v)) return null
  const hit = sortedSteps(thresholds?.steps).find(s => v >= s.value)
  return hit?.status ?? null
}

/**
 * A mapping that matches `v`, first match wins (study §15): an exact value, or
 * a range with both ends included and an empty end unbounded.
 */
export function matchMapping(v, mappings) {
  for (const m of mappings ?? []) {
    if (m.kind === 'range') {
      const from = m.from === '' || m.from == null ? -Infinity : Number(m.from)
      const to = m.to === '' || m.to == null ? Infinity : Number(m.to)
      if (Number.isFinite(v) && v >= from && v <= to) return m
    } else if (m.value !== '' && m.value != null && Number(m.value) === v) {
      return m
    }
  }
  return null
}

/** What a reading shows as: mapped text if any, and the colour it takes. */
export function presentValue(v, { thresholds, mappings } = {}) {
  const mapped = matchMapping(v, mappings)
  const status = mapped?.status || thresholdStatus(v, thresholds)
  return { text: mapped?.text || null, status, color: status ? statusColor(status) : null }
}

// ---------- The list ----------

// One flat list. Production files every dashboard under a group and lists
// them as folds (study §2); groups were removed here at the user's request, so
// a dashboard has no group and the list is every dashboard, A–Z.

/** Every dashboard A–Z by title, numbers in order ("Ops 2" before "Ops 10"). */
export function sortDashboards(dashboards) {
  return [...dashboards].sort((a, b) => String(a.title).localeCompare(String(b.title), undefined, { numeric: true, sensitivity: 'base' }))
}

/**
 * The list's search field: Home's services search (TableSearch) with one
 * field, the title — `dashboard:pay`, or a plain word, which reads the title
 * too (the user's call, 2026-12-02; a plain text box until then).
 */
export const DASHBOARD_SEARCH_FIELDS = [{ name: 'dashboard', key: 'title' }]

/**
 * The dashboards a search keeps: its query over their titles, ignoring case.
 * Text that does not parse keeps every one; the field says what is wrong.
 */
export function searchDashboards(dashboards, text) {
  const parsed = parsePodQuery(String(text ?? ''), DASHBOARD_SEARCH_FIELDS)
  if (!parsed.ok || !parsed.node) return dashboards
  return dashboards.filter(d => matchesPod(parsed.node, { title: String(d.title ?? '') }, DASHBOARD_SEARCH_FIELDS))
}

// ---------- Panels ----------

let panelSeq = 0
/** A panel id unique within a session; the store renumbers nothing. */
export const newPanelId = () => `p-${Date.now().toString(36)}-${(panelSeq++).toString(36)}`

/**
 * A new query. It opens on something that draws — RPM by service, or a count
 * of logs — rather than on production's empty CALCULATE (CLAUDE.md rule 5);
 * a Logs Table lists records, so its query has no stats pipe, and a scorecard
 * reads one figure, so its query is not grouped.
 */
export function blankQuery(datasource = 'prometheus', { records = false, single = false } = {}) {
  const model = datasource === 'prometheus'
    ? { ...defaultQuickModel(), ...(single ? { groupBy: [] } : null) }
    : records ? { type: 'builder', streamPairs: [emptyPair()], labelPairs: [emptyPair()], pipes: [] } : defaultBuilderModel(datasource)
  const q = { title: '', unit: unitForModel(model), datasource, query: '', model }
  return { ...q, query: queryText(q) }
}

/** A new panel of `type`, with the settings production starts it on. */
export function newPanel(type) {
  const t = panelType(type)
  const config = {
    queries: type === 'markdown' ? [] : [type === 'logs' ? blankQuery('vlogs', { records: true }) : blankQuery('prometheus', { single: type === 'scorecard' })],
    legend: { pos: 'right', label: [], formula: 'avg' },
    stack: false,
    showSearch: false,
    defaultSortCol: 0,
  }
  if (type === 'logs') config.logs = { showFieldsSelector: false, showAllFields: true, showMenu: true, showText: true, showStream: false, loadOnScroll: true }
  if (type === 'markdown') config.markdown = { text: '', fontSize: 14 }
  return { id: null, type, title: '', layout: { x: 0, y: 0, ...(t?.size ?? { w: 6, h: 6 }) }, config }
}

/** Whether a panel can be saved: a title, and something to show. */
export function panelProblem(panel) {
  if (!String(panel?.title ?? '').trim()) return 'Give the panel a title.'
  if (panel.type === 'markdown') return String(panel.config?.markdown?.text ?? '').trim() ? null : 'Write some Markdown.'
  const queries = (panel.config?.queries ?? []).filter(q => !q.hidden)
  if (!queries.some(q => queryText(q).trim())) return 'Build a query for the panel.'
  return null
}

/** Whether a dashboard can be saved. */
export function dashboardProblem(dash) {
  if (!String(dash?.title ?? '').trim()) return 'Give the dashboard a title.'
  if (!dash.panels?.length) return 'Add at least one panel.'
  return null
}

/**
 * A model with the dashboard's variables put in, for a handoff that leaves the
 * dashboard (Create Alert, Explore): a row whose value is `{{name}}` takes the
 * variable's selection, and a single-value operator becomes its regex form
 * when the selection is several values.
 */
export function substituteModel(model, variables = [], values = {}) {
  if (!model || typeof model !== 'object') return model
  const fix = pairs => (pairs ?? []).map(p => {
    const vals = (p.values ?? []).flatMap(v => {
      const m = /^\{\{([\w:.-]+)\}\}$/.exec(String(v))
      const variable = m && variables.find(x => x.name === m[1])
      if (!variable) return [v]
      const picked = (values[variable.name] ?? initialValues(variable)).filter(x => x !== '')
      return picked.length ? picked : [v]
    })
    const operator = vals.length > 1 && (p.operator === '=' || p.operator === '!=') ? `${p.operator === '=' ? '=' : '!'}~` : p.operator
    return { ...p, operator, values: vals }
  })
  return {
    ...model,
    ...(model.labelPairs ? { labelPairs: fix(model.labelPairs) } : null),
    ...(model.streamPairs ? { streamPairs: fix(model.streamPairs) } : null),
  }
}
