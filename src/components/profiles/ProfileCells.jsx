import { ExternalLink } from 'lucide-react'
import AppLink from '@/components/shared/AppLink'
import { PROFILE_TYPES } from '@/data/profiles'
import { browserColor } from '@/utils/chartPalette'
import { formatAmount, shortChange } from '@/utils/profileFormat'
import { traceUrl } from '@/utils/route'

/** The square of a kind's colour: a profile type's, a category's. */
export function HueSquare({ hue }) {
  return <span className="prof-hue" style={{ background: browserColor(hue) }} aria-hidden="true" />
}

/** A profile type as the query language spells it, beside its colour. */
export function TypeCell({ row }) {
  const type = row.tags['profile.type']
  return <><HueSquare hue={PROFILE_TYPES[type].hue} />{type}</>
}

/** The profile's own total, in its unit. */
export const TotalCell = ({ row }) => (
  <span className="prof-total">{formatAmount(row.tags['profile.value'], row.tags['profile.unit'])}</span>
)

/** The total against the capture an hour earlier. Never coloured: more is not always worse. */
export function ChangeCell({ row }) {
  const { change } = row.tags
  return change == null ? <span className="prof-none">No profile then</span> : shortChange(change, 1)
}

/** The slow request the profile holds. Worked out as it is drawn, so only for the rows on screen. */
export function TraceCell({ row, onShowTrace }) {
  const id = row.tags.trace_id
  if (!id) return <span className="span-empty">—</span>
  return (
    <AppLink className="span-trace-link" data-link="trace" href={traceUrl(id)} title={`Open trace ${id}`} onOpen={() => onShowTrace(row, id)}>
      <span className="span-trace-id">{id}</span>
      <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
    </AppLink>
  )
}
