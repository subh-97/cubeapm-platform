import { createElement } from 'react'
import {
  CAPTURE_SEC, KEPT_DAYS, KEPT_FROM_MS, PROFILE_TYPES, UPLOAD_SEC, knownTraceId, lookUpTraces, profileRowsForWindow, profileVolumeForWindow,
} from '@/data/profiles'
import { BASE_TIME } from '@/data/timeWindow'
import { ChangeCell, TotalCell, TraceCell, TypeCell } from '@/components/profiles/ProfileCells'
import { browserColor } from '@/utils/chartPalette'
import { formatAmount } from '@/utils/profileFormat'
import { PROFILE_RAIL_FIELDS, translateQuery } from '@/utils/profilesUrl'
import { flattenLeaves } from '@/utils/queryTree'
import { profileUrl } from '@/utils/route'
import { STATUS } from '@/utils/status'

/**
 * Profiles as a dataset of the span explorer: what utils/explorerSources asks
 * of a source, answered for one row per profile. A module of its own, so that
 * the profile data is loaded with the Profiles pages and not with every page.
 */

/** How to turn profiling on, for the places that say a service has none. */
export const PROFILES_DOCS_URL = 'https://docs.cubeapm.com/profiling'

const SOURCE_NAMES = { datadog: 'Datadog', opentelemetry: 'OpenTelemetry' }

/* ---------- fields ---------- */

const text = (field, desc, rest) => ({ field, type: 'string', desc, highCard: false, ...rest })
const number = (field, desc) => ({ field, type: 'keyword', desc, highCard: true })

const FIELD_CATALOG = [
  text('service', 'Service the profile is of'),
  text('profile.type', 'What was measured (cpu, wall_time, alloc_space, heap, …)'),
  text('profile.runtime', 'Language runtime (java, go, nodejs, python)'),
  text('profile.source', 'Agent that sent it (datadog, opentelemetry)'),
  text('host.name', 'Host the process ran on'),
  // Two rows to an id and thousands of ids: nothing to pick from. A pattern
  // would need every id of the range worked out, so none is offered, and one
  // written by hand is refused (asksPartOfTrace).
  text('trace_id', 'Trace that ran during the capture', { highCard: true, ops: ['eq', 'exists'] }),
  text('version', 'Version of the service'),
  number('sample_count', 'Stack samples in the profile'),
  number('profile.value', 'The profile\'s total, in its own unit'),
  number('profile.pprof_size', 'File size (bytes)'),
  number('profile.duration_ns', 'Length of the capture (nanoseconds)'),
  text('profile.unit', 'Unit of the total (ns, bytes, count)'),
]

// Equal to no id, but there. A capture whose trace nobody has worked out has
// one all the same, so `trace_id:*` keeps it; and a filter that names ids has
// had their captures worked out (extraRowsFor), so what is left matches none.
const SOME_TRACE = '(not looked up)'

const BY_ID = new Set(['eq', 'neq', 'in', 'not_in'])
const BY_PRESENCE = new Set(['exists', 'empty'])
const WHOLE_ID = /^[0-9a-f]{32}$/i

const traceTerms = chips => flattenLeaves(chips).filter(c => c.field === 'trace_id' && !BY_PRESENCE.has(c.op))

/**
 * Whether a query looks for part of a trace id. That is refused: it would take
 * every id of the range, which holds the page for 0.8 s over a week and 3 s over
 * a month. A whole id is one however it was put (`trace_id:4bf9…`), and an exact
 * match means what it says.
 */
export const asksPartOfTrace = chips => traceTerms(chips).some(c => !BY_ID.has(c.op) && !WHOLE_ID.test(c.value))

// Set as a query is applied (extraRowsFor), which is before its rows are asked
// for anything. No row then shows an id, and a condition on a field that is not
// there matches nothing, so the few ids that happen to be known are not passed
// off as the answer.
let refused = false

/** A row's field. Never works out a trace: the list asks this of every row there is. */
function getValue(row, field) {
  if (field === '_msg' || field === 'message') {
    const { tags } = row
    return `${tags.service} ${tags['profile.type']} ${tags['host.name']} ${tags['profile.runtime']} ${tags['profile.source']}`
  }
  if (field === 'trace_id') return refused ? '' : knownTraceId(row) ?? SOME_TRACE
  return row.tags[field]
}

/**
 * What a query needs of the trace ids, worked out before it is applied to any
 * row: the captures the ids it names can belong to. It adds no rows; it is where
 * a source first sees the applied query.
 */
