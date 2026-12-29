import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { monitorsTime } from '@/utils/monitorsUrl'
import { sameSearch } from '@/utils/searchParams'
import { rangeOfTime } from '@/utils/urlParams'

const bare = path => path.replace(/\/+$/, '')

/**
 * A Monitors page and its address (docs/monitors/DESIGN.md 4), as the Browser
 * page has it: a link's range is taken once, on arrival, and the query
 * string is corrected in place to `canonical`, the one spelling this page
 * writes, so production's links lose the keys no page here reads. Guarded by
 * `path`: on the way to another page the address is that page's.
 */
export function useMonitorsAddress({ path, canonical = '', setTimeRange }) {
  const location = useLocation()
  const navigate = useNavigate()
  const here = bare(location.pathname) === path

  const [arrivedAt] = useState(() => (here ? monitorsTime(location.search) : null))
  const taken = useRef(false)
  // Before paint, so the page never draws the wrong range first.
  useLayoutEffect(() => {
    if (taken.current) return
    taken.current = true
    if (arrivedAt) setTimeRange?.(rangeOfTime(arrivedAt))
  }, [arrivedAt, setTimeRange])

  useEffect(() => {
    if (!here || sameSearch(canonical, location.search)) return
    navigate(path + canonical, { replace: true, state: location.state })
  }, [here, path, canonical, location.search, location.state, navigate])
}
