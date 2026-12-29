import { mobileSummaryForWindow } from '@/data/mobile'
import FigureCard from './FigureCard'

// Three questions, then what they are counted out of: is it breaking, is it
// slow, is anyone using it.
const ROWS = [
  ['crashRate', 'anrRate', 'httpErrPct'],
  ['crashes', 'anrs', 'failed'],
  ['responseMs', 'interactionMs', 'sessionMs'],
  ['launches', 'installs', 'requests'],
]

// With only iPhones in scope the ANR cards have nothing to show, and say why.
// Their neighbours keep the line empty, so a row's charts stand level.
const NO_ANRS = { anrRate: 'iOS has no ANRs', anrs: 'iOS has no ANRs' }
const iosNote = (row, hasAndroid) => (hasAndroid || !row.some(f => NO_ANRS[f]) ? () => undefined : f => () => NO_ANRS[f] ?? '\u00a0')

/** Is the app healthy right now: twelve figures with their history. */
export default function OverviewTab({ page }) {
  const hasAndroid = mobileSummaryForWindow(page.win, page.scope)?.hasAndroid ?? true
  return (
    <>
      {ROWS.map(row => (
        <div className="charts-row" key={row[0]}>
          {row.map(figure => <FigureCard key={figure} figure={figure} page={page} note={iosNote(row, hasAndroid)(figure)} link />)}
        </div>
      ))}
    </>
  )
}