function extraRowsFor(_win, chips) {
  refused = asksPartOfTrace(chips)
  if (!refused) lookUpTraces(traceTerms(chips).flatMap(c => [c.value].flat().map(v => String(v).toLowerCase())))
  return null
}

/* ---------- the rail and the graph ---------- */

function buildFacets(rows) {
  const counts = PROFILE_RAIL_FIELDS.map(() => new Map())
  for (const { tags } of rows) {
    PROFILE_RAIL_FIELDS.forEach((field, i) => counts[i].set(tags[field], (counts[i].get(tags[field]) ?? 0) + 1))
  }
  return Object.fromEntries(PROFILE_RAIL_FIELDS.map((field, i) => [
    field,
    [...counts[i]].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
  ]))
}

const typeColor = type => browserColor(PROFILE_TYPES[type].hue)

const BANDS = Object.entries(PROFILE_TYPES).map(([key, { label }]) => ({
  key, label: key, color: typeColor(key), opacity: 0.85, desc: label,
}))

/* ---------- the table ---------- */

const draw = Cell => (row, _source, actions) => createElement(Cell, { row, ...actions })
const oneType = rows => rows.every(r => r.tags['profile.type'] === rows[0].tags['profile.type'])

const COLUMNS = [
  { key: 'service', label: 'service', width: 128 },
  { key: 'profile.type', label: 'type', width: 96, render: draw(TypeCell) },
  { key: 'host.name', label: 'host.name', width: 112 },
  {
    key: 'profile.value', label: 'Total', width: 68, align: 'right', render: draw(TotalCell),
    sortBy: row => row.tags['profile.value'],
    // Minutes and gigabytes have no order between them.
    sortBlocked: rows => (oneType(rows) ? null : 'Pick one profile type to sort by total'),
  },
  { key: 'change', label: 'vs 1 hour earlier', width: 140, align: 'right', render: draw(ChangeCell), sortBy: row => row.tags.change },
  {
    key: 'sample_count', label: 'samples', width: 84, align: 'right',
    render: row => row.tags.sample_count.toLocaleString('en-US'), sortBy: row => row.tags.sample_count,
  },
  { key: 'trace_id', label: 'trace_id', width: 168, mono: true, render: draw(TraceCell) },
  { key: 'profile.runtime', label: 'runtime', width: 72 },
  {
    key: 'profile.pprof_size', label: 'Size', width: 72, align: 'right',
    render: row => formatAmount(row.tags['profile.pprof_size'], 'bytes'), sortBy: row => row.tags['profile.pprof_size'],
  },
  { key: 'profile.source', label: 'source', width: 112, grow: true, render: row => SOURCE_NAMES[row.tags['profile.source']] },
]
const EXTRA_COLUMNS = [
  { key: 'version', label: 'version', width: 92 },
  { key: 'profile.unit', label: 'profile.unit', width: 92 },
  { key: 'profile.duration_ns', label: 'profile.duration_ns', width: 148, align: 'right', render: row => row.tags['profile.duration_ns'].toLocaleString('en-US') },
]
const ALL_COLUMNS = [...COLUMNS, ...EXTRA_COLUMNS]

// A sort's name in the address (PROFILE_SORTS) and the column that does it.
const SORT_COLUMNS = { total: 'profile.value', change: 'change', samples: 'sample_count', size: 'profile.pprof_size' }
/** The address's sort as the table's, `{ key, dir }`, and back. */
export const toTableSort = ({ key, dir }) => ({ key: SORT_COLUMNS[key] ?? 'time', dir })
export const fromTableSort = sort => (sort
  ? { key: Object.keys(SORT_COLUMNS).find(k => SORT_COLUMNS[k] === sort.key) ?? 'time', dir: sort.dir }
  : null)

const ENOUGH = { kind: 'preset', value: '15m' }

// Rows are listed by when a capture started, and the newest one that can be
// here started a capture and an upload ago.
function emptyFor({ total, win }) {
  if (total > 0) return { title: 'No profiles match these filters', clear: true }
  const title = 'No profiles in this range'
  if (win.end * 1000 <= KEPT_FROM_MS) return { title, text: `Profiles are kept for ${KEPT_DAYS} days, and this range ends before that.`, range: ENOUGH }
  if (Math.min(win.end, win.nowSec) - win.start < CAPTURE_SEC + UPLOAD_SEC) {
    return { title, text: 'A profile takes 5 minutes to record and is listed by when it started, so this range is too short to hold one.', range: ENOUGH }
  }
  return {
    title,
    text: 'To see a service here, turn on profiling in its agent.',
    link: { label: 'How to set up profiling', href: PROFILES_DOCS_URL },
  }
}

