import { useCallback, useMemo } from 'react'
import FlameGraph from '@/components/shared/FlameGraph'
import { ROOT, findFrame, frameId } from '@/utils/flame'
import { namesOf, shortName } from '@/utils/frames'
import { formatAmount } from '@/utils/profileFormat'
import ZoomBar from './ZoomBar'
import { frameDifference, sayDifference } from './diffText'
import { DIFF_LEGEND, diffPaintFor } from './flameLook'

const byName = level => (node, runtime) => (node.name === ROOT ? [ROOT] : namesOf(node.name, runtime, level))

/**
 * Two profiles laid over each other as one flame graph (docs/profiles/DESIGN.md
 * D16): a frame's colour is which way it went and its strength how much of the
 * total that is.
 */
export default function DiffGraph({ merged, whole, unit, runtime, level, label, zoom, onZoom, onLeave, matches }) {
  const zoomed = useMemo(() => findFrame(merged, zoom), [merged, zoom])
  const paint = useMemo(() => diffPaintFor(whole), [whole])
  const names = useCallback(node => byName(level)(node, runtime), [level, runtime])
  const spell = useCallback(node => (node.name === ROOT ? 'All of it' : shortName(node.name, runtime, level)), [runtime, level])
  const dims = useCallback(node => !!(matches && !matches(node)), [matches])
  const say = useCallback(node => sayDifference(spell(node), node, whole, unit), [spell, whole, unit])
  const tip = useCallback(node => (
    <>
      <div className="fg-tip-name">{node.name === ROOT ? 'All of it' : node.name}</div>
      <div className="fg-tip-row"><span>Baseline</span><span>{formatAmount(node.baseline, unit)}</span></div>
      <div className="fg-tip-row"><span>Compared</span><span>{formatAmount(node.head, unit)}</span></div>
      <div className="fg-tip-row"><span>Change</span><span>{frameDifference(node, whole, unit)}</span></div>
    </>
  ), [whole, unit])

  return (
    <>
      <div className="prof-graph-head">
        {zoomed ? (
          <ZoomBar
            name={spell(zoomed.node)}
            title={zoomed.node.name}
            detail={`${formatAmount(zoomed.node.baseline, unit)} in baseline, ${formatAmount(zoomed.node.head, unit)} in compared. ${frameDifference(zoomed.node, whole, unit)}`}
            onOut={() => onLeave(frameId(zoomed.path.slice(1).map(n => n.name)))}
            onReset={() => onLeave('')}
          />
        ) : (
          <p className="prof-caption">A frame is as wide as the larger of its two sides. Rows above a frame are the functions it called.</p>
        )}
      </div>
      <FlameGraph
        tree={merged}
        label={label}
        zoom={zoom}
        onZoom={onZoom}
        namesOf={names}
        paint={paint}
        dims={dims}
        matches={matches ?? undefined}
        sayOf={say}
        tipOf={tip}
        {...DIFF_LEGEND}
      />
    </>
  )
}
