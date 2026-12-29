import { useMemo } from 'react'
import CellLines from '@/components/shared/CellLines'
import InfoTip from '@/components/shared/InfoTip'
import { SortableTable } from '@/components/shared/SortableTable'
import { NOW_SEC, incidentRows, stampText, whenText } from '@/utils/monitors/model'
import { formatElapsed } from '@/utils/alerts/describe'
import { rangeLabel } from '@/utils/timeRange'
import MonitorStateChip from './MonitorStateChip'

const COLUMNS = [
  { key: 'state', label: 'Status', align: 'left', sortKey: 'rank', render: i => <MonitorStateChip state={i.state} /> },
  { key: 'start', label: 'Started', align: 'left', render: i => <span title={stampText(i.start)}>{whenText(i.start)}</span> },
  {
    key: 'end', label: 'Resolved', align: 'left', sortKey: 'endAt',
    render: i => {
      if (i.ongoing) return 'Ongoing'
      // Nobody knows when it recovered, only when it stopped being asked.
      return <span title={stampText(i.end)}>{i.endedBy === 'paused' ? `Paused ${whenText(i.end)}` : whenText(i.end)}</span>
    },
  },
  {
    key: 'duration', label: 'Duration', sortKey: 'minutes',
    render: i => (
      <CellLines note={i.runs ? `${i.runs} failed run${i.runs === 1 ? '' : 's'}` : i.inRange < i.minutes && `${formatElapsed(i.inRange * 60)} of it in this range`}>
        {formatElapsed((i.end ?? NOW_SEC) - i.start)}
      </CellLines>
    ),
  },
]

/**
 * The failures of the range, newest first and each one whole
 * (docs/monitors/DESIGN.md D3, D6): its own start, end and length, however much
 * of it the range shows. Production cuts them at the range's edges and lists
 * only the ones that did not answer.
 */
export default function MonitorIncidents({ row, timeRange }) {
  const incidents = useMemo(() => incidentRows(row.monitor, row.span), [row.monitor, row.span])
  return (
    <section className="panel mon-incidents" aria-labelledby="mon-incidents-title">
      <div className="panel-head">
        <div className="mon-head-words">
          <span id="mon-incidents-title">Incidents</span>
          <InfoTip label="What counts as an incident">
            An incident is an unbroken run of failed checks, whether the address did not answer, answered with the wrong status code, or a step of the script failed. One that did not answer for any of it is shown as Down.
          </InfoTip>
          <span className="hint">{rangeLabel(timeRange)}</span>
        </div>
      </div>
      <SortableTable
        columns={COLUMNS}
        rows={incidents}
        rowKey={i => String(i.start)}
        empty={row.figures.checked ? 'No incidents in this range.' : 'Nothing was checked in this range.'}
      />
    </section>
  )
}
