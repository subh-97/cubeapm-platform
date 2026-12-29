import { useMemo } from 'react'
import { mobileAnrsForWindow } from '@/data/mobile'
import { SortableTable } from '@/components/shared/SortableTable'
import InfoTip from '@/components/shared/InfoTip'
import Count from './Count'
import FigureCard from './FigureCard'
import MobPanel from './MobPanel'
import SeenAt from './SeenAt'
import { fmtWhole } from './figures'

const rowKey = r => r.description

const CSV_COLUMNS = [
  { label: 'description', value: r => r.description },
  { label: 'count', value: r => r.count },
  { label: 'count_previous', value: r => r.prevCount },
  { label: 'unique_devices', value: r => r.devices },
  { label: 'last_seen', value: r => new Date(r.lastSeen).toISOString() },
]

/** What the app froze on, most often first. A row opens that ANR. */
export default function AnrTab({ page }) {
  const { win, scope, prevText } = page
  const { rows } = useMemo(() => mobileAnrsForWindow(win, scope), [win, scope])
  const open = r => page.go({ ...page.onTab('anr'), anr_description: r.description })

  const q = page.search.trim()
  const shown = useMemo(() => {
    const find = q.toLowerCase()
    return find ? rows.filter(r => r.description.toLowerCase().includes(find)) : rows
  }, [rows, q])

  const columns = [
    {
      key: 'description', label: 'Description', align: 'left',
      render: r => <button type="button" className="mob-name is-text" title={r.description} onClick={(e) => { e.stopPropagation(); open(r) }}>{r.description}</button>,
    },
    { key: 'count', label: 'Count', render: r => <Count value={r.count} prev={r.prevCount} prevText={prevText} /> },
    { key: 'devices', label: 'Unique devices', render: r => fmtWhole(r.devices) },
    {
      key: 'lastSeen', label: 'Last seen', render: r => <SeenAt ms={r.lastSeen} />,
      info: <InfoTip label="About Last seen">The latest ANR here in the time range.</InfoTip>,
    },
  ]

  return (
    <>
      <p className="mob-intro">
        ANR means application not responding: Android reports it when the app&apos;s main thread is stuck for 5 seconds. iOS has no such report.
      </p>
      <div className="charts-row">
        <FigureCard figure="anrRate" page={page} title="ANR rate by sessions" />
        <FigureCard figure="anrUserRate" page={page} />
        <FigureCard figure="anrs" page={page} />
      </div>
      <MobPanel
        page={page}
        title="ANRs"
        noun="ANRs"
        searchPlaceholder="Search descriptions…"
        shown={shown.length}
        total={rows.length}
        csv={{ name: 'mobile-anrs', columns: CSV_COLUMNS, rows: shown }}
        table={(
          <SortableTable
            className="mob-table mob-anrs"
            columns={columns}
            rows={shown}
            rowKey={rowKey}
            defaultSort="count"
            onRowClick={open}
            empty={q ? `No ANRs match "${q}"` : 'No ANRs in this time range'}
          />
        )}
      />
    </>
  )
}
