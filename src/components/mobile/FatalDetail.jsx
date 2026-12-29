import { useMemo, useRef } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy, SearchX } from 'lucide-react'
import { MOBILE_BACKENDS, mobileExternalForWindow, mobileFatalForWindow } from '@/data/mobile'
import { mobileFatalSample } from '@/data/mobileSamples'
import { MOBILE_BREAKDOWNS } from '@/utils/mobileUrl'
import { traceUrl } from '@/utils/route'
import { formatLocal } from '@/utils/timeRange'
import { browserColor } from '@/utils/chartPalette'
import { fmtPct2 } from '@/components/charts/chartDefaults'
import LegendLineChart from '@/components/charts/LegendLineChart'
import StackTraceView from '@/components/errors/StackTraceView'
import EmptyState from '@/components/shared/EmptyState'
import InfoTip from '@/components/shared/InfoTip'
import TabBar from '@/components/shared/TabBar'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import BackendLink from './BackendLink'
import Count from './Count'
import EventTrail from './EventTrail'
import MobLink from './MobLink'
import ThreadDumpView from './ThreadDumpView'
import { fmtWhole } from './figures'
import {
  backendSentence, countryWord, crashStackText, failedRequestText, fmtGap, isMobileAppFrame, phonePatch, shortId, tracesFilters,
} from './mobileLabels'

const KINDS = {
  crash: {
    tab: 'crashes', param: 'crash_location', one: 'crash', many: 'crashes', all: 'All crashes', here: 'This location',
    chart: 'Crashes at this location', rate: 'Crash rate',
    rateInfo: 'Crashes at this location out of all the sessions of that device, OS or release in the range.',
    unknown: 'No such crash location',
    filtered: 'No crash at this location matches the filters', none: 'No crash at this location in this time range',
  },
  anr: {
    tab: 'anr', param: 'anr_description', one: 'ANR', many: 'ANRs', all: 'All ANRs', here: 'This ANR',
    chart: 'ANRs with this description', rate: 'ANR rate',
    rateInfo: 'ANRs with this description out of all the sessions of that device, OS or release in the range.',
    unknown: 'No such ANR',
    filtered: 'No ANR with this description matches the filters', none: 'No ANR with this description in this time range',
  },
}
const BY_LABELS = { device: 'Device', os: 'OS', release: 'Release' }
const BY_TABS = MOBILE_BREAKDOWNS.map(id => ({ id, label: BY_LABELS[id] }))
const TRAIL_TABS = [{ id: 'newest', label: 'Newest first' }, { id: 'oldest', label: 'Oldest first' }]

const rowKey = r => r.value
const capital = s => s.charAt(0).toUpperCase() + s.slice(1)
/** What a record knows of a list of things, the ones it does not left out. */
const known = (...values) => values.filter(v => v && v !== 'UNSET').join(' · ') || '—'

/* ---- who it hits ---- */

function WhoItHits({ kind, fatal, page }) {
  const { by } = page.state
  const words = KINDS[kind]
  const columns = [
    {
      key: 'value', label: BY_LABELS[by], align: 'left',
      render: r => (
        <button type="button" className="mob-name is-text" title={`Show only ${r.value}`} onClick={() => page.refine({ ...phonePatch(by, r.phone, page.state), sample: '' })}>
          {r.value}
        </button>
      ),
    },
    { key: 'count', label: capital(words.many), render: r => fmtWhole(r.count) },
    { key: 'share', label: 'Share', render: r => <CellBar fill={r.share}>{`${Math.round(r.share)}%`}</CellBar> },
    { key: 'rate', label: words.rate, render: r => fmtPct2(r.rate) || '—', info: <InfoTip label={`About ${words.rate}`}>{words.rateInfo}</InfoTip> },
  ]
  return (
    <section className="panel mob-who" aria-label="Who it hits">
      <div className="panel-head is-divided">
        <div className="panel-head-left">Who it hits</div>
        <div className="panel-head-right">
          <TabBar tabs={BY_TABS} active={by} onChange={next => page.refine({ by: next })} ariaLabel="Who it hits, by" idPrefix="mob-by" />
        </div>
      </div>
      <div id={`mob-by-panel-${by}`} role="tabpanel" aria-labelledby={`mob-by-tab-${by}`}>
        <SortableTable key={by} className="mob-table brw-static" columns={columns} rows={fatal.breakdown[by]} rowKey={rowKey} defaultSort="count" />
      </div>
    </section>
  )
}

/* ---- one occurrence ---- */

// The last request that failed before the end, which is where to look first.
const lastFailed = trail => trail.slice(0, -1).reverse().find(({ ev }) => ev.kind === 'request' && ev.failed) ?? null

