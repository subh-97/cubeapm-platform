import { useEffect, useMemo, useRef } from 'react'
import { SortableTable } from '@/components/shared/SortableTable'
import AppLink from '@/components/shared/AppLink'
import { highlightTerms } from '@/utils/highlight'
import { statusForLogLevel } from '@/utils/status'
import { SORT_KEYS, deviceText, errorsText, lengthText, orderOf, rowsInOrder, startedText, whoText } from './replayText'
import './replay.css'

const NO_TERMS = { user: [], page: [], device: [], browser: [], error: [] }
const keyOf = r => r.id
// How far down a list the row it was left for is looked for. The rows above it are
// all drawn, and nobody scrolls further than this through a week's.
const NEAR = 1000

function Errors({ row }) {
  if (!row.errors) return <span className="rpl-none">0</span>
  return (
    <span className="rpl-errors" title={errorsText(row)}>
      <span className={`status-dot ${statusForLogLevel('error')}`} aria-hidden="true" />
      {row.errors}
      <span className="sr-only">: {errorsText(row)}</span>
    </span>
  )
}

/**
 * The table of recorded sessions: the Sessions view's, and the list under a
 * step of the journey. A row opens its session; the user is a link to it, for
 * the keyboard and for a new tab.
 *
 *   rows       replaysForWindow's rows, or some of them. They are read property
 *              by property as they are drawn: a week has over a hundred
 *              thousand, and most of a row is worked out when it is asked for.
 *              So only Started, Length and Errors sort
 *   hrefOf(id), onOpen(id)
 *              a session's address, and going there
 *   sort, dir, onSort({ sort, dir })
 *              the order it opens in ('started' | 'length' | 'errors'; 'desc' |
 *              'asc'), and what is told of a header's click
 *   watched    the id of the session it was left for: that row is marked and
 *              brought back into view, and its link takes focus
 *   terms      highlightsFor's, for a search's marks
 *   empty      what an empty table says
 */
export default function SessionRows({ rows, hrefOf, onOpen, sort = 'started', dir = 'desc', onSort, watched, terms = NO_TERMS, empty = 'No recorded sessions' }) {
  const marked = useMemo(
    () => (watched && rowsInOrder(rows, { sort, dir }).slice(0, NEAR).some(r => r.id === watched) ? watched : null),
    [watched, rows, sort, dir],
  )
  const table = useRef(null)
  // After the page has put a new body at its top.
  useEffect(() => {
    if (marked) table.current.querySelector('tr.selected')?.scrollIntoView({ block: 'center' })
  }, [marked])

  const columns = useMemo(() => [
    {
      key: 'user', label: 'User', align: 'left', sortable: false,
      render: r => (
        <AppLink className="rpl-user" href={hrefOf(r.id)} onOpen={() => onOpen(r.id)} title="Watch this session" data-takes-focus={r.id === marked || undefined}>
          {r.user ? <span className="mono">{highlightTerms(r.user, terms.user)}</span> : highlightTerms(whoText(null), terms.user)}
        </AppLink>
      ),
    },
    { key: 'startMs', label: 'Started', align: 'left', render: r => startedText(r.startMs) },
    { key: 'lengthMs', label: 'Length', render: r => lengthText(r.lengthMs) },
    { key: 'pages', label: 'Pages', sortable: false },
    { key: 'errors', label: 'Errors', render: r => <Errors row={r} /> },
    { key: 'device', label: 'Device', align: 'left', sortable: false, render: r => highlightTerms(deviceText(r.device), terms.device) },
    {
      key: 'browser', label: 'Browser', align: 'left', sortable: false,
      render: r => <span title={`${r.browser} ${r.version} on ${r.os}`}>{highlightTerms(r.browser, terms.browser)}</span>,
    },
    {
      key: 'entry', label: 'Entry → exit', align: 'left', sortable: false,
      render: r => (
        <span className="rpl-route mono" title={`From ${r.entry} to ${r.exit}`}>
          {highlightTerms(r.entry, terms.page)}<span aria-label="to"> → </span>{highlightTerms(r.exit, terms.page)}
        </span>
      ),
    },
  ], [hrefOf, onOpen, terms, marked])

  return (
    <div ref={table}>
      <SortableTable
        className="rpl-table"
        columns={columns}
        rows={rows}
        rowKey={keyOf}
        defaultSort={SORT_KEYS[sort]}
        defaultDir={dir}
        onSort={onSort && (s => onSort(orderOf(s)))}
        onRowClick={r => onOpen(r.id)}
        selectedKey={marked ?? undefined}
        empty={empty}
      />
    </div>
  )
}
