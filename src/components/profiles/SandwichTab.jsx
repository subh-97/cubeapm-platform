import { useMemo } from 'react'
import FilterSelect from '@/components/shared/FilterSelect'
import { FlameLegend } from '@/components/shared/FlameGraph'
import { calleesOf, callersOf } from '@/utils/flame'
import { shortName } from '@/utils/frames'
import { formatAmount, formatShare } from '@/utils/profileFormat'
import GroupBy from './GroupBy'
import ProfileFlame from './ProfileFlame'
import { legendFor, levelWord } from './flameLook'

const OFFERED = 5

const kindsIn = (node, into) => {
  into.add(node.category)
  node.children.forEach(c => kindsIn(c, into))
  return into
}

/**
 * The Sandwich tab (docs/profiles/DESIGN.md 3.5): one function in the middle,
 * who calls it above and what it calls below, over every place it is called
 * from. A click on a frame puts that function in the middle.
 */
export default function SandwichTab({ look }) {
  const { runtime, unit, state, tree, functions, of, onChange } = look

  // The short spellings, unless two functions share one.
  const spelled = useMemo(() => {
    const said = functions.map(f => shortName(f.name, runtime, state.group_by))
    const twice = new Set(said.filter((s, i) => said.indexOf(s) !== i))
    return new Map(functions.map((f, i) => [twice.has(said[i]) ? f.name : said[i], f.name]))
  }, [functions, runtime, state.group_by])
  const labelOf = name => [...spelled].find(([, full]) => full === name)?.[0] ?? name

  const picked = functions.find(f => f.name === state.focus) ?? null
  const callers = useMemo(() => state.focus && callersOf(tree, state.focus), [tree, state.focus])
  const callees = useMemo(() => state.focus && calleesOf(tree, state.focus), [tree, state.focus])
  // One set of words for the two graphs.
  const legend = useMemo(
    () => (callers && callees ? legendFor('library', kindsIn(callees, kindsIn(callers, new Set()))).legend : []),
    [callers, callees],
  )

  const pick = name => onChange({ focus: name }, 'push')
  const onPick = (node) => {
    if (node.name === state.focus) return false
    pick(node.name)
    return true
  }
  const common = { whole: tree.value, of, unit, runtime, level: state.group_by, onPick }

  return (
    <>
      <div className="prof-controls">
        <FilterSelect
          label={levelWord(runtime, state.group_by)}
          className="prof-select is-function"
          options={[...spelled.keys()]}
          value={state.focus ? labelOf(state.focus) : ''}
          placeholder="Pick one"
          onSelect={said => pick(spelled.get(said))}
        />
        <GroupBy look={look} />
      </div>
      {picked ? (
        <>
          <p className="prof-figure">
            {formatAmount(picked.total, unit)} in all, {formatShare(picked.total, tree.value)} {of}, {picked.self ? formatAmount(picked.self, unit) : 0} in the function itself
          </p>
          <section className="prof-half" aria-labelledby="prof-callers">
            <h3 id="prof-callers">Callers</h3>
            <p className="prof-caption">
              {callers.children.length ? 'Rows above are the functions that called it.' : 'Nothing calls it: the thread starts here.'}
            </p>
            {callers.children.length > 0 && <ProfileFlame tree={callers} label={`Callers of ${labelOf(picked.name)}`} byPath {...common} />}
          </section>
          <section className="prof-half" aria-labelledby="prof-callees">
            <h3 id="prof-callees">Callees</h3>
            <p className="prof-caption">
              {callees.children.length ? 'Rows below are the functions it called.' : 'It calls nothing else in this profile.'}
            </p>
            {callees.children.length > 0 && <ProfileFlame tree={callees} label={`Callees of ${labelOf(picked.name)}`} down {...common} />}
          </section>
          {callers.children.length + callees.children.length > 0 && <FlameLegend items={legend} />}
        </>
      ) : (
        <div className="prof-pick">
          <p>
            {state.focus && `${shortName(state.focus, runtime, state.group_by)} is not in what is shown. `}
            Pick a function to see who calls it and what it calls.
          </p>
          <div className="prof-pick-list">
            {functions.filter(f => f.self > 0).slice(0, OFFERED).map(f => (
              <button key={f.name} type="button" className="hbtn small" title={f.name} onClick={() => pick(f.name)}>
                {labelOf(f.name)} <span className="prof-none">{formatAmount(f.self, unit)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
