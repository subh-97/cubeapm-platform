import { useCallback, useMemo } from 'react'
import { Route, TriangleAlert } from 'lucide-react'
import { clsx } from 'clsx'
import EmptyState from '@/components/shared/EmptyState'
import InfoTip from '@/components/shared/InfoTip'
import Nudge from '@/components/shared/Nudge'
import { CellBar, SortableTable } from '@/components/shared/SortableTable'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import { fmtShare, journeyForWindow, storyOf, storyText } from '@/data/replayJourney'
import { browserColor } from '@/utils/chartPalette'
import { previousPeriodText } from '@/utils/errorsPage'
import { STATUS, statusForErrorRate } from '@/utils/status'
import ReplayViewToggle from './ReplayViewToggle'
import SessionRows from './SessionRows'
import { sessionsText } from './replayText'
import './journey.css'

const count = n => n.toLocaleString('en-US')

/**
 * The steps from a visit to a paid order, over the window's recorded sessions,
 * and where people left. It takes SessionReplay's props, all of them; the step
 * picked is `place.step`, '' for none, and changes through
 * onPlace({ step }, { replace: true }). A session opens with
 * onPlace({ session: id }), and Back returns to the step.
 *
 * With no step picked it opens on the one with something to say (storyOf): the
 * step that lost more people than it did a window earlier, or the one that
 * loses the most.
 */
export default function JourneyView({ appId, win, timeRange, place, onPlace, placeHref, watched }) {
  const journey = useMemo(() => journeyForWindow(win, appId), [win, appId])
  const story = useMemo(() => storyOf(journey), [journey])
  const period = previousPeriodText(timeRange)
  const toggle = <ReplayViewToggle view="journey" onPlace={onPlace} />

  if (!story) {
    return (
      <div className="panel">
        <div className="panel-head is-divided">
          <div className="panel-head-left">From visit to paid</div>
          <div className="panel-head-right">{toggle}</div>
        </div>
        <EmptyState icon={Route} title="No recorded sessions" description="The journey is counted from recorded sessions, and none started in this time range." />
      </div>
    )
  }

  const { steps, total } = journey
  const step = steps.find(s => s.id === place.step) ?? story.step
  const pick = id => onPlace({ step: id }, { replace: true })
  const { title, reason } = storyText(story, period)
  const worse = story.kind === 'worse' ? story.step : null
  // How bad a step's loss is, is not a figure the status scales know. What broke
  // it is: the share of sessions that met a failed payment, or an error.
  const status = worse && statusForErrorRate(worse.payFailedPct || (worse.withError / worse.reached) * 100)
  // The newest of the sessions the sentence is about.
  const example = worse?.rows.find(r => (worse.payFailed ? r.payFailures > 0 : r.errorAtLast)) ?? worse?.rows[0]

  return (
    <>
      {worse && (
        <Nudge
          status={status}
          icon={TriangleAlert}
          label="What changed on the journey"
          title={<strong>{title}</strong>}
          facts={reason ? [reason] : []}
          action={example && { label: 'Watch the latest session', href: placeHref({ session: example.id }), onClick: () => onPlace({ session: example.id }) }}
        />
      )}
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">
            From visit to paid
            <InfoTip label="How the journey is counted">
              Every recorded session that started in this time range, by the furthest step it reached. Sessions with an
              error are recorded more often than others, so errors weigh more here than they do among all visitors.
            </InfoTip>
            <span className="hint">{sessionsText(total)} recorded</span>
          </div>
          <div className="panel-head-right">
            <span className="jrn-key" aria-hidden="true">
              <span><i className="is-reached" />Reached</span>
              <span><i className="is-on" />Went on</span>
              <span><i className="is-left" />Left here</span>
            </span>
            {toggle}
          </div>
        </div>
        <Funnel steps={steps} selected={step.id} worse={worse} status={status} period={period} onPick={pick} />
        {!worse && <p className="jrn-note">{[title, reason].filter(Boolean).join(' ')}</p>}
      </div>
      <WhereTheyLeft steps={steps} selected={step.id} period={period} onPick={pick} />
      <SessionsAt step={step} place={place} onPlace={onPlace} placeHref={placeHref} watched={watched} />
    </>
  )
}

/** What a step's foot says: who left there, or for the last step how many came through. */
function footOf(s, period, isWorse) {
  const last = s.id === 'paid'
  const was = s.prev && (last ? s.prev.share : s.prev.leftPct)
  return {
    figure: `${fmtShare(last ? s.share : s.leftPct)} ${last ? 'paid' : 'left here'}`,
    was: was == null ? 'No earlier recordings to compare' : `${isWorse ? 'Up from ' : ''}${fmtShare(was)} in ${period}`,
  }
}

/**
 * The funnel: one column a step. The bar is who reached it, and beside it what
 * became of them: a band as tall as the next bar for those who went on, and on
 * top of it, hatched, those who left. The two make up the bar, so the band
 * narrows from step to step by exactly what is hatched.
 *
 * The columns are a radio group (one Tab stop, the arrows choose): the step
 * chosen is the one whose sessions are listed below.
 */