function Before({ sample, page, openTrace }) {
  const hit = lastFailed(sample.trail)
  if (!hit) return null
  const { ev, row } = hit
  const crash = sample.trail[sample.trail.length - 1].ev
  const backend = MOBILE_BACKENDS.get(`${ev.target.method} ${ev.target.path}`)
  const path = backend && mobileExternalForWindow(page.win, page.scope).rows.flatMap(r => r.paths)
    .find(p => p.path === ev.target.path && p.endpoint === `${ev.target.method} ${ev.target.domain}`)
  return (
    <section className="mob-block">
      <h3 className="mob-block-head">What came before it</h3>
      <p className="mob-lead">
        {/* The record is written when the request ends, so the gap is from its end. */}
        {`${failedRequestText(ev)}, ${fmtGap(crash.at - ev.at)} before the crash.`}
      </p>
      {path?.backend && <p className="mob-lead-sub">{backendSentence(path.backend, path.errPct)}</p>}
      <p className="mob-ways">
        <MobLink href={traceUrl(row.traceId, 'mobile')} onOpen={() => openTrace(row.traceId)}>Open trace<ArrowRight aria-hidden="true" /></MobLink>
        {path?.backend && <BackendLink backend={path.backend} errPct={path.errPct} page={page}>{`Open ${path.backend.service}`}<ArrowRight aria-hidden="true" /></BackendLink>}
      </p>
    </section>
  )
}

function CopyButton({ text, done, page }) {
  return (
    <button type="button" className="errd-copy" onClick={() => page.copy(text, done)}>
      <Copy aria-hidden="true" />Copy
    </button>
  )
}

function Stepper({ index, count, onStep }) {
  const newer = useRef(null)
  const older = useRef(null)
  const step = (to) => {
    // A button about to be disabled would drop the focus it holds.
    if (to === 0) older.current?.focus()
    if (to === count - 1) newer.current?.focus()
    onStep(to)
  }
  return (
    <nav className="log-detail-nav errd-nav" aria-label="Samples">
      <button ref={newer} type="button" disabled={index === 0} onClick={() => step(index - 1)} title="Newer sample">
        <ChevronLeft aria-hidden="true" />Newer
      </button>
      <span className="errd-pos" aria-live="polite">{`${(index + 1).toLocaleString()} of ${count.toLocaleString()}`}</span>
      <button ref={older} type="button" disabled={index === count - 1} onClick={() => step(index + 1)} title="Older sample">
        Older<ChevronRight aria-hidden="true" />
      </button>
    </nav>
  )
}

