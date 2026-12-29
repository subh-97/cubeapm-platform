import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { KEPT_DAYS, KEPT_FROM_MS, fillTraceIds } from '@/data/profiles'
import { BASE_TIME, resolveWindow } from '@/data/timeWindow'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import { formatMoment } from '@/utils/profileFormat'
import { parseProfilesSearch, profilesSearch } from '@/utils/profilesUrl'
import { PROFILES_SOURCE, asksPartOfTrace, fromTableSort, toTableSort } from '@/utils/profilesSource'
import { profileUrl, routeUrl } from '@/utils/route'
import { sameSearch } from '@/utils/searchParams'
import { rangeOfTime } from '@/utils/urlParams'
import TracesView from '@/pages/TracesView'
import '@/components/profiles/profiles.css'

const LIST_PATH = routeUrl({ view: 'profiles' })
const isList = pathname => pathname.replace(/\/$/, '') === LIST_PATH

// How long at a time to work out trace ids, so a frame is never held up by it.
const SLICE_MS = 5

/**
 * Profiles, the list (docs/profiles/DESIGN.md 3.1): the span explorer over one
 * row per profile.
 *
 * The address is the page's only state: the rail's ticks and the bar's query are
 * one `query` in production's language, and the sort is `sort`. The explorer
 * keeps its own copy while it is open and says when it changes; an address that
 * changed any other way (Back, a link) opens it again on what that says.
 *
 *   goHome       opens Home, for the crumb
 *   timeRange, setTimeRange
 *                the app's range
 *   setToast     App's toast
 *   onOpenLink   App's openLink
 *   onOpenTrace  App's openTraceFrom(id, origin)
 */
export default function ProfilesView({ goHome, timeRange, setTimeRange, setToast, onOpenLink, onOpenTrace }) {
  const location = useLocation()
  const navigate = useNavigate()
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])

  const [opened, setOpened] = useState(() => ({ n: 0, ...parseProfilesSearch(location.search) }))
  // The search the explorer is showing, as this page last wrote it.
  const shown = useRef(null)
  const arrived = useRef(false)
  const write = useCallback((search) => {
    shown.current = search
    if (!isList(window.location.pathname) || sameSearch(search, window.location.search)) return
    navigate(LIST_PATH + search, { replace: true })
  }, [navigate])

  useEffect(() => {
    const first = !arrived.current
    arrived.current = true
    if (shown.current !== null && sameSearch(shown.current, location.search)) return
    if (!isList(location.pathname)) return
    const asked = parseProfilesSearch(location.search)
    if (!first) setOpened(({ n }) => ({ n: n + 1, ...asked }))
    if (asked.time) setTimeRange(rangeOfTime(asked.time))
    if (asked.error) setToast?.('This link\'s search could not be read, so it was left out.')
    // The explorer opened just before this and has already written what it could
    // use, where that is less than was asked: a sort by total over mixed types.
    if (!first || shown.current === null) write(profilesSearch(asked))
  }, [location.pathname, location.search, setTimeRange, setToast, write])

  const onApplied = useCallback(({ filters, chips, sort }) => {
    write(profilesSearch({ filters, chips, sort: fromTableSort(sort) }))
  }, [write])

  // Every trace of the range, a little at a time once the list is drawn, so that
  // the CSV has them all when it is asked for.
  useEffect(() => {
    const steps = fillTraceIds(win)
    let frame = requestAnimationFrame(function slice() {
      const until = performance.now() + SLICE_MS
      while (performance.now() < until) if (steps.next().done) return
      frame = requestAnimationFrame(slice)
    })
    return () => cancelAnimationFrame(frame)
  }, [win])

  // Read from the address, which is what the results answer, so that it is said
  // of a typed query and of a link's alike.
  const partOfTrace = useMemo(() => asksPartOfTrace(parseProfilesSearch(location.search).chips), [location.search])

  // The empty state's button goes with it, and the results' first control is next.
  useKeepFocus(() => document.querySelector('.logs-stream-head button'))

  const here = useCallback(() => LIST_PATH + (shown.current ?? ''), [])
  const openTrace = useCallback((id) => {
    onOpenTrace(id, { view: 'profiles', label: 'Profiles', url: here() })
  }, [onOpenTrace, here])
  // The profile's Profiles crumb leads back to the list as it was left.
  const openRow = useCallback((row) => {
    navigate(profileUrl(row.id), { state: { list: shown.current ?? '' } })
  }, [navigate])

  return (
    <TracesView
      key={opened.n}
      source={PROFILES_SOURCE}
      goHome={goHome}
      timeRange={timeRange}
      setTimeRange={setTimeRange}
      setToast={setToast}
      onOpenLink={onOpenLink}
      onOpenTrace={openTrace}
      onOpenRow={openRow}
      onApplied={onApplied}
      initial={{ filters: opened.filters, chips: opened.chips, sort: toTableSort(opened.sort) }}
      notice={<>
        {partOfTrace && <p className="prof-kept" role="status">Paste a whole trace ID to find its profiles. Part of one finds nothing here.</p>}
        {win.start * 1000 < KEPT_FROM_MS && win.end * 1000 > KEPT_FROM_MS && (
          <p className="prof-kept">Profiles are kept for {KEPT_DAYS} days, so there are none before {formatMoment(KEPT_FROM_MS, BASE_TIME.getTime())}.</p>
        )}
      </>}
    />
  )
}
