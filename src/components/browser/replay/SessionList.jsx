import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CirclePlay, VideoOff } from 'lucide-react'
import { clsx } from 'clsx'
import TableQuerySearch from '@/components/TableQuerySearch'
import EmptyState from '@/components/shared/EmptyState'
import SearchCount from '@/components/shared/SearchCount'
import { replayIsOn } from '@/data/replayConfig'
import { REPLAY_FIELDS, replaysForWindow } from '@/data/replays'
import { highlightsFor, parsePodQuery } from '@/utils/tableQuery'
import ReplayViewToggle from './ReplayViewToggle'
import SessionRows from './SessionRows'
import { sessionsText } from './replayText'
import '@/components/shared/filter-chips.css'

const PLACEHOLDER = 'Search user, page, device, browser or error ( eg. page:checkout AND error:503 )'

const FILTERS = [
  { id: 'errors', label: 'Has errors', title: 'Sessions with a JS error or failed call' },
  { id: 'mobile', label: 'Mobile', title: 'Sessions on a phone or tablet' },
]

// A keyboard shortcut is the page's only when focus is not somewhere that types.
const typing = el => !!el && (el.isContentEditable || ['TEXTAREA', 'SELECT', 'INPUT'].includes(el.tagName))

/**
 * The recorded sessions of the window, newest first: who, how long, and what
 * went wrong. It takes SessionReplay's props; the search, the two filters and
 * the sort are in the address (place.q, place.filter, place.sort, place.dir), so
 * a session closed returns to the list it was opened from.
 */
export default function SessionList({ appId, win, place, onPlace, placeHref, watched, agentConfig, onOpenSettingsTab }) {
  const { q, filter, sort, dir } = place
  const errors = filter.includes('errors')
  const mobile = filter.includes('mobile')
  const { rows, total, matching, on } = useMemo(
    () => replaysForWindow(win, appId, { errors, mobile, q }),
    [win, appId, errors, mobile, q],
  )
  const terms = useMemo(() => {
    const { ok, node } = parsePodQuery(q, REPLAY_FIELDS)
    return highlightsFor(ok ? node : null, REPLAY_FIELDS)
  }, [q])

  // onPlace is new whenever the address is, and the table's columns are made anew
  // with what they are handed.
  const latest = useRef({ onPlace, q })
  useEffect(() => { latest.current = { onPlace, q } })
  const open = useCallback(id => latest.current.onPlace({ session: id }), [])
  const hrefOf = useCallback(id => placeHref({ session: id }), [placeHref])
  const onSort = useCallback(order => latest.current.onPlace(order, { replace: true }), [])

  // The field owns its draft, so it starts again when the search changes from
  // outside it (Back): `fieldText` is what it last said.
  const [searchEpoch, setSearchEpoch] = useState(0)
  const fieldText = useRef(q)
  useEffect(() => {
    if (q === fieldText.current) return
    fieldText.current = q
    setSearchEpoch(n => n + 1)
  }, [q])
  const applySearch = useCallback((text) => {
    const next = String(text ?? '').trim()
    fieldText.current = next
    if (next !== latest.current.q) latest.current.onPlace({ q: next }, { replace: true })
  }, [])

  // / searches, as on Alerts and Monitors.
  const panelRef = useRef(null)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      const input = panelRef.current?.querySelector('.pod-search-wrap input')
      if (!input) return
      e.preventDefault()
      input.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const toggleFilter = id => onPlace({ filter: filter.includes(id) ? filter.filter(f => f !== id) : [...filter, id] }, { replace: true })
  const head = (
    <div className="panel-head-row">
      <div className="panel-head-left">
        Sessions
        {on && total > 0 && <span className="hint">{sessionsText(total)}</span>}
      </div>
      <div className="panel-head-right">
        {on && total > 0 && (
          <div className="rpl-filters" role="group" aria-label="Show only">
            {FILTERS.map(({ id, label, title }) => {
              const active = filter.includes(id)
              return (
                <button key={id} type="button" className={clsx('chip', active && 'is-on')} aria-pressed={active} title={title} onClick={() => toggleFilter(id)}>
                  {label}
                </button>
              )
            })}
          </div>
        )}
        {on && <ReplayViewToggle view="sessions" onPlace={onPlace} />}
      </div>
    </div>
  )

  if (!on) {
    // Saved to record, and nothing yet: the settings are for sessions still to come.
    const waiting = agentConfig != null && replayIsOn(agentConfig)
    return (
      <section className="panel" aria-label="Recorded sessions">
        <div className="panel-head is-divided">{head}</div>
        <EmptyState
          icon={waiting ? CirclePlay : VideoOff}
          title={waiting ? `No recorded sessions of ${appId} yet` : `Session replay is off for ${appId}`}
          description={waiting
            ? 'Session replay is on, for sessions that start after the app has loaded its new settings.'
            : 'Its sessions are not recorded, so there is nothing to play. Agent Configuration says how many to record, and what to hide in them.'}
          action={(
            <button type="button" className="hbtn small" onClick={() => onOpenSettingsTab?.('Agent Configuration')}>
              Open Agent Configuration
            </button>
          )}
        />
      </section>
    )
  }

  if (total === 0) {
    return (
      <section className="panel" aria-label="Recorded sessions">
        <div className="panel-head is-divided">{head}</div>
        <EmptyState icon={CirclePlay} title="No recorded sessions" description="No recorded session started in this time range." />
      </section>
    )
  }

  return (
    <section className="panel" ref={panelRef} aria-label="Recorded sessions">
      <div className="panel-head is-stacked">
        {head}
        <TableQuerySearch
          key={searchEpoch}
          defaultValue={q}
          fields={REPLAY_FIELDS}
          placeholder={PLACEHOLDER}
          onApply={applySearch}
          status={<SearchCount active={!!q || filter.length > 0} shown={matching} total={total} noun="sessions" />}
        />
      </div>
      <SessionRows
        rows={rows}
        hrefOf={hrefOf}
        onOpen={open}
        sort={sort}
        dir={dir}
        onSort={onSort}
        watched={watched}
        terms={terms}
        empty="No session matches this search. Clear it, or a filter, to see more."
      />
    </section>
  )
}
