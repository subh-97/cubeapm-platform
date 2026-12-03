import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import FacetGroup from '@/components/explorer/FacetGroup'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import { useRevealRows } from '@/hooks/useRevealRows'
import {
  ALERT_FILTERS, filterLabel, tagKeysOf, buildFilterValues,
  selectionFromUrl, selectionToPatch, hasSelection, toggleFilterValue, setTextFilter,
  clearSelection, filterRules, explainNoMatches,
  RULE_SEARCH_FIELDS, parseRuleSearch, searchFromUrl,
} from './rulesQuery'
import { listRules, rowStep, ruleDomId, ruleKey } from './rulesList'
import RuleRow from './RuleRow'
import RuleDetails from './RuleDetails'
import FacetToggle from './FacetToggle'
import FacetText from './FacetText'
import { RowsSkeleton, NoRules, NoMatches } from './ListStates'

/**
 * The rules list in the explorer frame Logs, Traces and Errors already teach
 * (D3): a filter rail, a search bar, and the results in one list in severity
 * order, the viewer's pinned rules at its head (`pinned`, a Set of ids as
 * text) and the paused ones folded at its end. The bar is the shared
 * TableQuerySearch, the same field as Home's services search (revised
 * 2026-12-02, at the user's request); the list is the rules the rail's
 * selection keeps that the search also matches. Both live in the URL (`url`,
 * through `onUrlChange`) so a link reproduces them; what is open and folded is
 * this page's own, and what is pinned the viewer's.
 */
