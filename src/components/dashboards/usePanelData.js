// One panel's data: every visible query, run through Explore's engine
// (utils/explore/api.js) over the dashboard's window, with the dashboard's
// variables put in. Built on useExploreResult's rules (ARCH D5, D8): a run in
// flight never blanks what is on screen, and a superseded run is aborted.

import { useEffect, useMemo, useRef, useState } from 'react'
import { queryRange, queryReduced, queryRecords } from '@/utils/explore/api'
import { resolveRange } from '@/utils/timeRange'
import { queryText, substituteVariables } from '@/utils/dashboards/model'

const isAbort = err => err?.name === 'AbortError'

async function seriesFor({ datasource, query, formula, window, signal }) {
  const { start, end, step } = window
  if (formula === 'avg' || formula === 'sum') {
    return (await queryReduced({ datasource, query, start, end, step, formula, signal })).series
  }
  return (await queryRange({ datasource, query, start, end, step, signal })).series
}

/**
 * @param {object} panel        a saved or draft panel
 * @param {object} range        the app's time range
 * @param {{ variables?:Array, varValues?:object, runId?:number, enabled?:boolean }} [opts]
 * @returns {{ status:'idle'|'loading'|'ready'|'error', stale:boolean, resolved:object|null,
 *   results:Array<{ index:number, query:object, text:string, series:Array,
 *   rows?:Array, total?:number, error:string|null }> }}
 */
export function usePanelData(panel, range, { variables = [], varValues = {}, runId = 0, enabled = true } = {}) {
  const [state, setState] = useState({ status: 'idle', stale: false, resolved: null, results: [] })
  const type = panel?.type
  const formula = panel?.config?.legend?.formula ?? 'avg'

  const plan = useMemo(() => (panel?.config?.queries ?? [])
    .map((q, index) => ({ index, query: q, text: substituteVariables(queryText(q), variables, varValues) }))
    .filter(p => !p.query.hidden && p.text.trim()), [panel?.config?.queries, variables, varValues])

  const key = JSON.stringify({ type, formula, r: range, q: plan.map(p => [p.query.datasource, p.text]), runId, enabled })
  const argsRef = useRef(null)
  argsRef.current = { plan, range, type, formula, enabled }

  useEffect(() => {
    const a = argsRef.current
    if (!a.enabled || a.type === 'markdown' || !a.plan.length) {
      setState({ status: 'idle', stale: false, resolved: null, results: [] })
      return undefined
    }
    const resolved = resolveRange(a.range)
    const controller = new AbortController()
    const { signal } = controller
    let live = true
    setState(s => ({ ...s, status: 'loading', stale: s.results.length > 0, resolved }))

    const runOne = async ({ index, query, text }) => {
      const datasource = query.datasource || 'prometheus'
      try {
        if (a.type === 'logs') {
          const { rows, total } = await queryRecords({ datasource, query: text, ...resolved, signal })
          return { index, query, text, series: [], rows, total, error: null }
        }
        // Average and sum come reduced (with their points); "latest" is the
        // range itself, whose last point series.js reads.
        const f = a.formula
        const series = await seriesFor({ datasource, query: text, formula: f, window: resolved, signal })
        return { index, query, text, series, error: null }
      } catch (err) {
        if (isAbort(err)) throw err
        return { index, query, text, series: [], error: `Failed to fetch data: ${err?.message || err}` }
      }
    }

    Promise.all(a.plan.map(runOne)).then(results => {
      if (!live) return
      const allFailed = results.every(r => r.error)
      setState({ status: allFailed ? 'error' : 'ready', stale: false, resolved, results })
    }).catch(err => {
      if (!live || isAbort(err)) return
      setState(s => ({ ...s, status: 'error', stale: s.results.length > 0 }))
    })

    return () => { live = false; controller.abort() }
  }, [key])

  return state
}
