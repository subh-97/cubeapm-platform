import { useCallback, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { scriptRunAt, scriptRuns } from '@/data/monitors'
import { monitorSearch, parseMonitorSearch } from '@/utils/monitorsUrl'
import { monitorUrl } from '@/utils/route'
import ScriptRun from './ScriptRun'
import ScriptRuns from './ScriptRuns'

/**
 * What only a scripted monitor's page has: one run in full, the latest unless
 * the address names another, and under it every run of the range. Both read the
 * address, so a run is one link away and Back leaves the page, not the run. The
 * page takes a run that is not kept out of the address; what it was asked for is
 * said here until another is picked.
 */
export default function ScriptPanels({ row, timeRange }) {
  const { monitor, span, run: latest } = row
  const { search, state } = useLocation()
  const navigate = useNavigate()
  const asked = useMemo(() => parseMonitorSearch(search), [search])
  const runs = useMemo(() => scriptRuns(monitor, span), [monitor, span])
  const named = useMemo(() => (asked.run ? scriptRunAt(monitor, Number(asked.run)) : null), [monitor, asked.run])
  const run = named ?? latest
  const missing = asked.run !== '' && !named
  const step = run && !missing && asked.step <= run.steps.length ? asked.step : null
  const [lost, setLost] = useState(missing)
  if (missing && !lost) setLost(true)

  const panel = useRef(null)
  const go = useCallback((next) => {
    setLost(false)
    navigate({ search: monitorSearch(next) }, { replace: true, state })
  }, [navigate, state])
  const searchOf = useCallback(r => ({ run: r && r.id !== latest?.id ? r.id : '' }), [latest])
  const pick = useCallback(r => go(searchOf(r)), [go, searchOf])
  // The first and the last run have nothing further that way, so the button that
  // led there goes dead under the focus it had; the panel takes it instead.
  const turn = useCallback((r) => {
    if (!r || r === runs[0] || r === runs.at(-1)) panel.current?.focus({ preventScroll: true })
    pick(r)
  }, [runs, pick])
  // From the table the run opens above it, out of sight, so the page goes there.
  // By hand rather than scrollIntoView, which also moves the page's frame.
  const open = useCallback((r) => {
    pick(r)
    const box = panel.current?.closest('.svc-main')
    if (!box) return
    box.scrollTop += panel.current.getBoundingClientRect().top - box.getBoundingClientRect().top - 12
    panel.current.focus({ preventScroll: true })
  }, [pick])

  if (!run) return null
  return (
    <>
      <ScriptRun
        ref={panel}
        run={run}
        latest={run.id === latest?.id}
        lost={lost}
        step={step}
        onStep={n => go({ ...searchOf(run), step: n })}
        older={runs.find(r => r.atSec < run.atSec) ?? null}
        newer={runs.findLast(r => r.atSec > run.atSec) ?? null}
        onRun={turn}
      />
      <ScriptRuns runs={runs} timeRange={timeRange} selected={run.id} hrefOf={r => monitorUrl(monitor.id) + monitorSearch(searchOf(r))} onOpen={open} />
    </>
  )
}
