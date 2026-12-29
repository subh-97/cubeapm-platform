import { statusColor } from '@/utils/status'
import { useStripFocus } from '@/hooks/useStripFocus'

// Mirrors `.health-strip { gap }` in index.css. The focus band is laid over the
// blocks rather than drawn inside them (a healthy block renders at half
// opacity, which would fade anything nested in it), so it has to position
// itself the way the flex row does.
const GAP_PX = 2

// How much of a partly failed block its cap takes at the least. In proportion,
// a one-minute failure in an eight-hour block is a cap thinner than a pixel, and
// the block reads as healthy; the hover text has the minutes.
const CAP_MIN = 1 / 3

/** Where a band covering blocks `from`..`to` (inclusive) sits across a strip. */
function focusBandStyle(from, to, blocks) {
  const unit = `((100% - ${(blocks - 1) * GAP_PX}px) / ${blocks})`
  const count = to - from + 1
  return {
    left: `calc(${unit} * ${from} + ${from * GAP_PX}px)`,
    width: `calc(${unit} * ${count} + ${(count - 1) * GAP_PX}px)`,
  }
}

function blockStyle({ status, bad = 1, quiet }, height) {
  const size = height == null ? null : { height }
  if (status !== 'healthy' && bad > 0 && bad < 1) {
    // One gradient, so the block keeps its rounded corners: the status from the
    // top, then the healthy colour at the half strength a healthy block has.
    // Mixed rather than faded, since opacity would fade the cap with it.
    const cap = `${+(Math.max(bad, CAP_MIN) * 100).toFixed(2)}%`
    const rest = `color-mix(in srgb, ${statusColor('healthy')} 50%, transparent)`
    return { background: `linear-gradient(to bottom, ${statusColor(status)} ${cap}, ${rest} ${cap})`, ...size }
  }
  return { background: statusColor(status), opacity: quiet || status === 'healthy' ? 0.5 : 1, ...size }
}

/**
 * How something was, over time, as a row of blocks: Home's health history, and
 * a monitor's checks. Oldest on the left; a block says its state in colour and
 * the rest in its hover text.
 *
 *   blocks    [{ status, bad?, quiet?, title }]. `status` is one of utils/status's;
 *             `bad` is the share of the block that failed, 1 when left out. A
 *             block that failed for part of its time is healthy with a cap of
 *             its status from the top, as tall as the share but never less than
 *             a third, so a short failure stays visible. `quiet` draws a block
 *             at a healthy one's strength: at full strength the neutral is the
 *             darkest thing on a light page, and a stretch nobody checked would
 *             shout over a failure
 *   count     how many blocks (`blocks.length` when left out)
 *   spanAt(i) block i's `{ from, to }` in ms, and
 *   onPick({ from, to })
 *             what a drag across the strip does with the span it covered
 *             (useStripFocus). Without `onPick` there is no drag and no
 *             crosshair
 *   focus     a useStripFocus the caller already has, for strips that share one
 *             drag (Home's rows are the same instants), in place of the two
 *             above
 *   label     what the strip says as a whole, to a screen reader: it is then
 *             one image, not a row of nameless blocks
 *   height    the blocks' height in px (24, from the stylesheet)
 */
export default function HealthStrip({ blocks, count = blocks.length, spanAt, onPick, focus, label, height }) {
  const own = useStripFocus({ count, spanAt, onFocus: focus ? undefined : onPick })
  const { sel, blockProps } = focus ?? own
  const still = !focus && !onPick
  return (
    <div
      className={`health-strip${sel ? ' is-focusing' : ''}${still ? ' is-still' : ''}`}
      role={label ? 'img' : undefined}
      aria-label={label}
    >
      {blocks.map((b, i) => (
        <div
          key={i}
          className="health-block"
          style={blockStyle(b, height)}
          title={b.title}
          {...blockProps(i)}
        />
      ))}
      {/* Drawn over the blocks, and transparent to the pointer, so the
          block underneath still reports the drag passing across it. */}
      {sel && <div className="health-focus-band" style={focusBandStyle(sel.from, sel.to, count)} />}
    </div>
  )
}
