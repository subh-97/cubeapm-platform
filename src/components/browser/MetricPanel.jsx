import CardMenu from '@/components/CardMenu'
import SearchCount from '@/components/shared/SearchCount'
import SearchGlyph from '@/components/shared/SearchGlyph'
import ViewToggle from '@/components/shared/ViewToggle'
import './browser-metrics.css'

/**
 * The one panel under a Browser metric tab's summary cards: its routes, calls
 * or pages as three charts or as a table, whichever the Table | Graph switch in
 * its head says.
 *
 * It is the service page's RED panel (RedTab) as markup, so the two read as one
 * product: the switch on the left of the head, a column-aware ⋮ menu on the
 * right in table view only (the charts carry a menu each), and in table view a
 * search row under the head. The search is the tab's, because the tab filters
 * the rows it hands the table; graph view has a search in every legend instead.
 *
 *   title         what the ⋮ menu names the table ('Page Views')
 *   menuColumns   the table's figure columns, for the menu's per-column items
 *   view, onView  'graph' | 'table', owned by the page's URL (`view=`), so the
 *                 choice carries from one metric tab to the next
 *   noun          what a row is ('routes'), for the search's wording
 *   search, onSearch   the table search
 *   searchPlaceholder  its prompt, where it looks in more than the rows' names
 *                 ('Search locations or exceptions…'); 'Search <noun>…' by default
 *   shown, total  the rows the search kept and the rows it searched, for the
 *                 "12 of 14 routes" under the field while something is typed
 *   graph, table  the two bodies; only the one in view is mounted. A list with
 *                 no chart of its own leaves `graph` out: the head then names it
 *                 with `title` where the switch would be, and it is always the
 *                 table, whatever `view` says
 */
export default function MetricPanel({ title, menuColumns, view, onView, noun, search, onSearch, searchPlaceholder = `Search ${noun}…`, shown, total, graph, table }) {
  const hasGraph = graph !== undefined
  const isGraph = hasGraph && view !== 'table'
  return (
    <div className="panel">
      <div className="panel-head is-divided red-table-head">
        <div className="panel-head-left red-head-left">
          {hasGraph
            ? <ViewToggle view={isGraph ? 'graph' : 'table'} setView={onView} ariaLabel={`Show ${noun} as`} />
            : title}
        </div>
        {!isGraph && <CardMenu kind="table" title={title} columns={menuColumns} />}
      </div>
      {!isGraph && (
        <div className="red-table-search-row">
          <div className="search-with-icon">
            <SearchGlyph />
            <input
              type="search"
              className="red-table-search"
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder.replace(/…$/, '')}
              value={search}
              onChange={e => onSearch(e.target.value)}
            />
          </div>
          <SearchCount active={!!search.trim()} shown={shown} total={total} noun={noun} />
        </div>
      )}
      {isGraph ? graph : table}
    </div>
  )
}
