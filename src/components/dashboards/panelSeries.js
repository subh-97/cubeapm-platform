// What a panel draws, from what its queries returned (usePanelData's results).
// Pure, so the naming and the table's rows are tested without a browser.
//
// A series is named by its query's TITLE, then by the labels that tell it apart
// from the query's other series ("p90", "p90 · service=order-service"). With
// no title it is the labels alone, and a single unlabelled series is its
// query's calculation. Production names a titled series by its raw label,
// `__name__=avg`, and an untitled one "-" (study D6).

import { labelsToString } from '@/utils/explore/format'
import { valueOf, collectLabelKeys, splitCommonLabels } from '@/utils/explore/series'
import { cleanModel } from '@/utils/explore/editorState'

export const NAME_KEY = '__dash'

const CALC_LABELS = {
  rpm: 'RPM',
  error_percentage: 'Error %',
  latency_percentile: 'Latency %ile',
  latency_average: 'Avg latency',
}

/** A query's fallback name: its title, its calculation, or "Query n". */
export function queryName(query, index) {
  if (query?.title) return query.title
  const calc = cleanModel(query?.model)?.calculate
  if (calc === 'latency_percentile') return `p${cleanModel(query.model).value || 90}`
  return CALC_LABELS[calc] ?? `Query ${index + 1}`
}

/**
 * The labels that tell series apart, as text: the value alone when one label
 * varies ("order-service"), `k=v, …` when several do.
 */
export function labelText(labels, varying) {
  const keys = [...varying].filter(k => Object.prototype.hasOwnProperty.call(labels, k))
  if (keys.length === 1) return String(labels[keys[0]] ?? '')
  return labelsToString(labels, keys)
}

/** The labels worth naming a series by: every one but the metric's name. */
const ownLabels = metric => Object.fromEntries(Object.entries(metric ?? {}).filter(([k]) => k !== '__name__'))

/**
 * Every query's series as one list in Explore's shape, each metric replaced by
 * `{ [NAME_KEY]: name }` so Explore's legend and chart print the name as is.
 * `labelKey` is the panel's Labels choice: '' names by every varying label, a
 * key names by that label's value alone.
 *
 * @returns {Array<{ metric:object, values:Array, value?:number, reduceValue?:number, queryIndex:number, labels:object }>}
 */
export function namedSeries(results, { labelKey = '', multi = (results?.length ?? 0) > 1 } = {}) {
  const out = []
  for (const r of results ?? []) {
    const series = r.series ?? []
    const { varying } = splitCommonLabels(series, collectLabelKeys(series).filter(k => k !== '__name__'))
    for (const s of series) {
      const labels = ownLabels(s.metric)
      const tail = labelKey ? (labels[labelKey] ?? '') : labelText(labels, varying)
      const head = r.query?.title || (multi || !tail ? queryName(r.query, r.index) : '')
      const name = [head, tail].filter(Boolean).join(' · ') || queryName(r.query, r.index)
      out.push({ ...s, metric: { [NAME_KEY]: name }, labels, queryIndex: r.index })
    }
  }
  return out
}

/** Label keys a panel's Labels select can offer. */
export function labelKeysOf(results) {
  const keys = new Set()
  for (const r of results ?? []) for (const k of collectLabelKeys(r.series ?? [])) if (k !== '__name__') keys.add(k)
  return [...keys].sort()
}

/** One figure per series, highest first: the bar, pie and treemap read this. */
export function reducedValues(results, { formula = 'avg', labelKey = '' } = {}) {
  return namedSeries(results.slice(0, 1), { labelKey, multi: false })
    .map(s => ({ name: s.metric[NAME_KEY], value: valueOf(s, formula), labels: s.labels }))
    .filter(r => Number.isFinite(r.value))
    .sort((a, b) => b.value - a.value)
}

/**
 * A table: one row per label set (what the queries grouped by), one column
 * per query. A row a query has no series for reads empty in that column.
 *
 * @returns {{ columns:Array<{ index:number, title:string, query:object }>, rows:Array<{ key:string, label:string, labels:object, values:number[] }> }}
 */
export function tableModel(results, { formula = 'avg', labelKey = '' } = {}) {
  const columns = (results ?? []).map(r => ({ index: r.index, title: queryName(r.query, r.index), query: r.query }))
  const byKey = new Map()
  // One label across every row (the usual "by service"): rows are its values
  // and the column is named after it.
  const keys = new Set()
  for (const r of results ?? []) for (const s of r.series ?? []) for (const k of Object.keys(ownLabels(s.metric))) keys.add(k)
  const only = !labelKey && keys.size === 1 ? [...keys][0] : ''
  const key = labelKey || only
  results.forEach((r, col) => {
    for (const s of r.series ?? []) {
      const labels = ownLabels(s.metric)
      const label = key ? (labels[key] ?? '') : labelsToString(labels)
      let row = byKey.get(label)
      if (!row) {
        row = { key: label, label: label || '-', labels, values: columns.map(() => NaN) }
        byKey.set(label, row)
      }
      row.values[col] = valueOf(s, formula)
    }
  })
  return { columns, rows: [...byKey.values()], labelName: key }
}

/** Rows sorted by a column (-1 the label), missing values last either way. */
export function sortTableRows(rows, col, desc) {
  const dir = desc ? -1 : 1
  return [...rows].sort((a, b) => {
    if (col < 0) return dir * a.label.localeCompare(b.label)
    const av = a.values[col]
    const bv = b.values[col]
    const an = !Number.isFinite(av)
    const bn = !Number.isFinite(bv)
    if (an || bn) return an === bn ? 0 : an ? 1 : -1
    return dir * (av - bv)
  })
}

/**
 * Each query's reading, for a scorecard (which shows the first). The first
 * series is the one read; a scorecard over a grouped query reads its largest.
 */
export function scorecardValues(results, formula = 'avg') {
  return results.map(r => {
    const first = [...(r.series ?? [])].sort((a, b) => valueOf(b, formula) - valueOf(a, formula))[0]
    return { query: r.query, index: r.index, value: first ? valueOf(first, formula) : NaN, error: r.error }
  })
}

/** "29.06K" → ["29.06", "K"]; "50 ms" → ["50", "ms"]: a figure and its unit. */
export function splitUnit(text) {
  const m = /^(-?[\d.,]+)\s*(.*)$/.exec(String(text ?? ''))
  return m ? [m[1], m[2]] : [String(text ?? ''), '']
}

/** CSV text for a table panel: the label, then each column, raw numbers. */
export function tableCsv({ columns, rows }) {
  const esc = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const head = ['label', ...columns.map(c => c.title)].map(esc).join(',')
  const body = rows.map(r => [r.label, ...r.values.map(v => (Number.isFinite(v) ? v : ''))].map(esc).join(','))
  return [head, ...body].join('\n')
}