/* ---------- examples ---------- */

const is = (field, value, connector) => ({ field, op: 'eq', value, ...(connector && { connector }) })

const EXAMPLE_QUERIES = [
  { id: 'pq1', name: 'CPU profiles of payment-service', chips: [is('service', 'payment-service'), is('profile.type', 'cpu', 'AND')] },
  { id: 'pq2', name: 'Lock wait, every service', chips: [is('profile.type', 'lock_time')] },
  { id: 'pq3', name: 'Heap and allocations', chips: [{ field: 'profile.type', op: 'in', value: ['heap', 'alloc_space'] }] },
  { id: 'pq4', name: 'Profiles that carry a trace', chips: [{ field: 'trace_id', op: 'exists', value: '' }] },
]

const minutesAgo = m => new Date(BASE_TIME.getTime() - m * 60000)
const QUERY_HISTORY = [
  { id: 1, query: 'service:=payment-service AND profile.type:=cpu', time: minutesAgo(7), results: 34 },
  { id: 2, query: 'profile.type:=lock_time', time: minutesAgo(19), results: 56 },
  { id: 3, query: 'profile.type:=heap AND profile.runtime:=go', time: minutesAgo(74), results: 11 },
  { id: 4, query: 'service:=order-service AND profile.type:=wall_time', time: minutesAgo(160), results: 11 },
  { id: 5, query: 'profile.type:=goroutine', time: minutesAgo(420), results: 11 },
]

export const PROFILES_SOURCE = {
  id: 'profiles',
  title: 'Profiles',
  noun: { one: 'profile', many: 'profiles' },
  emptyText: 'No profiles match these filters',
  emptyFor,

  rowsForWindow: profileRowsForWindow,
  extraRowsFor,
  mergeExtraRows: null,

  volumeForWindow: profileVolumeForWindow,
  bands: BANDS,
  bandOf: row => row.tags['profile.type'],

  buildFacets,
  facetFieldsFor: facets => PROFILE_RAIL_FIELDS.filter(f => facets[f]?.length),

  fieldCatalog: FIELD_CATALOG,
  getValue,
  allFields: ALL_COLUMNS.map(({ key, label }) => ({ key, label })),
  defaultActiveFields: new Set(COLUMNS.map(c => c.key)),
  columnsFor: active => ALL_COLUMNS.filter(c => active.has(c.key)),

  // No column of a profile is a duration or a status, and it has no severity:
  // its bar is its type's colour.
  formatDuration: () => '',
  statusForStatusCode: () => STATUS.neutral,
  statusForRow: () => STATUS.neutral,
  badgeFor: row => ({ status: STATUS.neutral, label: row.tags['profile.type'] }),
  barColor: row => typeColor(row.tags['profile.type']),

  exampleQueries: EXAMPLE_QUERIES,
  queryHistory: QUERY_HISTORY,
  initialRecents: EXAMPLE_QUERIES.slice(0, 3).map(q => q.chips),

  placeholder: 'Type a field name (e.g. service, profile.type) or free text',
  freeTextNoun: 'profiles',
  freeTextMeta: 'Service, type, host, runtime or source',
  // Production's search: Enter takes a plain word, which is looked for anywhere
  // in those five, and its queries can be pasted in, or their values typed in
  // quotes.
  enterCommitsFreeText: true,
  freeTextLead: 'contains',
  quotedValues: true,
  translateQuery,

  csvColumns: [
    'time', 'service', 'profile.type', 'host.name', 'profile.value', 'profile.unit', 'change', 'sample_count', 'trace_id',
    'profile.runtime', 'profile.pprof_size', 'profile.source',
  ],
  csvPrefix: 'profiles',

  alertEmptyLabel: 'All profiles',
  alertNamePlaceholder: '',
  docsUrl: `${PROFILES_DOCS_URL}/explore`,
  // Explore has no profile dataset, and a row opens its own page rather than a
  // drawer with a Waterfall tab.
  exploreDatasource: null,
  traceDatasource: null,

  // Production's list refuses pipes and has no live tail and no alerts; it is
  // the one explorer whose list refreshes itself.
  features: { pipes: false, live: false, alert: false, autoRefresh: true },
  rowHref: row => profileUrl(row.id),
  rowLabel: row => `${row.service}, ${PROFILE_TYPES[row.tags['profile.type']].label} on ${row.tags['host.name']}, ${row.timeStr}`,
  reveal: true,
}
