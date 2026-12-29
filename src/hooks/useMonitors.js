import { useMemo } from 'react'
import { useAlerts } from '@/hooks/useAlerts'
import { checkSpan } from '@/data/monitors'
import { monitorRows } from '@/utils/monitors/model'

/**
 * The Monitors pages' data over a range (docs/monitors/DESIGN.md 5.6):
 *
 *   { rows, byId(id), span, actions, refresh, updatedAt, stale }
 *
 * The monitors and the rules that watch them live in the alerts store, so an
 * edit on either side is on both pages at once. A row's state and its rules are
 * now's; its figures and strip are the range's, `span`. `byId` takes an id as
 * an address writes it and answers null for one that names no monitor.
 */
export function useMonitors(timeRange) {
  const { monitors, rules, actions, refresh, updatedAt, stale } = useAlerts()
  const span = useMemo(() => checkSpan(timeRange), [timeRange])
  const rows = useMemo(() => monitorRows(monitors, rules, span), [monitors, rules, span])
  return useMemo(() => ({
    rows, span, actions, refresh, updatedAt, stale,
    byId: id => rows.find(r => String(r.id) === String(id)) ?? null,
  }), [rows, span, actions, refresh, updatedAt, stale])
}
