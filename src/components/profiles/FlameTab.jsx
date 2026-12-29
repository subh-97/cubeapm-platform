import { useCallback, useMemo } from 'react'
import FacetGroup from '@/components/explorer/FacetGroup'
import EmptyState from '@/components/shared/EmptyState'
import { allocatedTypes } from '@/data/profiles'
import { findFrame, frameId, namesInPattern, patternFor } from '@/utils/flame'
import { shortName } from '@/utils/frames'
import { formatAmount, formatShare } from '@/utils/profileFormat'
import { NO_ENDPOINT } from '@/utils/profilesUrl'
import FrameSearch from './FrameSearch'
import GroupBy from './GroupBy'
import PickSelect from './PickSelect'
import ProfileFlame from './ProfileFlame'
import ZoomBar from './ZoomBar'
import { COLOR_OPTIONS, VIEW_OPTIONS, legendFor, levelWord } from './flameLook'
import { useGraphFocus } from './useGraphFocus'

// The list beside the graph is for finding the few that matter; the Top
// functions tab has them all.
const LISTED = 100

const toggled = (list, value) => (list.includes(value) ? list.filter(v => v !== value) : [...list, value])
const plural = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 'es'}`
// The rail's heading: Functions, Classes, Packages.
const several = word => `${word}${word.endsWith('s') ? 'es' : 's'}`

/**
 * The Flame graph tab (docs/profiles/DESIGN.md 3.3). `look` is what the page
 * worked out for its tabs: { profile, runtime, unit, measure, state, tree,
 * functions, search, endpoints, of, onChange(change, how) }.
 */
export default function FlameTab({ look, onCopy }) {
  const { profile, runtime, unit, measure, state, tree, functions, search, of, onChange } = look
  const zoomed = useMemo(() => findFrame(tree, state.zoom), [tree, state.zoom])
  const present = useMemo(() => new Set(functions.map(f => f.category)), [functions])
  const zoomTo = useCallback(zoom => onChange({ zoom }, 'push'), [onChange])
  const [graph, focusGraph] = useGraphFocus()
  // All the way out the bar goes, and the focus with it.
  const leave = (to) => { zoomTo(to); if (!to) focusGraph() }
  const onSearch = useCallback(function_search => onChange({ function_search }), [onChange])

  return (
    <>
      <div className="prof-controls">
        <FrameSearch
          value={state.function_search}
          onChange={onSearch}
          error={search.error}
          found={search.names && (search.names.size ? plural(search.names.size, 'match') : 'No match')}
        />
        <PickSelect label="View" options={VIEW_OPTIONS} value={state.flame_view} onPick={flame_view => onChange({ flame_view })} />
        <PickSelect label="Color by" options={COLOR_OPTIONS} value={state.flame_color} onPick={flame_color => onChange({ flame_color })} />
        <GroupBy look={look} />
      </div>
      <div className="prof-flame">
        <FlameSide look={look} />
        <div className="prof-graph" ref={graph}>
          {tree.value > 0 ? (
            <>
              <div className="prof-graph-head">
                {zoomed ? (
                  <ZoomBar
                    name={shortName(zoomed.node.name, runtime, state.group_by)}
                    title={zoomed.node.name}
                    detail={`${formatAmount(zoomed.node.value, unit)}, ${formatShare(zoomed.node.value, tree.value)} ${of}`}
                    onOut={() => leave(frameId(zoomed.path.slice(1).map(n => n.name)))}
                    onReset={() => leave('')}
                  >
                    <button type="button" className="hbtn small" onClick={() => onChange({ view: 'sandwich', focus: zoomed.node.name }, 'push')}>Callers and callees</button>
                    <button type="button" className="hbtn small" onClick={() => onCopy(zoomed.node.name, 'Function name copied')}>Copy name</button>
                  </ZoomBar>
                ) : (
                  <p className="prof-caption">
                    {measure}, total {formatAmount(tree.value, unit)}. Wider is more. Rows above a frame are the functions it called.
                  </p>
                )}
              </div>
              <ProfileFlame
                tree={tree}
                whole={tree.value}
                of={of}
                label={`${measure} of ${profile.service} by function`}
                zoom={state.zoom}
                onZoom={zoomTo}
                unit={unit}
                runtime={runtime}
                level={state.group_by}
                color={state.flame_color}
                view={state.flame_view}
                matches={search.matches}
                {...legendFor(state.flame_color, present)}
              />
            </>
          ) : <EmptyState title="Nothing was recorded" description="This profile holds no samples of this type." />}
        </div>
      </div>
    </>
  )
}

/** What the profile is made of, beside its graph: endpoints, allocated types, functions. */
function FlameSide({ look }) {
  const { profile, runtime, unit, state, tree, functions, endpoints, onChange } = look
  const types = useMemo(() => allocatedTypes(profile, state.sample_type).map(t => ({ value: t.value, count: t.total })), [profile, state.sample_type])
  const listed = useMemo(
    () => functions.filter(f => f.self > 0).slice(0, LISTED).map(f => ({ value: f.name, count: f.self })),
    [functions],
  )
  const ticked = useMemo(
    () => new Set(namesInPattern(state.function_search, functions.map(f => f.name))),
    [state.function_search, functions],
  )
  const amount = v => formatAmount(v, unit)
  if (!listed.length && !endpoints) return null

  // Clear unticks them one after another, so each starts from what the last left.
  const onEndpoint = (_title, value) => onChange(s => ({ endpoint: toggled(s.endpoint, value) }))
  const onFunction = (_title, name) => onChange(s => ({
    function_search: patternFor(toggled(namesInPattern(s.function_search, functions.map(f => f.name)), name)),
  }))

  return (
    // What is being searched for or shared changes with the capture; what is
    // typed in these lists is of this one, so they start over with it.
    <aside className="prof-side" aria-label="What the profile is made of" key={profile.id}>
      {endpoints && (
        <FacetGroup
          title="Endpoints"
          options={endpoints.map(e => ({ value: e.value, count: e.total }))}
          selected={new Set(state.endpoint)}
          onToggle={onEndpoint}
          renderLabel={v => (v === NO_ENDPOINT ? 'Outside a request' : v)}
          formatCount={amount}
        />
      )}
      {!endpoints && profile.source === 'opentelemetry' && <p className="prof-side-note">No endpoints: this source does not send them.</p>}
      {types.length > 0 && <FacetGroup title="Allocated types" options={types} readOnly formatCount={amount} />}
      {tree.value > 0 && listed.length > 0 && (
        <FacetGroup
          title={several(levelWord(runtime, state.group_by))}
          options={listed}
          selected={ticked}
          onToggle={onFunction}
          renderLabel={v => shortName(v, runtime, state.group_by)}
          formatCount={amount}
        />
      )}
    </aside>
  )
}
