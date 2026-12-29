import { useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import ErrorSpark from './ErrorSpark'
import ChartExpandButton from '@/components/charts/ChartExpandButton'
import SearchCount from '@/components/shared/SearchCount'
import SearchGlyph from '@/components/shared/SearchGlyph'
import { useRevealRows } from '@/hooks/useRevealRows'
import { deltaChip, exceptionParts } from '@/utils/errorsPage'
// errors.css for .errp-delta, each row's comparison chip, and the
// `.err-row .err-count` rule that stacks it under the count. Said here rather
// than left to the page having loaded it: the APM service page happens to, the
// Browser page would not.
import './errors.css'
import './error-groups-panel.css'

// The APM service page's two sides: the requests a service served, and the
// calls it made. Browser passes its own (Script | Ajax).
const APM_SIDES = [
  { id: 'server', label: 'Server' },
  { id: 'client', label: 'Client' },
]

// An exception class with a line-break opportunity after every '.', so a
// column that wraps it (the APM service page's does) breaks between package
// segments — 'redis.clients.jedis.' / 'exceptions.JedisPoolException' — rather
// than mid-word. Where the column cuts the text instead, they change nothing.
function BreakAtDots({ text }) {
  const parts = String(text ?? '').split(/(?<=\.)/)
  return parts.map((p, i) => (i === 0 ? p : <span key={i}><wbr />{p}</span>))
}

/**
 * One panel of error groups: a side toggle, a search, then a row per group —
 * where it happens, what was thrown, how many against the previous period, and
 * an errors-over-time chart that can be dragged into the page's range.
 *
 * It is the APM service page's Errors tab with the data and the destinations
 * taken out: the caller hands it the groups and says what a row and an
 * exception open. The service page sends a row to the Traces page and an
 * exception to the Errors page's drawer; the Browser page sends a row to its
 * own Traces tab and an exception to the stack-trace modal. Everything it
 * draws is the tab's own markup, so on the service page nothing changed.
 *
 *   sides / side / onSide  the toggle; `side` is the caller's when given, so a
 *                          link that names a side lands on it
 *   whereOf(group)         what the Endpoint column says (default: the route on
 *                          Server, the outgoing call on Client)
 *   renderError(group)     the Error cell's content (default: the exception
 *                          class as its own button, then the message)
 *   onOpenRow, onOpenException(group)
 *   prevText               what the count's chip compares against, worded
 *                          from the picked range ("the previous hour"); left
 *                          out, the count stands alone with no chip
 *   noun                   what a row is, for the search's "3 of 42 error
 *                          groups"
 *   renderWhere(group)     the Endpoint cell's content, when it should be more
 *                          than the text (default: whereOf's text)
 *   sparkHeight            each row's chart height (ErrorSpark's 132 by
 *                          default); the row's CSS must agree with it
 *   openTitle, openVerb    what following a row does, where it is not the APM
 *                          pages' "View these errors in Traces": the arrow's
 *                          title, and how the Endpoint button's name begins
 *                          ("See traces for")
 *   search, onSearch       the search text, for a page that keeps it in its URL
 *   whereTitle             the first column's head, where a row is not about an
 *                          endpoint ("Kind of call")
 *   renderUnder(group)     what stands under the Endpoint button, outside it: a
 *                          link of its own cannot live inside a button
 *   textOf(group)          what the search reads, where that is more than the
 *                          three things the row prints
 *   emptyText              what an empty list says ("No failed requests in ...")
 *
 * Twenty rows draw, then twenty more as the list's end scrolls near
 * (useRevealRows).
 *
 * A row opens on a click anywhere outside its own controls, as it always has.
 * For the keyboard and a screen reader the way in is a real button: the
 * Endpoint text itself, named for what it does ("See traces for /checkout,
 * TypeError"). The row is not a role=button, because a row-sized button would
 * swallow the exception button inside it — ARIA reads a button's children as
 * flat text, and that one control would never be announced.
 *
 * Each row ends in two boxed icons: its chart expanded (ChartExpandButton) —
 * the same chart, larger, in a modal, named for its group ("TypeError at
 * /checkout") — and its traces, the row's own action as an explicit button.
 */
export default function ErrorGroupsPanel({
  sides = APM_SIDES, side: sideProp, onSide,
  groups, whereOf, renderError, onOpenRow, onOpenException,
  prevText, win, onFocus, syncId, headRight,
  searchPlaceholder = 'Search endpoints or exceptions…',
  noun = 'error groups', renderWhere, sparkHeight,
  openTitle = 'View these errors in Traces', openVerb = 'See traces for', search, onSearch,
  whereTitle = 'Endpoint', renderUnder, textOf, emptyText,
}) {
  const [ownSide, setOwnSide] = useState(sides[0]?.id)
  const side = sideProp ?? ownSide
  const setSide = onSide ?? setOwnSide
  const sideLabel = sides.find(s => s.id === side)?.label ?? side
  const [ownSearch, setOwnSearch] = useState('')
  const q = search ?? ownSearch
  const setQ = onSearch ?? setOwnSearch
  // A drag across a row's chart (a zoom) that ends outside the chart finishes
  // its click on the row, which would open the row behind the zoom. Where the
  // press started decides — the same guard as the Errors page's table.
  const pressedInSpark = useRef(false)

  const where = whereOf ?? (e => (side === 'client' ? e.spanName : e.endpoint))
  const text = textOf ?? (e => where(e) + ' ' + e.exception + ' ' + e.message)
  const filtered = q
    ? groups.filter(e => text(e).toLowerCase().includes(q.toLowerCase()))
    : groups
  // Each side, and each search, is a new list.
  const { rows: shown, sentinel } = useRevealRows(filtered, -1, `${side}\n${q}`)

  const openRow = e => onOpenRow?.(e)
  const errorCell = renderError ?? (e => (
    <>
      {/* The row goes to Traces; the exception goes to its details and
          stack trace. Two destinations in one row, so this one is its
          own control. */}
      {onOpenException ? (
        <button
          type="button"
          className="err-exc-cls"
          onClick={ev => { ev.stopPropagation(); onOpenException(e) }}
          title={`Show the details and stack trace for ${e.exception}`}
        >
          <BreakAtDots text={e.exception} />
        </button>
      ) : (
        <span className="err-exc-cls is-static"><BreakAtDots text={e.exception} /></span>
      )}
      {/* Cut to the column, so the whole message is its title: six of a
          storefront's top ten TypeErrors share their first 45 characters. */}
      <span className="err-exc-msg" title={e.message || undefined}>{e.message}</span>
    </>
  ))
  // The toggle keeps the tab's <div class="seg"> look; role, focus and keys
  // make it reachable without a mouse, which it was not before.
  const segKey = (ev, id) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSide(id) }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-head-left">
          <div className="seg-toggle">
            {sides.map(s => (
              <div
                key={s.id}
                className={`seg${side === s.id ? ' active' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={side === s.id}
                onClick={() => setSide(s.id)}
                onKeyDown={ev => segKey(ev, s.id)}
              >
                {s.label}
              </div>
            ))}
          </div>
        </div>
        {headRight != null && <div className="panel-head-right">{headRight}</div>}
      </div>
      <div className="split-endpoints-search" style={{ borderTop: '1px solid var(--border-subtle)' }}>
        <div className="search-with-icon">
          <SearchGlyph />
          <input placeholder={searchPlaceholder} aria-label={searchPlaceholder.replace(/…$/, '')} value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <SearchCount active={!!q} shown={filtered.length} total={groups.length} noun={noun} />
      </div>
      <div className="err-head">
        <span>{whereTitle}</span><span>Error</span><span className="err-count-head">Count</span><span /><span />
      </div>
      {shown.map(e => {
        const delta = prevText != null ? deltaChip(e.count, e.prevCount, prevText) : null
        // The row's chart, larger. The modal's copy joins no crosshair group
        // of the page's (the modal gives it its own), and takes the modal's
        // height rather than the row's.
        const chartTitle = `${exceptionParts(e.exception).short} at ${where(e)}`
        const chartView = {
          win,
          render: () => <ErrorSpark series={e.series} win={win} onFocus={onFocus} />,
          value: () => `${e.count.toLocaleString()} error${e.count === 1 ? '' : 's'}`,
        }
        return (
          <div
            key={e.id}
            className="err-row is-clickable"
            onMouseDown={ev => { pressedInSpark.current = !!ev.target.closest?.('.err-spark') }}
            onClick={() => {
              if (pressedInSpark.current) return
              // Selecting a message to copy it is not a request to open the row.
              if (window.getSelection()?.isCollapsed === false) return
              openRow(e)
            }}
          >
            <div className="err-endpoint" title={where(e)}>
              {/* The row's own control (see above). Its click is handled here
                  and goes no further, so a press that started in a chart —
                  which the row's handler guards against — cannot cancel a
                  key press on it. */}
              <button
                type="button"
                className="err-open"
                aria-label={`${openVerb} ${where(e)}, ${e.exception}`}
                onClick={ev => { ev.stopPropagation(); openRow(e) }}
              >
                {renderWhere ? renderWhere(e) : where(e)}
              </button>
              {renderUnder?.(e)}
            </div>
            <div className="err-exc">{errorCell(e)}</div>
            {/* The chip sits under the number, as on the Errors page, so the
                count keeps its size in the narrow column. Stacked flush right,
                anything wider than the column (a 7d "12,239") spills left into
                the gap rather than right into the spark (errors.css). */}
            <div className="err-count">
              <span>{e.count.toLocaleString()}</span>
              {delta && <span className="errp-delta" data-dir={delta.dir} title={delta.title}>{delta.label}</span>}
            </div>
            <div className="err-spark" onClick={ev => ev.stopPropagation()}>
              <ErrorSpark series={e.series} win={win} onFocus={onFocus} syncId={syncId} height={sparkHeight} />
            </div>
            {/* The row's chart larger, then its traces (what a click on the row
                does), as boxed icons. Each stops its own click. The chart
                modal is portalled to <body>, but React still bubbles its
                events through here to the row: its backdrop stops the click,
                and the row's mousedown finds no .err-spark around a press in
                the modal, which only clears the guard; nothing opens. */}
            <div className="err-actions">
              <ChartExpandButton title={chartTitle} view={chartView} className="row-icon-btn" />
              <button
                type="button"
                className="row-icon-btn"
                title={openTitle}
                aria-label={`${openTitle}: ${chartTitle}`}
                onClick={ev => { ev.stopPropagation(); openRow(e) }}
              >
                <ArrowUpRight strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        )
      })}
      {sentinel}
      {filtered.length === 0 && (
        <div className="err-empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="10"/></svg>
          <div>{groups.length === 0 ? emptyText ?? `No ${sideLabel.toLowerCase()} errors in ${win.label}` : `No errors match "${q}"`}</div>
        </div>
      )}
    </div>
  )
}
