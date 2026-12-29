import SummaryCard from '@/components/browser/SummaryCard'
import { mobileSummaryForWindow } from '@/data/mobile'
import { FIGURES } from './figures'
import { JUDGED, ratingFor } from './mobileLabels'

/**
 * One figure of the page's phones over its window, as a card.
 *
 *   figure   a key of FIGURES
 *   page     the page's own: window, phones, comparison (MobileView)
 *   at       a picked row it is cut down to (mobileSummaryForWindow)
 *   title    in place of the figure's usual name
 *   note(s)  a muted line under it, off the same summary
 *   link     whether its name opens the tab that is about it
 */
export default function FigureCard({ figure, page, at = null, title, note, link = false }) {
  const { title: usual, info, tab, plot, ...draw } = FIGURES[figure]
  const read = (w) => {
    const s = mobileSummaryForWindow(w, page.scope, at)
    return s && !s.empty ? s : null
  }
  const lineOf = (s) => {
    const line = s?.series[figure] ?? []
    return plot ? line.map(p => (p.value == null ? p : { ...p, value: plot(p.value) })) : line
  }
  const s = read(page.win)
  const value = s?.[figure] ?? null
  const to = link && tab ? page.onTab(tab) : null
  return (
    <SummaryCard
      title={title ?? usual}
      info={typeof info === 'function' ? info(s) : info}
      value={value}
      prev={s?.prev[figure] ?? null}
      prevText={page.prevText}
      series={lineOf(s)}
      forWindow={(w) => { const o = read(w); return { value: o?.[figure] ?? null, series: lineOf(o) } }}
      rating={Object.hasOwn(JUDGED, figure) ? ratingFor(figure, value) : null}
      link={to && { href: page.hrefOf(to), onClick: () => page.go(to), title: `Open ${page.tabLabel(tab)}` }}
      note={note ? note(s) : undefined}
      syncId={page.syncId}
      win={page.win}
      onFocus={page.onFocus}
      {...draw}
    />
  )
}
