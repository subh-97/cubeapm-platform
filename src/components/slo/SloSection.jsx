import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { ArrowRight, Pencil, Target } from 'lucide-react'
import CardChart from '@/components/charts/CardChart'
import { LIMIT_DASH, fmtPct1 } from '@/components/charts/chartDefaults'
import { ChartMenuContext } from '@/components/charts/chartView'
import AlertStateChip from '@/components/alerts/shared/AlertStateChip'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import { undoNote } from '@/components/alerts/shared/undoNote'
import EmptyState from '@/components/shared/EmptyState'
import InfoTip from '@/components/shared/InfoTip'
import { useAlerts } from '@/hooks/useAlerts'
import { findEndpoint } from '@/data/endpoints'
import { BUDGET_DAYS, budgetSpentSeries, endpointBudgets } from '@/data/slo'
import { RESOURCE_COLORS } from '@/utils/chartPalette'
import { errorsSearch } from '@/utils/errorsUrl'
import { openInPlace } from '@/utils/plainClick'
import { alertRuleUrl, routeUrl } from '@/utils/route'
import { leftText, runsOutSentence, spentText, TARGET_FROM, targetSentence } from '@/utils/slo/sloFormat'
import { sloUrl } from '@/utils/slo/sloUrl'
import { budgetMenu } from './budgetMenu'
import SloStateChip from './SloStateChip'
import './slo.css'

// Opened by few of the readers of this tab, and it brings the alert editor's
// receiver cards with it.
const SloDrawer = lazy(() => import('./SloDrawer'))

const axisPct = v => `${Math.round(v).toLocaleString('en-US')}%`

const WORDS = {
  error: {
    name: 'Errors',
    chart: 'Error budget spent',
    info: 'Each point is the share of the 28-day budget spent by then: the failures of the 28 days before it, against what the target allows. At 100% the objective is missed. It counts requests, so it can differ a little from the average on the Error % card.',
    skipped: { title: 'Errors are not counted here', text: 'Failures on this endpoint are left out of the SLO page.' },
  },
  latency: {
    name: 'Latency',
    chart: 'Latency budget spent',
    info: 'Each point is the share of the 28-day budget spent by then: the slow requests of the 28 days before it, against what the target allows. At 100% the objective is missed.',
    skipped: { title: 'Latency is not counted here', text: 'Slow requests on this endpoint are left out of the SLO page.' },
  },
}
const SPEEDS = [{ speed: 'fast', label: 'Fast burn' }, { speed: 'slow', label: 'Slow burn' }]

// The card over any window: what had been spent at each point, under the line
// it must not reach. The limit's colour, not red: which series this is, is not
// how bad it is (CLAUDE.md rule 2).
function cardOf(entry, objective, target, win) {
  const spent = budgetSpentSeries(entry, objective, target, win)
  const last = spent.findLast(r => r.value != null)
  return {
    series: [
      { key: 'spent', label: 'Spent', color: RESOURCE_COLORS.used, rows: spent },
      { key: 'budget', label: 'Budget', color: RESOURCE_COLORS.limit, dash: LIMIT_DASH, rows: spent.map(r => ({ ...r, value: 100 })) },
    ],
    value: last ? spentText(last.value) : undefined,
  }
}

function Half({ objective, entry, judged, rules, alertsOn, win, syncId, onFocus, onOpenLink, onEdit }) {
  const { target, budget, state } = judged
  const words = WORDS[objective]
  const { budget: allowed, thresholdMs, counted } = target
  // Keyed on the target's own figures: a save elsewhere hands over new objects
  // with the same ones in them, and must not redraw the chart.
  const forWindow = useCallback(
    w => cardOf(entry, objective, { budget: allowed, thresholdMs, counted }, w),
    [entry, objective, allowed, thresholdMs, counted],
  )
  const card = useMemo(() => (counted ? forWindow(win) : null), [counted, forWindow, win])
  const runsOut = runsOutSentence(judged.burning)
  return (
    <section className="slo-half" aria-label={`${words.name} objective`}>
      <div className="slo-half-head">
        <SloStateChip state={state} />
        <h3 className="slo-half-name">{words.name}</h3>
        {counted && (
          <span className="slo-half-left">
            {leftText(budget.left)}{budget.left > 0 ? ' left' : ''}
            {budget.left <= 0 && <span className="slo-note"> {spentText(budget.spent)} spent</span>}
          </span>
        )}
      </div>
      {counted ? (
        <>
          <p className="slo-half-line">{targetSentence(target, objective)} {TARGET_FROM[target.from]}.</p>
          {state.note && <p className="slo-half-line slo-half-burn">{state.note}.{runsOut && runsOut !== 'Nothing left' ? ` ${runsOut}.` : ''}</p>}
          <p className="slo-half-line slo-half-rules">
            {alertsOn && rules.length ? rules.map(r => (
              <a key={r.id} className="slo-rule" href={alertRuleUrl(r.id)} title={`Open ${r.name}`} onClick={openInPlace(() => onOpenLink({ view: 'alertRule', ruleId: r.id }))}>
                <span>{SPEEDS.find(s => s.speed === r.managedBy.speed).label}</span>
                <AlertStateChip state={r.state} severity={r.severity} />
              </a>
            )) : 'No burn-rate alerts.'}
          </p>
          <CardChart
            title={words.chart}
            value={card.value}
            info={<InfoTip label={`About ${words.chart}`}>{words.info}</InfoTip>}
            series={card.series}
            fmt={axisPct}
            tipFmt={fmtPct1}
            syncId={syncId}
            win={win}
            onFocus={onFocus}
            forWindow={forWindow}
          />
        </>
      ) : (
        <div className="slo-skipped">
          <EmptyState
            icon={Target}
            title={words.skipped.title}
            description={words.skipped.text}
            action={<button type="button" className="hbtn" onClick={onEdit}>Edit SLO</button>}
          />
        </div>
      )}
    </section>
  )
}

