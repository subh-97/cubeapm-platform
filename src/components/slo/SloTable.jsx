import { Pencil } from 'lucide-react'
import CellLines from '@/components/shared/CellLines'
import InfoTip from '@/components/shared/InfoTip'
import { SortableTable } from '@/components/shared/SortableTable'
import { BASE_TIME } from '@/data/timeWindow'
import { openInPlace } from '@/utils/plainClick'
import { serviceUrl } from '@/utils/route'
import { statusForBudgetSpent } from '@/utils/status'
import { formatNumber } from '@/utils/format'
import {
  TARGET_FROM, downtimeCellTitle, endpointCellTitle, endpointsText, leftText, leftWords, minutesText,
  serviceCellTitle, serviceTargetNote, shareText, spentText, targetText,
} from '@/utils/slo/sloFormat'
import SloStateChip from './SloStateChip'
import './slo.css'

const NOW_MS = BASE_TIME.getTime()

// A whole budget spent is over target, whoever's it is: the colour a cell that
// names several endpoints takes.
const OVER = statusForBudgetSpent(100)
// Colour never speaks alone.
const STATUS_WORDS = { critical: 'over target', warning: 'close to target' }

const stateTitle = r => (r.target.counted
  ? [`${r.state.label}: ${leftWords(r.budget.left)} of ${r.worst ? `${r.worst.endpoint}'s` : 'the'} 28-day budget`, r.state.note].filter(Boolean).join('. ')
  : undefined)

function TargetCell({ row, onTarget }) {
  const text = targetText(row.target)
  const name = row.endpoint ? `Edit SLO for ${row.endpoint}`
    : row.objective === 'downtime' ? "Edit the target for CubeAPM's own downtime"
      : `Edit ${row.service}'s default target`
  const note = row.objective === 'downtime' ? null : row.endpoint ? TARGET_FROM[row.target.from] : serviceTargetNote(row)
  return (
    <CellLines note={note}>
      <button type="button" className="slo-target" title={name} aria-label={`${text}. ${name}`} onClick={() => onTarget(row)}>
        {text}<Pencil aria-hidden="true" />
      </button>
    </CellLines>
  )
}

// What the second line under Budget left says: whose budget it is on a
// service's row, how it is moving on an endpoint's, and the minutes behind it
// on CubeAPM's own.
function leftNote(r) {
  if (r.objective === 'downtime') return r.budget.allowed == null ? null : `${minutesText(Math.max(0, r.budget.allowed - r.budget.used))} of ${minutesText(r.budget.allowed)}`
  if (!r.target.counted && r.endpoint) return null
  // The endpoint's target only when it is not the one two columns back.
  if (r.worst) return !r.worst.target.counted ? null : r.worst.target.from === 'endpoint' ? `${r.worst.endpoint}, target ${targetText(r.worst.target)}` : r.worst.endpoint
  if (r.budget.left <= 0) return `${spentText(r.budget.spent)} spent`
  // A tenth of a point is the least the figure above can show.
  return r.leftBefore != null && Math.abs(r.leftBefore - r.budget.left) >= 0.1 ? `${leftText(r.leftBefore)} an hour ago` : null
}

function LeftCell({ row }) {
  const note = leftNote(row)
  return (
    <CellLines note={note && <span className="slo-clip" title={row.worst ? note : undefined}>{note}</span>}>
      <span className={row.budget.left != null && row.budget.left <= 0 ? `slo-share ${OVER}` : undefined}>{leftText(row.budget.left)}</span>
    </CellLines>
  )
}

function PeriodCell({ row, cell, period, unit, onCell }) {
  const judged = row.target.counted ? cell.status : 'neutral'
  const share = (
    <span className={`slo-share ${judged}`}>
      {shareText(cell.share)}
      {STATUS_WORDS[judged] && <span className="sr-only"> {STATUS_WORDS[judged]}</span>}
    </span>
  )
  if (row.objective === 'downtime') {
    return <CellLines title={downtimeCellTitle(cell, period, unit)} note={cell.bad > 0 ? minutesText(cell.bad) : null}>{share}</CellLines>
  }
  const requests = cell.share == null ? null : formatNumber(Math.round(cell.requests))
  if (row.endpoint) {
    return (
      <button type="button" className="slo-cell-btn" title={endpointCellTitle(row, cell, period, unit, NOW_MS)} onClick={() => onCell(row, period)}>
        <CellLines note={requests}>{share}</CellLines>
      </button>
    )
  }
  // A service's cell does what its name does, so the keyboard is not walked
  // through eight more stops that all lead to one place.
  return (
    <button type="button" tabIndex={-1} className="slo-cell-btn" title={serviceCellTitle(row, cell, period, NOW_MS)} onClick={() => onCell(row, period)}>
      <CellLines
        note={cell.endpointsOver.length ? `${cell.endpointsOver.length} of ${row.endpoints} over` : requests}
        noteClass={cell.endpointsOver.length ? `slo-share ${OVER}` : ''}
      >
        {share}
      </CellLines>
    </button>
  )
}

/**
 * The SLO page's table (docs/slo/DESIGN.md 3.1 to 3.3), for all three tabs and
 * for services or one service's endpoints: `table` is `sloTable`'s answer with
 * whatever the page filtered out of its rows. Worst first until a header is
 * pressed; `onSort` tells the page which, for the CSV.
 *
 * A service's name narrows to its endpoints and an endpoint's opens its Detail
 * tab, both real links (`serviceHref`; `onService`, `onEndpoint` take a plain
 * click). A period is a button (`onCell`): the range it sets is in no address.
 */
export default function SloTable({ table, tab, unit, scoped, empty, serviceHref, onService, onEndpoint, onTarget, onCell, onSort }) {
  const { rows, periods } = table
  const columns = [
    {
      key: 'name', label: scoped ? 'Endpoint' : 'Service', align: 'left',
      render: r => (r.objective === 'downtime' ? <CellLines><span className="slo-name">CubeAPM</span></CellLines>
        : r.endpoint ? (
          <CellLines>
            <a className="slo-name mono" href={serviceUrl(r.service, 'detail', r.endpoint)} title={`Open ${r.endpoint}`} onClick={openInPlace(() => onEndpoint(r))}>{r.endpoint}</a>
          </CellLines>
        ) : (
          <CellLines note={endpointsText(r)}>
            <a className="slo-name mono" href={serviceHref(r.service)} title={`Show ${r.service}'s endpoints`} onClick={openInPlace(() => onService(r.service))}>{r.service}</a>
          </CellLines>
        )),
    },
    {
      key: 'state', label: 'State', align: 'left', sortKey: 'urgency',
      render: r => <CellLines note={r.state.note}><SloStateChip state={r.state} title={stateTitle(r)} /></CellLines>,
    },
    { key: 'target', label: 'Target', align: 'left', sortKey: 'targetBudget', render: r => <TargetCell row={r} onTarget={onTarget} /> },
    {
      key: 'left', label: 'Budget left', align: 'left',
      info: (
        <InfoTip label="About Budget left">
          What is left of the last 28 days&apos; allowance. The state is judged on this, and on how fast it is going. A day&apos;s cell is judged on that day alone, so one red day does not mean the objective is missed.
        </InfoTip>
      ),
      render: r => <LeftCell row={r} />,
    },
    ...periods.map((p, i) => ({
      key: `share${i}`,
      label: <span title={p.title}>{p.label}</span>,
      render: r => <PeriodCell row={r} cell={r.cells[i]} period={p} unit={unit} onCell={onCell} />,
    })),
  ]
  return (
    <SortableTable className={`slo-table${tab === 'downtime' ? ' is-downtime' : ''}`} columns={columns} rows={rows} rowKey={r => r.key} onSort={onSort} empty={empty} />
  )
}