export default function RulesTable({
  rules, url, onUrlChange, loading, expanded, onToggleRow, pinned = NO_PINS, nowSec, seriesFor, handlers, suggestions, onNewRule, onSuggest,
}) {
  const selection = useMemo(() => selectionFromUrl({ facets: url.facets }), [url.facets])
  const search = useMemo(() => searchFromUrl({ facets: url.facets, q: url.q }), [url.facets, url.q])
  const searchNode = useMemo(() => parseRuleSearch(search), [search])
  const tagKeys = useMemo(() => tagKeysOf(rules), [rules])
  const facetOptions = useMemo(() => buildFilterValues(rules, selection, tagKeys), [rules, selection, tagKeys])
  const filtered = useMemo(() => filterRules(rules, selection, searchNode), [rules, selection, searchNode])
  const list = useMemo(() => listRules(filtered, { pinned }), [filtered, pinned])

  // The row whose pin was just pressed, while focus stays with it (below).
  const [pinRow, setPinRow] = useState(null)

  // The rail controls edit the selection; each write serializes it back to the
  // URL with the search as it stands, so a rail tick never clears the bar.
  const patch = useCallback(next => onUrlChange(selectionToPatch(next, search)), [onUrlChange, search])
  // A ref to the live selection so several toggles fired in one synchronous go
  // accumulate — the rail's "Clear" clears a facet value by value, and each
  // write is a whole-URL replace, so without this only the last value would
  // survive (the shared FacetGroup assumes functional-update accumulation).
  const selRef = useRef(selection)
  selRef.current = selection
  const toggleValue = useCallback((key, value) => {
    const next = toggleFilterValue(selRef.current, key, value)
    selRef.current = next
    patch(next)
  }, [patch])
  const setToggle = useCallback((key, value) => {
    const next = { ...selection }
    if (value == null) delete next[key]
    else next[key] = new Set([value])
    patch(next)
  }, [patch, selection])
  const setText = useCallback((key, value) => patch(setTextFilter(selection, key, value)), [patch, selection])
  // The search field keeps its own text as it is typed. When the search
  // changes from outside it — Clear all, the empty state, a state count above
  // the list — it remounts on the new text (`fieldText` is what it last said).
  const [searchEpoch, setSearchEpoch] = useState(0)
  const fieldText = useRef(search)
  useEffect(() => {
    if (search === fieldText.current) return
    fieldText.current = search
    setSearchEpoch(n => n + 1)
  }, [search])
  const clearAll = useCallback(() => {
    onUrlChange(selectionToPatch(clearSelection(), ''))
  }, [onUrlChange])
  // The field applies its text as it is typed (and once on mount, with the
  // link's text): only a real change is written.
  const applySearch = useCallback(text => {
    const q = String(text ?? '').trim()
    fieldText.current = q
    if (q !== search) onUrlChange(selectionToPatch(selection, q))
  }, [onUrlChange, search, selection])

  // `rule_id` scrolls its rule into view, as production does: once per id,
  // once its row is in the page.
  const listRef = useRef(null)
  const scrolledTo = useRef(null)
  useEffect(() => {
    const id = url.ruleId
    if (!id || scrolledTo.current === id) return
    const el = listRef.current?.querySelector(`[data-rule-id="${CSS.escape(String(id))}"]`)
    if (!el) return
    scrolledTo.current = id
    el.scrollIntoView({ block: 'center' })
  }, [url.ruleId, list])

  // ↑ / ↓ (and Home / End) move between the rows' toggles (D17).
  const onRowKey = useCallback((e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const toggles = [...(listRef.current?.querySelectorAll('[data-row-toggle]') ?? [])]
    const to = rowStep(toggles.indexOf(e.currentTarget), toggles.length, e.key)
    if (to == null) return
    e.preventDefault()
    toggles[to].focus()
  }, [])

  // Where focus last was in the list. A row that leaves while it holds focus
  // (paused into the fold, deleted, filtered away) hands focus to the row that
  // took its place, else the one before it, else the fold, rather than
  // dropping it to the page (7c).
  const lastRow = useRef(null)
  const onListFocus = useCallback((e) => {
    const row = e.target.closest?.('[data-rule-id]')
    if (!row || !listRef.current) return
    lastRow.current = { id: row.dataset.ruleId, index: [...listRef.current.querySelectorAll('.rtab-rule')].indexOf(row) }
    // Focus on another row lets go of the row whose pin was pressed.
    setPinRow(cur => (cur && ruleKey(cur.id) !== row.dataset.ruleId ? null : cur))
  }, [])
  useEffect(() => {
    const last = lastRow.current
    const el = listRef.current
    if (!last || !el) return
    const active = document.activeElement
    if (active && active !== document.body) return
    if (el.querySelector(`[data-rule-id="${CSS.escape(last.id)}"]`)) return
    const rows = [...el.querySelectorAll('.rtab-rule [data-row-toggle]')]
    const target = rows[Math.min(last.index, rows.length - 1)]
    lastRow.current = null
    target?.focus()
  })

  // A pin moves its row (to the head of the list, or back to its place), and
  // the pin's button goes with it, keeping focus. `pinRow` is drawn wherever
  // it sorts (useRevealRows' keep), and followed again when its pin changes by
  // the toast's Undo or ⌘Z. From the keyboard the page follows the row; from a
  // pointer it stays where the reader is (the browser's scroll anchoring would
  // carry it to the row's new place), and the toast says where the row went.
  const anchor = useRef(null)
  const rowHandlers = useMemo(() => ({
    ...handlers,
    onTogglePin: (view, e) => {
      const keyboard = !e?.detail
      const scroller = listRef.current?.closest('.rtab')
      anchor.current = keyboard || !scroller ? null : { scroller, top: scroller.scrollTop }
      setPinRow({ id: view.id, keyboard })
      handlers.onTogglePin?.(view)
    },
  }), [handlers])
  useLayoutEffect(() => {
    const a = anchor.current
    if (!a) return
    anchor.current = null
    if (a.scroller.scrollTop !== a.top) a.scroller.scrollTop = a.top
  })
  useEffect(() => {
    if (!pinRow) return
    const pin = listRef.current?.querySelector(`[data-rule-id="${CSS.escape(String(pinRow.id))}"] .rtab-pin`)
    if (!pin) return
    // Focus that went elsewhere (to the toast's Undo, say) stays there.
    const active = document.activeElement
    if (active !== pin && active && active !== document.body) return
    if (active !== pin) pin.focus({ preventScroll: true })
    if (pinRow.keyboard) pin.closest('.rtab-rule')?.scrollIntoView({ block: 'nearest' })
  }, [pinned, pinRow])

  const anyFilter = hasSelection(selection) || !!search

  // Twenty rules draw, then twenty more as the list's end scrolls near
  // (useRevealRows); the rule a link names, and the one whose pin was just
  // pressed, are drawn wherever they sit. Only a new search or facet starts
  // again at twenty: a rule deleted keeps what is drawn.
  const indexOf = id => (id == null ? -1 : list.rules.findIndex(v => ruleKey(v.id) === ruleKey(id)))
  const keep = Math.max(url.ruleId ? indexOf(url.ruleId) : -1, indexOf(pinRow?.id))
  const { rows: drawnRules, sentinel } = useRevealRows(list.rules, keep, `${search}\n${JSON.stringify(url.facets ?? {})}`)

  let body
  if (loading) body = <RowsSkeleton />
  else if (rules.length === 0) body = <NoRules suggestions={suggestions} onNewRule={onNewRule} onSuggest={onSuggest} />
  else if (filtered.length === 0) body = <NoMatches explanation={explainNoMatches(rules, selection, search)} onClear={clearAll} />
  else {
    body = (
      <div ref={listRef} className="rtab-rules" onFocus={onListFocus}>
        {drawnRules.map((view, i) => {
          const open = expanded.has(ruleKey(view.id))
          const domId = ruleDomId('rtab-rule', view.id)
          const panelId = `${domId}-details`
          return (
            <Fragment key={view.id}>
              <RuleRow
                view={view}
                domId={domId}
                panelId={panelId}
                open={open}
                pinned={i < list.pinnedCount}
                onToggle={onToggleRow}
                onRowKey={onRowKey}
                nowSec={nowSec}
                seriesFor={seriesFor}
                handlers={rowHandlers}
              />
              {open && <RuleDetails view={view} panelId={panelId} nowSec={nowSec} seriesFor={seriesFor} handlers={handlers} />}
            </Fragment>
          )
        })}
        {sentinel}
      </div>
    )
  }

  return (
    <div className="rtab-frame">
      <div className="logs-filters" role="region" aria-label="Filters">
        <div className="logs-filters-head">
          <span>Filters</span>
          {anyFilter && <button type="button" className="logs-filters-clear" onClick={clearAll}>Clear all</button>}
        </div>
        <div className="logs-filters-scroll">
          {ALERT_FILTERS.map((f) => {
            if (f.control === 'enum') {
              return (
                <FacetGroup
                  key={f.key}
                  title={f.label}
                  options={facetOptions[f.key] ?? EMPTY_OPTS}
                  selected={selection[f.key] ?? EMPTY}
                  onToggle={(_, v) => toggleValue(f.key, v)}
                  renderLabel={v => filterLabel(f.key, v)}
                />
              )
            }
            if (f.control === 'toggle') {
              return (
                <FacetToggle key={f.key} title={f.label} values={facetOptions[f.key] ?? EMPTY_OPTS} selected={selection[f.key] ?? EMPTY} onSet={v => setToggle(f.key, v)} renderLabel={v => filterLabel(f.key, v)} />
              )
            }
            if (f.control === 'text') {
              return (
                <FacetText key={f.key} title={f.label} placeholder={f.placeholder} value={[...(selection[f.key] ?? EMPTY)][0] ?? ''} onChange={v => setText(f.key, v)} />
              )
            }
            if (f.control === 'tag') {
              return tagKeys.map(k => (
                <FacetGroup
                  key={`tag.${k}`}
                  title={k}
                  options={facetOptions[`tag.${k}`] ?? EMPTY_OPTS}
                  selected={selection[`tag.${k}`] ?? EMPTY}
                  onToggle={(_, v) => toggleValue(`tag.${k}`, v)}
                />
              ))
            }
            return null
          })}
        </div>
      </div>

      <div className="rtab-main">
        {/* Home's services search, field for field: the shared table search
            with the rules' fields, its count under it while anything filters. */}
        <div className="rtab-toolbar">
          <TableQuerySearch
            key={searchEpoch}
            defaultValue={search}
            fields={RULE_SEARCH_FIELDS}
            onApply={applySearch}
            status={<SearchCount active={anyFilter} shown={filtered.length} total={rules.length} noun="rules" />}
          />
        </div>
        {body}
      </div>
    </div>
  )
}

const EMPTY = new Set()
const NO_PINS = new Set()
const EMPTY_OPTS = []
