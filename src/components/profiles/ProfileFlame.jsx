import { useCallback, useMemo } from 'react'
import FlameGraph from '@/components/shared/FlameGraph'
import { ROOT } from '@/utils/flame'
import { categoryById, namesOf, shortName } from '@/utils/frames'
import { formatAmount, formatShare } from '@/utils/profileFormat'
import { HueSquare } from './ProfileCells'
import { inView, paintFor } from './flameLook'

/**
 * FlameGraph over one profile's functions: their spellings, their figures and
 * their colours. The Flame graph tab draws one, and the Sandwich two.
 *
 *   tree      what to draw: a profile, or the callers or callees of a function
 *   whole     the total its shares are of, `of` in words ('of the profile')
 *   unit, runtime, level
 *             how a figure and a name are written
 *   color, view, matches
 *             the colouring, the categories kept, the search's test
 *   byPath    a frame's width is what came through it (the Sandwich's callers),
 *             so it has no self to speak of
 *   The rest is FlameGraph's.
 */
export default function ProfileFlame({
  tree, whole, of = 'of the profile', unit, runtime, level = 'method', color = 'library', view = 'full', matches, byPath = false, ...graph
}) {
  const names = useCallback(node => (node.name === ROOT
    ? [`all ${formatAmount(node.value, unit)}`, ROOT]
    : namesOf(node.name, runtime, level)), [unit, runtime, level])

  const paint = useMemo(() => paintFor(color, whole), [color, whole])
  const dims = useCallback(node => !inView(view, node) || !!(matches && !matches(node)), [view, matches])

  const say = useCallback((node) => {
    const total = `${formatAmount(node.value, unit)}, ${formatShare(node.value, whole)} ${of}`
    if (node.name === ROOT) return `All of it, ${total}`
    const name = shortName(node.name, runtime, level)
    return byPath ? `${name}, ${total} by this path` : `${name}, total ${total}, self ${node.self ? formatAmount(node.self, unit) : 0}`
  }, [unit, whole, of, runtime, level, byPath])

  const tip = useCallback((node) => {
    const category = categoryById(node.category)
    const line = v => `${formatAmount(v, unit)}, ${formatShare(v, whole)}`
    return (
      <>
        <div className="fg-tip-name">{node.name === ROOT ? 'All of it' : node.name}</div>
        <div className="fg-tip-row"><span>{byPath ? 'By this path' : 'Total'}</span><span>{line(node.value)}</span></div>
        {!byPath && node.name !== ROOT && <div className="fg-tip-row"><span>Self</span><span>{line(node.self)}</span></div>}
        {of !== 'of the profile' && <div className="fg-tip-note">Shares are {of}.</div>}
        {category && <div className="fg-tip-kind"><HueSquare hue={category.hue} />{category.label}</div>}
      </>
    )
  }, [unit, whole, of, byPath])

  return (
    <FlameGraph
      tree={tree}
      namesOf={names}
      paint={paint}
      dims={dims}
      matches={matches ?? undefined}
      sayOf={say}
      tipOf={tip}
      {...graph}
    />
  )
}
