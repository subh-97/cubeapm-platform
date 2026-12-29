import { useMemo } from 'react'
import { mobileErrorGroupsForWindow, mobileErrorKindsForWindow, mobileSummaryForWindow } from '@/data/mobile'
import { MOBILE_ERROR_GROUPS } from '@/utils/mobileUrl'
import { httpCodeClass, httpReason } from '@/utils/errorsPage'
import LegendLineChart from '@/components/charts/LegendLineChart'
import ErrorGroupsPanel from '@/components/errors/ErrorGroupsPanel'
import BreakAtSlashes from '@/components/browser/BreakAtSlashes'
import BackendLink from './BackendLink'
import FigureCard from './FigureCard'
import { fmtWhole, linesOf } from './figures'
import { NO_ANSWER, errorGroupFilters, errorRow, fmtPctWord, kindWord, plural, tracesFilters } from './mobileLabels'

const GROUP_LABELS = { status: 'By status', path: 'By path', kind: 'By kind' }
const SIDES = MOBILE_ERROR_GROUPS.map(id => ({ id, label: GROUP_LABELS[id] }))
// Lower than the service page's 132px, as Browser's are, so a screen holds more
// of a list this long; .mob-errors .err-spark in mobile.css says the same.
const SPARK_HEIGHT = 88

const whereOf = g => g.endpoint
const renderWhere = g => <BreakAtSlashes text={g.endpoint} />
const textOf = g => [g.endpoint, g.exception, g.message, kindWord(g.category), g.title, g.backend?.service].join(' ')

// An answer as the Errors page and the waterfall chip it, then its reason, or,
// where a row holds several answers, how many of each.
function Answer({ code, count }) {
  const none = code === '0'
  return (
    <span className="errp-code-item">
      <span className={`tw-code ${none ? 'is-5xx' : httpCodeClass(code)}`}>{none ? NO_ANSWER : code}</span>
      <span className="errp-code-reason">{count == null ? httpReason(code) : count.toLocaleString()}</span>
    </span>
  )
}
const renderError = g => (
  <span className="mob-err" title={g.title || undefined}>
    <span className="errp-codes">
      {g.code == null ? g.codes.map(c => <Answer key={c.value} code={c.value} count={c.count} />) : <Answer code={g.code} />}
    </span>
    {g.message && <span className="err-exc-msg">{g.message}</span>}
  </span>
)

// A card with nothing to add keeps the line its neighbours use, so the three
// charts stand level.
const NOTHING = '\u00a0'
const nothing = () => NOTHING
const ofRequests = s => (s ? `${s.failed.toLocaleString()} of ${s.requests.toLocaleString()} requests` : NOTHING)
const shareOfFailures = s => (s?.noAnswerPct != null ? `${fmtPctWord(s.noAnswerPct)} of failures` : NOTHING)

const kindLines = (win, scope) => {
  const rows = mobileErrorKindsForWindow(win, scope).map(k => ({ ...k, endpoint: kindWord(k.category) }))
  return linesOf(rows, rows)
}

/** The requests that failed on phones, by where and how. A row opens them in Mobile Traces. */
export default function MobileErrorsTab({ page }) {
  const { win, scope, state } = page
  const by = state.group
  const { total, groups } = useMemo(() => mobileErrorGroupsForWindow(win, scope, by), [win, scope, by])
  const rows = useMemo(() => groups.map(g => errorRow(g, by)), [groups, by])
  const kinds = useMemo(() => kindLines(win, scope), [win, scope])
  // How often each address fails, for the sentence its service's link carries.
  const pctOf = useMemo(() => {
    const known = new Map()
    return (g) => {
      const key = `${g.method} ${g.domain}${g.path}`
      if (!known.has(key)) known.set(key, mobileSummaryForWindow(win, scope, { endpoint: `${g.method} ${g.domain}`, path: g.path })?.httpErrPct ?? null)
      return known.get(key)
    }
  }, [win, scope])

  return (
    <>
      <div className="charts-row">
        <FigureCard figure="failed" page={page} note={nothing} />
        <FigureCard figure="httpErrPct" page={page} note={ofRequests} />
        <FigureCard figure="noAnswer" page={page} note={shareOfFailures} />
      </div>
      <div className="panel">
        <LegendLineChart
          title="Failed requests by kind of call"
          {...kinds} dataKey="errors" fmtFn={fmtWhole} yTop={0}
          legendSort="valueDesc" legendScroll noun="kinds of call" searchPlaceholder="Search kinds of call…"
          syncId={page.syncId} win={win} onFocus={page.onFocus}
          forWindow={w => kindLines(w, scope)}
        />
      </div>
      <div className={`mob-errors is-${by}`}>
        <ErrorGroupsPanel
          key={by}
          sides={SIDES}
          side={by}
          onSide={group => page.refine({ group })}
          groups={rows}
          whereOf={whereOf}
          renderWhere={renderWhere}
          whereTitle={by === 'kind' ? 'Kind of call' : 'Endpoint'}
          renderUnder={g => g.backend && (
            <span className="mob-under"><BackendLink backend={g.backend} errPct={pctOf(g)} page={page} /></span>
          )}
          renderError={renderError}
          textOf={textOf}
          sparkHeight={SPARK_HEIGHT}
          onOpenRow={g => page.openTraces(tracesFilters(errorGroupFilters(g, by), state))}
          openTitle="View these requests in Mobile Traces"
          openVerb="View requests to"
          prevText={page.prevText}
          win={win}
          onFocus={page.onFocus}
          syncId={page.syncId}
          headRight={<span className="mob-muted">{plural(total, 'failed request')}</span>}
          search={page.search}
          onSearch={page.onSearch}
          searchPlaceholder={by === 'kind' ? 'Search kinds of call or errors…' : 'Search endpoints or errors…'}
          noun={by === 'status' ? 'errors' : by === 'path' ? 'endpoints' : 'kinds of error'}
          emptyText={`No failed requests in ${win.label}`}
        />
      </div>
    </>
  )
}
