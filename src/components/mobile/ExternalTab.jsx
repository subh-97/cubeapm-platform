import { useMemo } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { mobileExternalForWindow, mobilePathsForWindow, mobileSummaryForWindow } from '@/data/mobile'
import { statusForMobileHttpErrors } from '@/utils/status'
import { fmtLoadTime, fmtLoadTimeTick, fmtPct2 } from '@/components/charts/chartDefaults'
import LegendLineChart from '@/components/charts/LegendLineChart'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import InfoTip from '@/components/shared/InfoTip'
import ScopeBar from '@/components/shared/ScopeBar'
import StatusDot from '@/components/shared/StatusDot'
import BackendLink from './BackendLink'
import FigureCard from './FigureCard'
import MobLink from './MobLink'
import MobPanel from './MobPanel'
import { fmtWhole, linesOf } from './figures'
import { backendSentence, requestFilters, tracesFilters } from './mobileLabels'

const MENU_COLUMNS = ['Requests', 'Response time (avg)', 'Errors']

// Production names an endpoint 'HTTP POST api.stripe.com' and writes it so in
// the address; every row here is HTTP, so the word stays in the address.
const PREFIX = 'HTTP '
const sectionOf = endpoint => PREFIX + endpoint
const endpointOf = section => (section.startsWith(PREFIX) ? section.slice(PREFIX.length) : section)

const RATED = ['warning', 'critical']
const rowKey = r => r.id
const childrenOf = r => r.paths
const has = (text, q) => text.toLowerCase().includes(q)

// The endpoints a search keeps: by their own name with every path, or by the
// paths that match, which then stand open under them.
function searchRows(rows, q) {
  if (!q) return { shown: rows, opened: [] }
  const opened = []
  const shown = rows.flatMap((r) => {
    if (has(r.endpoint, q)) return [r]
    const paths = r.paths.filter(p => has(`${p.endpoint}${p.path} ${p.backend?.service ?? ''}`, q))
    if (!paths.length) return []
    opened.push(r.id)
    return [{ ...r, paths }]
  })
  return { shown, opened }
}

function columnsFor(page, picked, onPick) {
  return [
    {
      key: 'endpoint', label: 'Endpoint', align: 'left', mono: true,
      info: <InfoTip label="About Endpoint">Who the app called: the method and the host. Open one to see its paths.</InfoTip>,
      render: r => (
        <button type="button" className="mob-name" aria-pressed={picked === r.id} onClick={(e) => { e.stopPropagation(); onPick(r) }}>
          {r.path ?? r.endpoint}
        </button>
      ),
    },
    { key: 'requests', label: 'Requests', render: r => fmtWhole(r.requests) },
    { key: 'responseMs', label: 'Response time (avg)', render: r => fmtLoadTime(r.responseMs) || '—' },
    { key: 'errors', label: 'Errors', render: r => fmtWhole(r.errors) },
    {
      // Drawn ×5: the rates sit under a tenth, and at their true width every
      // bar but the failing call's would be a sliver.
      key: 'errPct', label: 'Error %',
      render: (r) => {
        const status = statusForMobileHttpErrors(r.errPct)
        return (
          <span className="mob-rated">
            {RATED.includes(status) && <StatusDot status={status} size="sm" />}
            <CellBar fill={(r.errPct ?? 0) * 5}>{fmtPct2(r.errPct) || '—'}</CellBar>
          </span>
        )
      },
    },
    {
      key: 'backend', label: 'Answered by', align: 'left', sortable: false,
      info: (
        <InfoTip label="About Answered by">
          The backend service in CubeAPM that serves this path. It can fail fewer calls than phones do, because phones also count calls that never reached it. Third parties have none.
        </InfoTip>
      ),
      render: (r) => {
        if (!r.path) return null
        return r.backend ? <BackendLink backend={r.backend} errPct={r.errPct} page={page} /> : <span className="mob-muted">—</span>
      },
    },
    {
      key: 'traces', label: <span className="sr-only">Mobile Traces</span>, sortable: false,
      render: (r) => {
        const title = `View these requests in Mobile Traces: ${r.endpoint}${r.path ?? ''}`
        return (
          <button
            type="button" className="row-icon-btn" title={title} aria-label={title}
            onClick={(e) => { e.stopPropagation(); page.openTraces(tracesFilters(requestFilters(r), page.state)) }}
          >
            <ArrowUpRight strokeWidth={2} aria-hidden="true" />
          </button>
        )
      },
    },
  ]
}

const CSV_COLUMNS = [
  { label: 'endpoint', value: r => r.endpoint },
  { label: 'path', value: r => r.path ?? '' },
  { label: 'requests', value: r => r.requests },
  { label: 'response_time_avg_ms', value: r => r.responseMs },
  { label: 'errors', value: r => r.errors },
  { label: 'error_pct', value: r => r.errPct },
  { label: 'answered_by', value: r => r.backend?.service ?? '' },
]

