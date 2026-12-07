import { useMemo } from 'react'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import StatusDot from '@/components/shared/StatusDot'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import { servicesForWindow } from '@/data/services'
import { pgCallersForWindow } from '@/data/postgres'
import { statusForLatency, statusForErrorRate, worstStatus, STATUS } from '@/utils/status'
import { fmtNum, fmtPct } from './pgFormat'

const RANK = { [STATUS.critical]: 3, [STATUS.warning]: 2, [STATUS.healthy]: 1 }

/**
 * Who runs queries on this database (docs/query-insights/DESIGN.md D10): the
 * service page's DB tab turned around. Where the service Detail tab ends on
 * Infrastructure Correlation, this ends on the services, sorted by severity
 * first (CLAUDE.md rule 3), then by their share of the database's load.
 * Applications no service traces are listed by their application_name, with no
 * service to open.
 */
export default function PgCallingServices({ win, instanceId, queryId = null, onOpenService, title = 'Calling services' }) {
  const rows = useMemo(() => {
    const svcs = Object.fromEntries(servicesForWindow(win).map(s => [s.id, s]))
    return pgCallersForWindow(win, instanceId, queryId).map(r => {
      const svc = r.kind === 'service' ? svcs[r.name] : null
      const status = svc ? worstStatus(statusForLatency(svc.latencyP90), statusForErrorRate(svc.errorRatePct)) : STATUS.neutral
      return { ...r, key: `${r.kind}:${r.name}`, svc, status }
    }).sort((a, b) => (RANK[b.status] ?? 0) - (RANK[a.status] ?? 0) || b.load - a.load)
  }, [win, instanceId, queryId])

  const maxPct = Math.max(1, ...rows.map(r => r.loadPct))
  const columns = [
    {
      key: 'name', label: 'Service', align: 'left', sortable: false,
      render: r => (
        <span className="pg-caller-name">
          {r.svc ? <StatusDot status={r.status} size="sm" /> : <span className="pg-app-chip" title="An application_name no traced service carries">app</span>}
          <span className="mono">{r.name}</span>
        </span>
      ),
    },
    { key: 'endpoints', label: 'Endpoints', sortKey: 'endpointCount', render: r => (r.svc ? r.endpoints.length : '—') },
    { key: 'executions', label: 'Query executions', render: r => fmtNum(r.executions) },
    { key: 'loadPct', label: '% of load', render: r => <CellBar fill={(r.loadPct / maxPct) * 100}>{fmtPct(r.loadPct)}</CellBar> },
    { key: 'p90', label: 'p90 latency', sortKey: 'p90', render: r => (r.svc ? `${r.svc.latencyP90} ms` : '—') },
    { key: 'err', label: 'Error %', sortKey: 'err', render: r => (r.svc ? `${r.svc.errorRatePct}%` : '—') },
  ]
  const tableRows = rows.map(r => ({ ...r, endpointCount: r.endpoints.length, p90: r.svc?.latencyP90 ?? -1, err: r.svc?.errorRatePct ?? -1 }))

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-head-left">
          {title}
          <InfoTip label={`About ${title}`}>
            The services whose traced spans carry these queries, and the applications
            (application_name) that run the rest. A service opens on its DB tab.
          </InfoTip>
        </div>
        <CardMenu kind="table" title={title} columns={columns.map(c => c.label)} />
      </div>
      <SortableTable
        columns={columns}
        rows={tableRows}
        rowKey={r => r.key}
        onRowClick={r => (r.svc ? onOpenService?.(r.name) : undefined)}
        empty="No traced service or application ran a query here in this range"
      />
    </div>
  )
}