function Funnel({ steps, selected, worse, status, period, onPick }) {
  const high = n => `${(n / steps[0].reached) * 100}%`
  return (
    <div className="jrn-steps" style={{ '--jrn-color': browserColor(0) }} role="radiogroup" aria-label="Steps of the journey" onKeyDown={radioGroupKeyDown}>
      {steps.map((s, i) => {
        const on = s.id === selected
        const isWorse = s === worse
        const foot = footOf(s, period, isWorse)
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${s.label}: ${sessionsText(s.reached)}${i ? `, ${fmtShare(s.share)} of visits` : ''}. ${foot.figure}, ${foot.was}.`}
            tabIndex={on ? 0 : -1}
            className={clsx('jrn-step', on && 'is-on')}
            onClick={() => onPick(s.id)}
          >
            <span className="jrn-name">{s.label}</span>
            <span className="jrn-reached">
              <span className="jrn-count">{count(s.reached)}</span>
              <span className="jrn-share">{i ? <>{fmtShare(s.share)}<span className="jrn-of"> of visits</span></> : <span className="jrn-of">sessions</span>}</span>
            </span>
            <span className="jrn-plot">
              <span className="jrn-bar" style={{ height: high(s.reached) }} />
              {s.id !== 'paid' && (
                <span className="jrn-flow" style={{ height: high(s.reached) }} title={`${count(s.left)} of ${count(s.reached)} left here, ${count(s.went)} went on`}>
                  <span className="jrn-left" style={{ flexGrow: s.left }} />
                  <span className="jrn-on" style={{ flexGrow: s.went }} />
                </span>
              )}
            </span>
            <span className="jrn-foot">
              <span className="jrn-figure">
                {isWorse && status !== STATUS.healthy && <span className={`status-dot ${status}`} title="More than usual" />}
                {foot.figure}
              </span>
              <span className={clsx('jrn-was', isWorse && 'is-news')}>{foot.was}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

const LAST_EVENT_WIDTH = 370

const COLUMNS = [
  { key: 'label', label: 'Step', align: 'left', sortable: false },
  { key: 'left', label: 'Left here', render: s => count(s.left) },
  { key: 'leftPct', label: 'Share', render: s => <CellBar fill={s.leftPct}>{fmtShare(s.leftPct)}</CellBar> },
  { key: 'before', label: 'Previous period', render: s => (s.prev ? fmtShare(s.prev.leftPct) : '-') },
  {
    key: 'withError',
    label: 'With an error',
    render: s => (s.left ? `${count(s.withError)} of ${count(s.left)}` : '-'),
    info: <InfoTip label="About With an error">Of the sessions that left here, those that saw a script error or a failed call on this step&apos;s page.</InfoTip>,
  },
  {
    key: 'last',
    label: 'Most common last event',
    align: 'left',
    sortable: false,
    clip: LAST_EVENT_WIDTH,
    title: s => (s.last ? `${s.last.label}: ${s.last.title} (${count(s.last.count)} of ${count(s.left)})` : ''),
    render: s => (s.last
      ? <><span className="jrn-last-kind">{s.last.label}</span> {s.last.title}</>
      : '-'),
  },
]

/** The same steps in figures. The last step is left out: nobody leaves a journey by finishing it. */
function WhereTheyLeft({ steps, selected, period, onPick }) {
  const rows = steps.filter(s => s.id !== 'paid').map(s => ({ ...s, before: s.prev?.leftPct ?? -1 }))
  return (
    <div className="panel">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          Where they left
          <span className="hint">Share is of the sessions that reached the step.{steps[0].prev && ` Previous period is ${period}.`}</span>
        </div>
      </div>
      <SortableTable columns={COLUMNS} rows={rows} rowKey={s => s.id} selectedKey={selected} onRowClick={s => onPick(s.id)} />
    </div>
  )
}

/** The sessions behind the step picked, in the list's own rows. */
function SessionsAt({ step, place, onPlace, placeHref, watched }) {
  const hrefOf = useCallback(id => placeHref({ session: id }), [placeHref])
  const open = useCallback(id => onPlace({ session: id }), [onPlace])
  const paid = step.id === 'paid'
  return (
    <div className="panel">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          {paid ? 'Sessions that paid' : `Sessions that left at ${step.label}`}
          <span className="hint">{sessionsText(step.rows.length)}</span>
        </div>
      </div>
      <SessionRows
        key={step.id}
        rows={step.rows}
        hrefOf={hrefOf}
        onOpen={open}
        sort={place.sort}
        dir={place.dir}
        onSort={order => onPlace(order, { replace: true })}
        watched={watched}
        empty={paid ? 'Nobody paid in this time range' : 'Nobody left here in this time range'}
      />
    </div>
  )
}
