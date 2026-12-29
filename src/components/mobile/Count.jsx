import { deltaChip } from '@/utils/errorsPage'
import '@/components/errors/errors.css'

/** A count with how it moved against the period before, in the Errors page's chip. */
export default function Count({ value, prev, prevText, noun }) {
  const delta = deltaChip(value, prev, prevText)
  return (
    <span className="mob-count">
      <span>{value.toLocaleString()}{noun && ` ${noun}`}</span>
      <span className="errp-delta" data-dir={delta.dir} title={delta.title}>{delta.label}</span>
    </span>
  )
}
