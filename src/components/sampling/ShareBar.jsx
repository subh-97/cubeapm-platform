import { reasonMeta, reasonsIn } from './samplingText'

/**
 * What was kept, drawn to the scale of what was seen: the full width is every
 * request, the coloured start of it the traces kept, by reason, and the grey
 * the ones dropped. The page's strip and a table row's bar are both this, so
 * one is read by the other. Decoration: the figures stand beside it.
 */
export default function ShareBar({ result, className }) {
  return (
    <span className={`smp-bar${className ? ` ${className}` : ''}`} aria-hidden="true">
      {result.seen > 0 && reasonsIn(result).filter(r => result.reasons[r] > 0).map(r => (
        <span key={r} style={{ width: `${(100 * result.reasons[r]) / result.seen}%`, background: reasonMeta(r).color }} />
      ))}
    </span>
  )
}
