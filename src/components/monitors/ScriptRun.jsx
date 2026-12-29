import { forwardRef, useId } from 'react'
import { Check, ChevronLeft, ChevronRight, Minus, X } from 'lucide-react'
import { fmtLoadTime } from '@/components/charts/chartDefaults'
import { BrowserFrame, ScaledStage, ShopScreen } from '@/components/shared/shop'
import { stampText, whenText } from '@/utils/monitors/model'
import { failureText, pageAt, runPlace, stepText } from '@/utils/monitors/script'
import { statusColor, statusForMonitor } from '@/utils/status'

const MARKS = { passed: Check, failed: X, skipped: Minus }
const STATUS_WORDS = { passed: 'passed', failed: 'failed', skipped: 'not reached' }

// Where each step begins on the run's own axis, and how long it is, in percent.
function lanesOf(run) {
  let at = 0
  return run.steps.map(({ ms }) => {
    const lane = { left: (at / run.durationMs) * 100, width: ((ms ?? 0) / run.durationMs) * 100 }
    at += ms ?? 0
    return lane
  })
}

/**
 * One run of a script: its steps on the run's own time axis, the one that
 * failed opened, and beside them the page the browser had in front of it at the
 * step chosen. Ours, not the product's (docs/decisions/monitors-page.md).
 *
 * The run and the step are the page's, in the address, so a link opens the same
 * ones. `lost` when it named a run there is none of and this is the latest in
 * its place. `older` and `newer` are the runs on either side, null at an end.
 */
export default forwardRef(function ScriptRun({ run, latest, lost, step, onStep, older, newer, onRun }, ref) {
  const titleId = useId()
  const lanes = lanesOf(run)
  const n = step ?? run.failedStep ?? run.steps.length
  const page = pageAt(run, n)
  const why = failureText(run)
  const hue = statusColor(statusForMonitor(run.state))
  return (
    <section className="panel mon-run" ref={ref} tabIndex={-1} aria-labelledby={titleId}>
      <div className="panel-head">
        <div className="mon-head-words">
          <span id={titleId}>{latest ? 'Latest run' : `Run at ${whenText(run.atSec)}`}</span>
          <span className="hint" title={stampText(run.atSec)}>
            {latest && `${whenText(run.atSec)}, `}from {runPlace(run)}, {fmtLoadTime(run.durationMs)}{run.ok ? ', every step passed' : `, stopped at step ${run.failedStep} of ${run.steps.length}`}
          </span>
        </div>
        <div className="panel-head-right">
          {!latest && <button type="button" className="hbtn small" onClick={() => onRun(null)}>Latest run</button>}
          <button type="button" className="hbtn small" disabled={!older} title={older ? `The run at ${whenText(older.atSec)}` : 'No earlier run in this range'} onClick={() => onRun(older)}>
            <ChevronLeft aria-hidden="true" />Older
          </button>
          <button type="button" className="hbtn small" disabled={!newer} title={newer ? `The run at ${whenText(newer.atSec)}` : 'No later run in this range'} onClick={() => onRun(newer)}>
            Newer<ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      {lost && <p className="mon-note" role="status">The run this link names is not kept. This is the latest one.</p>}
      <div className="mon-run-body">
        <div className="mon-steps-side">
          <div className="mon-steps-axis" aria-hidden="true"><span>Steps</span><span>0 s</span><span>{fmtLoadTime(run.durationMs)}</span></div>
          <ol className="mon-steps">
            {run.steps.map((s, i) => {
              const Mark = MARKS[s.status]
              const failed = s.status === 'failed'
              return (
                <li key={s.id} className={`mon-step is-${s.status}${n === i + 1 ? ' is-on' : ''}`}>
                  <button type="button" className="mon-step-row" aria-pressed={n === i + 1} title={`Show the page at step ${i + 1}`} onClick={() => onStep(i + 1)}>
                    <Mark className="mon-step-mark" style={failed ? { color: hue } : s.status === 'passed' ? { color: statusColor(statusForMonitor('up')) } : undefined} aria-hidden="true" />
                    <span className="mon-step-n">{i + 1}</span>
                    <span className="mon-step-name" title={stepText(s)}>{stepText(s)}<span className="sr-only">, {STATUS_WORDS[s.status]}</span></span>
                    <span className="mon-step-lane" aria-hidden="true">
                      {s.ms != null && <span style={{ left: `${lanes[i].left}%`, width: `${lanes[i].width}%`, background: failed ? hue : undefined }} />}
                    </span>
                    <span className="mon-step-ms">{s.ms == null ? 'Not reached' : fmtLoadTime(s.ms)}</span>
                  </button>
                  {failed && (
                    <dl className="mon-step-why" style={{ borderColor: hue }}>
                      <dt>Expected</dt><dd>{why.expected}</dd>
                      <dt>Seen</dt><dd>{why.seen}</dd>
                    </dl>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
        <figure className="mon-shot">
          <BrowserFrame url={page.url}>
            {page.kind === 'shop'
              ? <ScaledStage><ShopScreen screen={page.screen} state={page.state} /></ScaledStage>
              : <div className="mon-shot-none">{page.note}</div>}
          </BrowserFrame>
          <figcaption>
            {page.reached ? `What the browser showed at step ${page.n}` : `Step ${n} was not reached. What the browser showed when it stopped at step ${page.n}`}
          </figcaption>
        </figure>
      </div>
    </section>
  )
})
