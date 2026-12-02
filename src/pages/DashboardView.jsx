import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Copy, LayoutGrid, Pencil, Trash2 } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import EmptyState from '@/components/shared/EmptyState'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import ConfirmDialog from '@/components/dashboards/ConfirmDialog'
import DashboardGrid from '@/components/dashboards/DashboardGrid'
import PanelCard from '@/components/dashboards/PanelCard'
import { VariableBar } from '@/components/dashboards/Variables'
import { usePanelHandoff } from '@/components/dashboards/usePanelHandoff'
import { useDashboards } from '@/hooks/useDashboards'
import { zoomRange } from '@/utils/timeRange'
import { dashboardEditUrl, DASHBOARD_NEW_URL, DASHBOARDS_URL } from '@/utils/route'
import { readVarValues, writeVarValues } from '@/utils/dashboards/url'
import '@/components/dashboards/dashboards.css'

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/**
 * A dashboard (study §18): its variables, then its panels on the grid as they
 * were saved, locked. Production's page, with named Edit, Clone and Delete
 * buttons (production's are bare glyphs, D10), the variables' selection in the
 * URL (`?var-service=…`) so a link opens on the same view, and a drag across
 * any time chart narrowing the whole dashboard's range.
 */
export default function DashboardView({ dashboardId, goHome, timeRange, setTimeRange, setToast, onOpenLink }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { byId, actions, dashboards } = useDashboards()
  const dash = byId(dashboardId)
  const [runId, setRunId] = useState(0)
  const [autoRefresh, setAutoRefresh] = useState(0)
  const [confirm, setConfirm] = useState(false)

  const variables = useMemo(() => dash?.variables ?? [], [dash])
  const varValues = useMemo(() => readVarValues(location.search, variables), [location.search, variables])
  const setVarValues = useCallback(next => {
    navigate({ search: writeVarValues(location.search, next) }, { replace: true })
  }, [navigate, location.search])

  const onZoom = useCallback((minMs, maxMs) => {
    const next = zoomRange(minMs, maxMs, { notAfterMs: Date.now() })
    if (next) setTimeRange(next)
  }, [setTimeRange])
  const handoff = usePanelHandoff({ variables, varValues, onOpenLink })

  const go = url => e => { if (!isPlain(e)) return; e.preventDefault(); navigate(url) }
  const goHomeLink = e => { if (!isPlain(e)) return; e.preventDefault(); goHome() }

  if (!dash) {
    return (
      <>
        <PageBar timeRange={timeRange} setTimeRange={setTimeRange} showTime={false}>
          <a href="/" onClick={goHomeLink}>CubeAPM</a>
          <span className="sep">/</span>
          <a href={DASHBOARDS_URL} onClick={go(DASHBOARDS_URL)}>Dashboards</a>
        </PageBar>
        <EmptyState
          icon={LayoutGrid}
          title="This dashboard isn't here"
          description={`There is no dashboard ${dashboardId}. It may have been deleted. ${dashboards.length} other dashboard${dashboards.length === 1 ? ' is' : 's are'} in the list.`}
          action={<a href={DASHBOARDS_URL} className="hbtn primary" onClick={go(DASHBOARDS_URL)}>All dashboards</a>}
        />
      </>
    )
  }

  const remove = () => {
    const undo = actions.remove(dash.id)
    setConfirm(false)
    navigate(DASHBOARDS_URL)
    if (undo) setToast?.(<UndoMessage text={`Deleted "${dash.title}".`} onUndo={() => { undo(); setToast?.(`Restored "${dash.title}".`) }} />)
  }

  return (
    <>
      <PageBar
        timeRange={timeRange}
        setTimeRange={setTimeRange}
        onRefresh={() => setRunId(n => n + 1)}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        actions={(
          <span className="dbd-head-actions">
            <a href={dashboardEditUrl(dash.id)} className="hbtn" onClick={go(dashboardEditUrl(dash.id))}><Pencil aria-hidden="true" />Edit</a>
            <button type="button" className="hbtn" onClick={() => navigate(DASHBOARD_NEW_URL, { state: { cloneOf: dash.id } })}><Copy aria-hidden="true" />Clone</button>
            <button type="button" className="hbtn" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" />Delete</button>
          </span>
        )}
      >
        <a href="/" onClick={goHomeLink}>CubeAPM</a>
        <span className="sep">/</span>
        <a href={DASHBOARDS_URL} onClick={go(DASHBOARDS_URL)}>Dashboards</a>
        <span className="sep">/</span>
        <span className="current" title={dash.title}>{dash.title}</span>
      </PageBar>
      <div className="dbd-page">
        <VariableBar variables={variables} values={varValues} onValues={setVarValues} range={timeRange} />
        <DashboardGrid
          panels={dash.panels}
          renderPanel={p => (
            <PanelCard panel={p} mode="view" range={timeRange} variables={variables} varValues={varValues} runId={runId} onZoom={onZoom} onAction={handoff} onOpenLink={onOpenLink} />
          )}
        />
      </div>
      {confirm && (
        <ConfirmDialog title="Delete dashboard?" confirmLabel="Delete" danger onConfirm={remove} onCancel={() => setConfirm(false)}>
          <p>Delete <b>{dash.title}</b> and its {dash.panels.length} panels? You can undo this from the message that follows.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