function Sample({ kind, events, page }) {
  const { state } = page
  const index = Math.max(0, events.findIndex(e => e.id === state.sample))
  const { id } = events[index]
  const sample = useMemo(() => mobileFatalSample(id), [id])
  if (!sample) return null
  const { tags } = sample.row
  const session = tags.session_id
  const stack = kind === 'crash' ? crashStackText(tags) : ''
  // The address names the sample before it is left, so coming back finds it.
  const openTrace = traceId => page.openTrace(traceId, { sample: id })
  const facts = [
    ['Device', known(`${sample.phone.maker} ${sample.phone.device_model}`, `${tags.os_name} ${tags.os_version}`, tags.device_architecture)],
    ['App', known(tags['service.version'], tags.app_bundle_id)],
    ['Connection', known(tags.connectionType, countryWord(tags.countryCode))],
    kind === 'crash'
      ? ['Memory', known(tags.device_memory_usage && `${tags.device_memory_usage} MB`, tags.device_orientation)]
      : ['Process', known(tags.process_name, tags.app_state)],
  ]
  return (
    <section className="panel mob-sample" aria-label="Sample">
      <div className="panel-head is-divided mob-sample-head">
        <div className="panel-head-left mob-sample-title">
          Sample
          <span className="mob-sample-when" title={formatLocal(sample.tMs, 'MMM DD, YYYY, HH:mm:ss')}>{formatLocal(sample.tMs, 'MMM DD, HH:mm:ss')}</span>
          <span className="mob-sample-session">
            session <span className="mono" title={session}>{shortId(session)}</span>
            <button type="button" className="mob-icon" title="Copy session ID" aria-label="Copy session ID" onClick={() => page.copy(session, 'Session ID copied')}>
              <Copy aria-hidden="true" />
            </button>
          </span>
          <MobLink onOpen={() => page.openTraces([{ field: 'session_id', op: 'eq', value: session }])}>View this session in Mobile Traces</MobLink>
        </div>
        <div className="panel-head-right">
          <Stepper index={index} count={events.length} onStep={to => page.refine({ sample: to === 0 ? '' : events[to].id })} />
        </div>
      </div>
      <dl className="mob-facts">
        {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {kind === 'crash' ? (
        <>
          <Before sample={sample} page={page} openTrace={openTrace} />
          <section className="mob-block">
            <h3 className="mob-block-head">Stack trace{stack && <CopyButton text={stack} done="Stack trace copied" page={page} />}</h3>
            <StackTraceView text={stack} isApp={isMobileAppFrame} emptyText="No stack trace was recorded for this crash." />
          </section>
          <section className="mob-block">
            <h3 className="mob-block-head">
              Event trail
              <TabBar className="mob-trail-order" tabs={TRAIL_TABS} active={state.trail} onChange={trail => page.refine({ trail })} ariaLabel="Order of the event trail" idPrefix="mob-trail" />
            </h3>
            <div id={`mob-trail-panel-${state.trail}`} role="tabpanel" aria-labelledby={`mob-trail-tab-${state.trail}`}>
              <EventTrail key={id} trail={sample.trail} newestFirst={state.trail === 'newest'} onOpenTrace={openTrace} />
            </div>
          </section>
        </>
      ) : (
        <section className="mob-block">
          <h3 className="mob-block-head">Thread dump{tags.thread_dump && <CopyButton text={tags.thread_dump} done="Thread dump copied" page={page} />}</h3>
          <ThreadDumpView key={id} text={tags.thread_dump} />
        </section>
      )}
    </section>
  )
}

/* ---- the page ---- */

function NoSample({ words, fatal, id, page }) {
  const all = page.onTab(words.tab)
  const allButton = <button type="button" className="hbtn" onClick={() => page.go(all)}>{words.all}</button>
  if (!fatal.known) return <EmptyState icon={SearchX} title={words.unknown} description={<span className="mob-asked mono">{id}</span>} action={allButton} />
  if (fatal.inRange > 0) {
    return <EmptyState icon={SearchX} title={words.filtered} action={<button type="button" className="hbtn" onClick={page.clearFilters}>Clear filters</button>} />
  }
  return <EmptyState icon={SearchX} title={words.none} description="Try a longer range." action={allButton} />
}

/**
 * One crash location or one ANR: how much of it there is, whom it hits, and
 * its occurrences one at a time with the stack on the page. A crash also has
 * the events of its session before it; an ANR has its threads instead, because
 * the agent sends no events with one.
 */
export default function FatalDetail({ kind, id, page }) {
  const words = KINDS[kind]
  const { win, scope, prevText } = page
  const fatal = useMemo(() => mobileFatalForWindow(win, scope, kind, id), [win, scope, kind, id])
  const list = page.onTab(words.tab)
  // This one last, so its line is drawn over all of them where the two meet.
  const lines = f => ({
    eps: [{ endpoint: words.all, count: f.total }, { endpoint: words.here, count: f.count }],
    epSeries: [{ series: f.series?.all ?? [] }, { series: f.series?.here ?? [] }],
  })

  return (
    <div className="mob-fatal">
      <div className="mob-fatal-top">
        <MobLink className="mob-back" href={page.hrefOf(list)} onOpen={() => page.go(list)}><ArrowLeft aria-hidden="true" />{words.all}</MobLink>
      </div>
      {fatal.known && (
        <header className="mob-fatal-head">
          <div className="mob-fatal-name">
            <h2 className={kind === 'crash' ? 'mono' : undefined}>{id}</h2>
            {fatal.exception && <p className="mob-fatal-why">{`${fatal.exception}: ${fatal.cause}`}</p>}
            {fatal.count > 0 && (
              <ul className="mob-line">
                <li><Count value={fatal.count} prev={fatal.prevCount} prevText={prevText} noun={fatal.count === 1 ? words.one : words.many} /></li>
                <li>{`${Math.round(fatal.share)}% of ${scope.any ? `${words.many} on these phones` : `all ${words.many}`}`}</li>
                <li>{`${fatal.devices.toLocaleString()} ${fatal.devices === 1 ? 'device' : 'devices'}`}</li>
                <li title={fatal.releases.join(', ')}>{fatal.releases.length === 1 ? `only ${fatal.releases[0]}` : `${fatal.releases.length} releases`}</li>
                {fatal.firstSeen != null && (
                  <li title={formatLocal(fatal.firstSeen, 'MMM DD, YYYY, HH:mm:ss')}>{`first seen ${formatLocal(fatal.firstSeen, 'MMM DD')} in ${fatal.firstSeenIn}`}</li>
                )}
              </ul>
            )}
          </div>
          {fatal.count > 0 && (
            <button
              type="button" className="hbtn"
              onClick={() => page.openTraces(tracesFilters([{ field: kind === 'crash' ? 'crash_location' : 'description', op: 'eq', value: id }], page.state))}
            >
              View in Mobile Traces
            </button>
          )}
        </header>
      )}
      {fatal.count > 0 ? (
        <>
          <div className="mob-pair">
            <div className="panel mob-over-time">
              <LegendLineChart
                title={words.chart} {...lines(fatal)} dataKey="count"
                fmtFn={fmtWhole} yTop={0} colorFor={i => browserColor(1 - i)} legendSearch={false}
                syncId={page.syncId} win={win} onFocus={page.onFocus}
                forWindow={w => lines(mobileFatalForWindow(w, scope, kind, id))}
              />
            </div>
            <WhoItHits kind={kind} fatal={fatal} page={page} />
          </div>
          <Sample kind={kind} events={fatal.events} page={page} />
        </>
      ) : <NoSample words={words} fatal={fatal} id={id} page={page} />}
    </div>
  )
}
