import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Copy, Eye, LayoutGrid, Pencil, Plus, Trash2 } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import SearchCount from '@/components/shared/SearchCount'
import TableSearch from '@/components/TableSearch'
import EmptyState from '@/components/shared/EmptyState'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import ConfirmDialog from '@/components/dashboards/ConfirmDialog'
import { useDashboards } from '@/hooks/useDashboards'
import { useRevealRows } from '@/hooks/useRevealRows'
import { sortDashboards, searchDashboards, panelTypeLabel, DASHBOARD_SEARCH_FIELDS } from '@/utils/dashboards/model'
import { dashboardUrl, dashboardEditUrl, DASHBOARD_NEW_URL } from '@/utils/route'
import { timeAgo } from '@/utils/format'
import '@/components/dashboards/dashboards.css'

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/** What a dashboard holds, in a few words: "11 panels · 4 scorecards, 2 charts…". */
function summary(d) {
  const counts = new Map()
  for (const p of d.panels) counts.set(p.type, (counts.get(p.type) ?? 0) + 1)
  const parts = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => `${n} ${panelTypeLabel(t).toLowerCase()}${n > 1 ? 's' : ''}`)
  return `${d.panels.length} panel${d.panels.length === 1 ? '' : 's'}${parts.length ? ` · ${parts.join(', ')}` : ''}`
}

/**
 * The Dashboards list: search, New, and every dashboard in one list, A–Z.
 * Production files dashboards under groups and lists each group as a fold
 * (study §2); groups were removed at the user's request, so there is nothing
 * to open before a dashboard can be seen. The list is never empty on arrival
 * (seeded, rule 5), each row's actions are named buttons (rule 4), a delete
 * can be undone, and rows draw twenty at a time as the list scrolls.
 */
export default function DashboardsView({ goHome, timeRange, setTimeRange, setToast }) {
  const navigate = useNavigate()
  const { dashboards, actions } = useDashboards()
  const [search, setSearch] = useState('')
  const [confirm, setConfirm] = useState(null)

  const sorted = useMemo(() => sortDashboards(dashboards), [dashboards])
  const shown = useMemo(() => searchDashboards(sorted, search), [sorted, search])
  const { rows, sentinel } = useRevealRows(shown, -1, search)
  const searching = !!search.trim()

  const go = url => e => { if (!isPlain(e)) return; e.preventDefault(); navigate(url) }
  const goHomeLink = e => { if (!isPlain(e)) return; e.preventDefault(); goHome() }
  const clone = d => navigate(DASHBOARD_NEW_URL, { state: { cloneOf: d.id } })
  const remove = d => {
    const undo = actions.remove(d.id)
    setConfirm(null)
    if (undo) setToast?.(<UndoMessage text={`Deleted "${d.title}".`} onUndo={() => { undo(); setToast?.(`Restored "${d.title}".`) }} />)
  }

  return (
    <>
      <PageBar timeRange={timeRange} setTimeRange={setTimeRange} showTime={false}>
        <a href="/" onClick={goHomeLink}>CubeAPM</a>
        <span className="sep">/</span>
        <span className="current">Dashboards</span>
      </PageBar>
      <div className="dbd-list">
        {/* Home's services search, the shared field, filling the bar up to
            New dashboard; its count under it while a search narrows the list. */}
        <div className="dbd-list-bar">
          <div className="dbd-list-search">
            <TableSearch
              onApply={text => setSearch(text)}
              fields={DASHBOARD_SEARCH_FIELDS}
              status={<SearchCount active={searching} shown={shown.length} total={dashboards.length} noun="dashboards" />}
            />
          </div>
          <a href={DASHBOARD_NEW_URL} className="hbtn primary" onClick={go(DASHBOARD_NEW_URL)}><Plus aria-hidden="true" />New dashboard</a>
        </div>

        {!dashboards.length ? (
          <EmptyState
            icon={LayoutGrid}
            title="No dashboards yet"
            description="A dashboard puts the charts, numbers and logs you watch together on one page."
            action={<a href={DASHBOARD_NEW_URL} className="hbtn primary" onClick={go(DASHBOARD_NEW_URL)}><Plus aria-hidden="true" />New dashboard</a>}
          />
        ) : !shown.length ? (
          <div className="dbd-list-none" role="status">No dashboard matches “{search.trim()}”.</div>
        ) : (
          <div className="dbd-rows-card">
            <ul className="dbd-rows" aria-label="Dashboards">
              {rows.map(d => (
                <li key={d.id} className="dbd-row">
                  <a href={dashboardUrl(d.id)} className="dbd-row-main" onClick={go(dashboardUrl(d.id))}>
                    <span className="dbd-row-title">{d.title}</span>
                    <span className="dbd-row-meta">
                      {summary(d)}
                      {d.variables?.length ? ` · ${d.variables.map(v => `{{${v.name}}}`).join(' ')}` : ''}
                      {d.updatedAt ? ` · edited ${timeAgo(new Date(d.updatedAt))}` : ''}
                    </span>
                  </a>
                  <span className="dbd-row-actions">
                    <a href={dashboardUrl(d.id)} className="dbp-icon-btn" aria-label={`View ${d.title}`} title="View" onClick={go(dashboardUrl(d.id))}><Eye aria-hidden="true" /></a>
                    <a href={dashboardEditUrl(d.id)} className="dbp-icon-btn" aria-label={`Edit ${d.title}`} title="Edit" onClick={go(dashboardEditUrl(d.id))}><Pencil aria-hidden="true" /></a>
                    <button type="button" className="dbp-icon-btn" aria-label={`Clone ${d.title}`} title="Clone" onClick={() => clone(d)}><Copy aria-hidden="true" /></button>
                    <button type="button" className="dbp-icon-btn danger" aria-label={`Delete ${d.title}`} title="Delete" onClick={() => setConfirm(d)}><Trash2 aria-hidden="true" /></button>
                  </span>
                </li>
              ))}
            </ul>
            {sentinel}
          </div>
        )}
      </div>
      {confirm && (
        <ConfirmDialog title="Delete dashboard?" confirmLabel="Delete" danger onConfirm={() => remove(confirm)} onCancel={() => setConfirm(null)}>
          <p>Delete <b>{confirm.title}</b> and its {confirm.panels.length} panels? You can undo this from the message that follows.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