/**
 * Who the app called and how it went: every host with its paths under it. The
 * cards are the whole app's until something is picked, and then that one's.
 */
export default function ExternalTab({ page }) {
  const { state, scope, win } = page
  const data = useMemo(() => mobileExternalForWindow(win, scope), [win, scope])
  const endpoint = endpointOf(state.section)
  const { endpoint: path } = state
  const picked = endpoint + path

  const show = (name, at = '') => page.go({ ...state, section: name ? sectionOf(name) : '', endpoint: at })
  // Picking what is picked lets go of it: a path back to its endpoint, an
  // endpoint back to all of them.
  const pick = r => (r.path
    ? show(r.endpoint, r.id === picked ? '' : r.path)
    : show(r.id === picked ? '' : r.endpoint))

  const q = page.search.trim()
  const { shown, opened } = useMemo(() => searchRows(data.rows, q.toLowerCase()), [data.rows, q])
  const expanded = useMemo(() => new Set([...opened, endpoint]), [opened, endpoint])

  const row = data.rows.find(r => r.endpoint === endpoint)
  const pathRow = path ? row?.paths.find(p => p.path === path) : null
  const at = endpoint ? { endpoint, path: path || undefined } : null
  const its = at ? mobileSummaryForWindow(win, scope, at) : null

  const errorsOf = () => {
    const to = { ...page.onTab('errors'), group: 'path', q: picked }
    return <MobLink href={page.hrefOf(to)} onOpen={() => page.go(to)}>Open its failed requests</MobLink>
  }

  // With a path picked the graph is its endpoint's paths, so that the line it
  // picks out is what the strip and the cards are about.
  const byPath = Boolean(path && row)
  const drawn = w => (byPath ? mobilePathsForWindow(w, scope, endpoint) : mobileExternalForWindow(w, scope))
  const lines = (d, key) => linesOf(d.rows, d.series[key])
  const chartOf = key => ({ dataKey: key, ...lines(drawn(win), key), forWindow: w => lines(drawn(w), key) })
  const chart = {
    syncId: page.syncId, win, onFocus: page.onFocus,
    legendSort: 'valueDesc', legendScroll: true,
    // A line picked in a legend is the row picked in the table: one pick.
    ...(byPath
      ? { labelKey: 'path', noun: 'paths', searchPlaceholder: 'Search paths…', selected: path, onSelect: name => show(endpoint, name ?? '') }
      : { noun: 'endpoints', searchPlaceholder: 'Search endpoints…', selected: endpoint || null, onSelect: name => show(name ?? '') }),
  }

  return (
    <>
      {at && (
        <ScopeBar
          label={<>Showing <span className="rt-scope-host">{picked}</span></>}
          detail={its?.empty === 'call' ? 'The app does not call this address, so there is nothing to show for it.'
            : pathRow?.backend ? backendSentence(pathRow.backend, pathRow.errPct) || null : null}
          action={(
            <>
              {pathRow?.backend && (
                <BackendLink backend={pathRow.backend} errPct={pathRow.errPct} page={page}>{`Open ${pathRow.backend.service}`}</BackendLink>
              )}
              {its?.failed > 0 && errorsOf()}
              {its?.requests > 0 && (
                <MobLink onOpen={() => page.openTraces(tracesFilters(requestFilters({ endpoint, path }), state))}>View these requests in Mobile Traces</MobLink>
              )}
            </>
          )}
          onClear={() => show('')}
          clearLabel="Show all endpoints"
        />
      )}
      <div className="charts-row">
        <FigureCard figure="requests" page={page} at={at} />
        <FigureCard figure="responseMs" page={page} at={at} />
        <FigureCard figure="httpErrPct" page={page} at={at} />
      </div>
      <MobPanel
        page={page}
        title="External"
        menuColumns={MENU_COLUMNS}
        noun="endpoints"
        shown={shown.length}
        total={data.rows.length}
        csv={{ name: 'mobile-external', columns: CSV_COLUMNS, rows: shown.flatMap(r => [r, ...r.paths]) }}
        graph={(
          <>
            <LegendLineChart title="Requests" fmtFn={fmtWhole} yTop={0} {...chartOf('requests')} {...chart} />
            <LegendLineChart title="Response time (avg)" fmtFn={fmtLoadTime} axisFormat={fmtLoadTimeTick} yTop={0} {...chartOf('responseMs')} {...chart} />
            <LegendLineChart title="Errors" fmtFn={fmtWhole} yTop={0} {...chartOf('errors')} {...chart} />
          </>
        )}
        table={(
          <SortableTable
            className="mob-table mob-external"
            columns={columnsFor(page, picked, pick)}
            rows={shown}
            rowKey={rowKey}
            defaultSort="errors"
            onRowClick={pick}
            selectedKey={picked || undefined}
            tree={{ childrenOf, expanded, onToggle: key => show(key === endpoint ? '' : key) }}
            empty={q ? `No endpoints match "${q}"` : 'No requests in this time range'}
          />
        )}
      />
    </>
  )
}
