import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { zoomRange } from '@/utils/timeRange'
import { MIN_FOCUS_MS } from '@/components/charts/useTimeFocus'
import { rulePath } from './adapters'

/**
 * Opening a rule's page, as a row or a timeline bar does. From a bar it also
 * focuses the range on that bar, and names the alert (alert_id) the bar is
 * about (D4). Without `setTimeRange` there is no focusing, only the page. The
 * rule's page is told where it was opened from, so deleting the rule can go
 * back there.
 */
export function useOpenRule(setTimeRange, nowSec) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const from = pathname + search
  return useCallback((id, focus) => {
    if (focus && setTimeRange && Number.isFinite(focus.start) && Number.isFinite(focus.end)) {
      const next = zoomRange(focus.start * 1000, focus.end * 1000, {
        snapMs: 60000, minSpanMs: MIN_FOCUS_MS, notAfterMs: nowSec * 1000,
      })
      if (next) setTimeRange(next)
    }
    navigate(`${rulePath(id)}${focus?.alertId ? `?alert_id=${encodeURIComponent(focus.alertId)}` : ''}`, { state: { from } })
  }, [navigate, from, setTimeRange, nowSec])
}