/**
 * The service page's Detail tab: "Service level objectives", one endpoint's two
 * budgets, what is left of each and how fast it is going (docs/slo/DESIGN.md
 * 3.6). Between Requests with Errors and Infrastructure Correlation.
 *
 * What is left is as of now, whatever the page's range; the two charts follow
 * the range, its crosshair and its drag to zoom, and end on the same figure
 * when the range ends now.
 *
 * Props:
 *   serviceId, endpoint
 *               the endpoint the tab is about, always one of endpointsOf's
 *   win         the page's window
 *   syncId, onFocus
 *               the page's crosshair and drag to zoom, for the two charts
 *   onOpenLink  App's openLink: every way out goes through it, as an <a href>
 *               that a plain click hands over
 *   setToast    App's toast, for a save and its Undo
 * No router hooks: the page's tests render it without a Router.
 */
export default function SloSection({ serviceId, endpoint, win, syncId, onFocus, onOpenLink, setToast }) {
  const alerts = useAlerts()
  const { slos, sloTargets } = alerts
  // Null, or where in its drawer the SLO is being edited: 'targets', 'alerts'.
  const [editing, setEditing] = useState(null)
  const menu = useMemo(() => budgetMenu(() => setEditing('alerts')), [])
  const entry = useMemo(() => findEndpoint(serviceId, endpoint), [serviceId, endpoint])
  const judged = useMemo(() => endpointBudgets(serviceId, endpoint, { slos, sloTargets }), [serviceId, endpoint, slos, sloTargets])
  if (!entry || !judged) return null

  const slo = judged.error.slo
  const rulesOf = objective => alerts.rules
    .filter(r => r.managedBy?.kind === 'slo' && r.managedBy.sloId === slo?.id && r.managedBy.objective === objective)
    .sort((a, b) => a.id - b.id)
  const edit = () => setEditing('targets')
  const go = link => openInPlace(() => onOpenLink(link))
  // The table with something to say about this endpoint: the worse of the two,
  // and errors when they are level.
  const tab = judged.latency.state.rank < judged.error.state.rank ? 'latency' : 'error'
  const half = { entry, alertsOn: !!slo?.alertsEnabled, win, syncId, onFocus, onOpenLink, onEdit: edit }

  return (
    <div className="panel slo-section">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          <span>Service level objectives</span>
          <span className="hint">last {BUDGET_DAYS} days</span>
        </div>
        <div className="panel-head-right">
          <button type="button" className="hbtn slo-edit" onClick={edit}><Pencil aria-hidden="true" />Edit SLO</button>
        </div>
      </div>
      <ChartMenuContext.Provider value={menu}>
        <div className="slo-halves">
          <Half objective="error" judged={judged.error} rules={rulesOf('error')} {...half} />
          <Half objective="latency" judged={judged.latency} rules={rulesOf('latency')} {...half} />
        </div>
      </ChartMenuContext.Provider>
      <div className="slo-links">
        <a className="alr-link" href={sloUrl({ tab, service: serviceId })} onClick={go({ view: 'slo', tab, service: serviceId })}>View day by day in SLO<ArrowRight aria-hidden="true" /></a>
        <a
          className="alr-link"
          href={`${routeUrl({ view: 'errors' })}${errorsSearch({ facets: { service: [serviceId], endpoint: [endpoint] } })}`}
          onClick={go({ view: 'errors', service: serviceId, endpoint })}
        >
          View this endpoint&apos;s exceptions in Errors<ArrowRight aria-hidden="true" />
        </a>
      </div>
      {editing && (
        <Suspense fallback={null}>
          <SloDrawer
            service={serviceId}
            endpoint={endpoint}
            alerts={alerts}
            at={editing}
            onClose={() => setEditing(null)}
            onSaved={(text, undo) => setToast(<UndoMessage text={text} onUndo={() => setToast(undoNote(undo()))} />)}
          />
        </Suspense>
      )}
    </div>
  )
}
