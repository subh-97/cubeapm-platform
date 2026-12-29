import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Filter, SlidersHorizontal } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import EmptyState from '@/components/shared/EmptyState'
import FilterSelect from '@/components/shared/FilterSelect'
import KpiCardRow from '@/components/shared/KpiCardRow'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import { undoNote } from '@/components/alerts/shared/undoNote'
import DecisionsPanel from '@/components/sampling/DecisionsPanel'
import EndpointsPanel from '@/components/sampling/EndpointsPanel'
import KeptPanel from '@/components/sampling/KeptPanel'
import SamplingDrawer from '@/components/sampling/SamplingDrawer'
import { useSamplingSettings } from '@/components/sampling/samplingSettings'
import { samplingCards } from '@/components/sampling/samplingText'
import { parseSamplingSearch, samplingSearch, samplingUrl } from '@/components/sampling/samplingUrl'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import { BASELINE_ONE_IN, decisionsForWindow, latestDecisions, samplingBefore, samplingForWindow } from '@/data/sampling'
import { services } from '@/data/services'
import { resolveWindow } from '@/data/timeWindow'
import { previousPeriodText } from '@/utils/errorsPage'
import { openInPlace } from '@/utils/plainClick'
import { routeUrl, SAMPLING_URL } from '@/utils/route'
import { sameSearch } from '@/utils/searchParams'
import { rangeLabel } from '@/utils/timeRange'
import '@/components/sampling/sampling.css'

// How long a refresh dims the page, as Mobile's does: the figures are read at
// once, so without it the button would do nothing that can be seen.
const REFRESH_MS = 280

/**
 * Smart sampling (docs/decisions/smart-sampling.md): which traces were kept
 * over the range, what for, and the settings that decide it. A page of ours;
 * production has the behaviour and no screen for it.
 *
 *   goHome, timeRange, setTimeRange, setToast   as every page
 *   onOpenLink({ view, … })                     the Traces page, an endpoint's
 *                                               Detail tab
 *   onOpenTrace(traceId, { view, label, url })  a trace whose trail leads back
 *                                               here
 *
 * The address is /traces/sampling, and everything on screen but the range is in
 * its query string (samplingUrl.js): narrowing to a service pushes, the drawer
 * replaces.
 */
export default function SamplingView({ goHome, timeRange, setTimeRange, setToast, onOpenLink, onOpenTrace }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { settings, saveSettings } = useSamplingSettings()

  const state = useMemo(() => parseSamplingSearch(location.search), [location.search])
  const { service, drawer } = state
  // The defaults kept what was kept. Any others are worked out over a past they
  // did not decide, which the page then says.
  const changed = settings.disabled || settings.errorCount > 0
  const unknown = !!service && !services.some(s => s.id === service)

  // A service's name in the table and Show all services go with what they were
  // in; the picker says where they led.
  useKeepFocus(() => document.querySelector('.smp-intro .filter-select'))

  // The address is corrected to its one spelling, and only while it is ours.
  const canonical = samplingSearch(state)
  useEffect(() => {
    if (location.pathname !== SAMPLING_URL || sameSearch(canonical, location.search)) return
    navigate(SAMPLING_URL + canonical, { replace: true })
  }, [canonical, location.pathname, location.search, navigate])

  const update = useCallback((patch, { replace = true } = {}) => {
    const next = samplingSearch({ ...state, ...patch })
    if (!sameSearch(next, location.search)) navigate(SAMPLING_URL + next, { replace })
  }, [state, location.search, navigate])
  const toService = useCallback(id => update({ service: id }, { replace: false }), [update])
  const serviceHref = useCallback(id => samplingUrl({ service: id }), [])

  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const options = useMemo(() => ({ service: unknown ? null : service || null, settings }), [service, unknown, settings])
  const result = samplingForWindow(win, options)
  const cards = samplingCards(result, samplingBefore(win, options), previousPeriodText(timeRange))
  const decisions = latestDecisions(decisionsForWindow(win, options))
  // Worst first, as every list of services: by what went wrong in the range.
  const pick = useMemo(() => [...new Set(samplingForWindow(win, { settings }).endpoints.map(r => r.service))], [win, settings])

  const [refreshing, setRefreshing] = useState(false)
  const refreshTimer = useRef(null)
  const refresh = useCallback(() => {
    clearTimeout(refreshTimer.current)
    setRefreshing(true)
    refreshTimer.current = setTimeout(() => setRefreshing(false), REFRESH_MS)
  }, [])
  useEffect(() => () => clearTimeout(refreshTimer.current), [])

  const openEndpoint = useCallback(r => onOpenLink({ view: 'service', serviceId: r.service, subTab: 'detail', endpoint: r.endpoint }), [onOpenLink])
  const openTrace = id => onOpenTrace(id, { view: 'sampling', label: 'Smart sampling', url: samplingUrl({ service }) })
  const undoable = (text, undo) => setToast(<UndoMessage text={text} onUndo={() => setToast(undoNote(undo()))} />)

  return (
    <>
      <PageBar
        timeRange={timeRange}
        setTimeRange={setTimeRange}
        onRefresh={refresh}
        refreshing={refreshing}
        actions={(
          <button type="button" className="hbtn" aria-haspopup="dialog" onClick={() => update({ drawer: 'settings' })}>
            <SlidersHorizontal aria-hidden="true" />Sampling settings
          </button>
        )}
      >
        <a href="/" onClick={openInPlace(goHome)}>CubeAPM</a>
        <span className="sep">/</span>
        <a href={routeUrl({ view: 'traces' })} onClick={openInPlace(() => onOpenLink({ view: 'traces' }))}>Traces</a>
        <span className="sep">/</span>
        <span className="current">Smart sampling</span>
      </PageBar>
      <div className={`svc-main smp-page${refreshing ? ' is-stale' : ''}`} aria-busy={refreshing || undefined}>
        {unknown ? (
          <EmptyState
            icon={Filter}
            title={<>No service called <code>{service}</code></>}
            description="It may have been renamed, or it has never reported."
            action={<button type="button" className="hbtn" onClick={() => toService('')}>Show all services</button>}
          />
        ) : (
          <>
            <div className="smp-intro">
              <p>
                {settings.disabled
                  ? 'Smart sampling is off, so every trace is saved. '
                  : `Smart sampling looks at a trace when it ends and keeps it when it is worth reading: it failed, it was slow for its endpoint, or its endpoint is a quiet one. It keeps 1 in ${BASELINE_ONE_IN} of the rest. `}
                Rates, errors and latency are counted before sampling and do not depend on it.
                {changed && ' The range is shown as these settings would have kept it.'}
              </p>
              <FilterSelect label="Service" value={service} options={pick} onSelect={toService} placeholder="All services" clearLabel="All services" />
            </div>
            <KpiCardRow cards={cards} />
            <div className="smp-pair">
              <KeptPanel result={result} win={win} onFocus={setTimeRange} />
              <DecisionsPanel decisions={decisions} sampled={!settings.disabled} trailing={win.trailing} onOpenTrace={openTrace} />
            </div>
            <EndpointsPanel key={service} rows={result.endpoints} scoped={!!service} settings={settings} serviceHref={serviceHref} onService={toService} onEndpoint={openEndpoint} />
          </>
        )}
      </div>
      {drawer && (
        <SamplingDrawer
          settings={settings}
          win={win}
          rangeText={rangeLabel(timeRange)}
          onSave={saveSettings}
          onSaved={undoable}
          onClose={() => update({ drawer: '' })}
        />
      )}
    </>
  )
}
