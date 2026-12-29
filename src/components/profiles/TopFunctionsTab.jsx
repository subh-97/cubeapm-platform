import { useCallback, useMemo, useRef } from 'react'
import AppLink from '@/components/shared/AppLink'
import SearchCount from '@/components/shared/SearchCount'
import { CellBar, SortableTable } from '@/components/shared/SortableTable'
import { categoryById, shortName } from '@/utils/frames'
import { formatAmount, formatShare, shortChange } from '@/utils/profileFormat'
import FrameSearch from './FrameSearch'
import GroupBy from './GroupBy'
import { HueSquare } from './ProfileCells'
import { levelWord } from './flameLook'

const SELF = {
  ns: 'time in the function itself',
  bytes: 'memory allocated by the function itself',
  count: 'the count in the function itself',
}

// Absent an hour earlier is larger than any multiple of something.
const ratio = (now, was) => (was > 0 ? now / was : now > 0 ? Infinity : 1)

/**
 * The Top functions tab (docs/profiles/DESIGN.md 3.4): the graph as a table,
 * every function by its own self. `before` is the same list an hour earlier, or
 * null when there is nothing to compare with.
 */
export default function TopFunctionsTab({ look, before, urlOf }) {
  const { profile, runtime, unit, state, tree, functions, search, onChange } = look
  const rows = useMemo(() => {
    const was = before && new Map(before.map(f => [f.name, f.self]))
    return functions.map(f => ({
      ...f,
      selfPct: tree.value ? f.self / tree.value : 0,
      totalPct: tree.value ? f.total / tree.value : 0,
      was: was?.get(f.name) ?? 0,
      ratio: was ? ratio(f.self, was.get(f.name) ?? 0) : 1,
      kind: categoryById(f.category)?.label ?? '',
    }))
  }, [functions, before, tree])
  const shown = search.names ? rows.filter(r => search.names.has(r.name)) : rows
  const onSearch = useCallback(function_search => onChange({ function_search }), [onChange])

  // Clear search goes with the message it is in, and the next thing is to search again.
  const searchBox = useRef(null)
  const clearSearch = () => {
    onSearch('')
    searchBox.current.querySelector('input').focus()
  }

  const open = name => onChange({ view: 'sandwich', focus: name }, 'push')
  const share = key => r => <CellBar fill={r[key] * 100}>{formatShare(r[key], 1)}</CellBar>
  const columns = [
    {
      key: 'name', label: levelWord(runtime, state.group_by), align: 'left', mono: true, clip: 520, title: r => r.name,
      render: r => (
        <AppLink className="prof-fn" href={urlOf({ view: 'sandwich', focus: r.name })} onOpen={() => open(r.name)}>
          {shortName(r.name, runtime, state.group_by)}
        </AppLink>
      ),
    },
    { key: 'self', label: 'Self', render: r => formatAmount(r.self, unit) },
    { key: 'selfPct', label: 'Self %', render: share('selfPct') },
    { key: 'total', label: 'Total', render: r => formatAmount(r.total, unit) },
    { key: 'totalPct', label: 'Total %', render: share('totalPct') },
    ...(before ? [{
      key: 'ratio', label: 'Self vs 1 hour earlier',
      render: r => (!r.self && !r.was ? <span className="prof-none">—</span>
        : <span title={`${formatAmount(r.was, unit)} an hour earlier`}>{r.was ? shortChange(r.self, r.was) : 'New'}</span>),
    }] : []),
    {
      key: 'kind', label: 'Category', align: 'left',
      render: r => <span className="prof-kind"><HueSquare hue={categoryById(r.category)?.hue ?? 0} />{r.kind}</span>,
    },
  ]

  return (
    <>
      <div className="prof-controls">
        <div ref={searchBox}>
          <FrameSearch value={state.function_search} onChange={onSearch} error={search.error} label="Search functions (regex)" />
          <SearchCount active={!!search.names} shown={shown.length} total={rows.length} noun="functions" />
        </div>
        <GroupBy look={look} />
      </div>
      <p className="prof-caption">
        Self is {SELF[unit]}. Total adds the functions it called.
      </p>
      <div className="panel prof-table">
        <SortableTable
          key={profile.id}
          columns={columns}
          rows={shown}
          rowKey={r => r.name}
          defaultSort="self"
          onRowClick={r => open(r.name)}
          empty={search.names ? (
            <>No functions match this search <button type="button" className="hbtn small" onClick={clearSearch}>Clear search</button></>
          ) : 'Nothing was recorded'}
        />
      </div>
    </>
  )
}
