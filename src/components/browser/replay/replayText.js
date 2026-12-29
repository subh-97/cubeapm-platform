// How the list and the player say a session: its clock, its length, who it was
// and what went wrong in it. Apart from the components, so the words are tested
// without drawing them.

import { sortedBy } from '@/hooks/useSortedRows'
import { formatLocal } from '@/utils/timeRange'

const two = v => String(v).padStart(2, '0')
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A moment in a session, as the player's clock shows it: '02:14'. */
export function clockText(ms) {
  const sec = Math.floor(Math.max(0, ms) / 1000)
  return `${two(Math.floor(sec / 60))}:${two(sec % 60)}`
}

/** The same for a screen reader: '2 minutes 14 seconds'. */
export function spokenClock(ms) {
  const sec = Math.floor(Math.max(0, ms) / 1000)
  const min = Math.floor(sec / 60)
  const parts = [min > 0 && count(min, 'minute'), (sec % 60 > 0 || min === 0) && count(sec % 60, 'second')]
  return parts.filter(Boolean).join(' ')
}

/** How long a session ran: '3m 12s', '48s'. Whole seconds passed, as the clock counts them. */
export function lengthText(ms) {
  const sec = Math.floor(ms / 1000)
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`
}

export const startedText = ms => formatLocal(ms, 'MMM DD, HH:mm')

/** What went wrong in a session, by kind: '1 JS error, 2 failed calls'. '' for nothing. */
export const errorsText = ({ jsErrors, failedCalls }) => [
  jsErrors > 0 && count(jsErrors, 'JS error'),
  failedCalls > 0 && count(failedCalls, 'failed call'),
].filter(Boolean).join(', ')

/** Nobody signed in is still somebody. */
export const whoText = user => user ?? 'Anonymous'

export const deviceText = device => device[0].toUpperCase() + device.slice(1)

export const sessionsText = n => `${n.toLocaleString('en-US')} session${n === 1 ? '' : 's'}`

/** How a sort is named in the address, and the row's property it reads. */
export const SORT_KEYS = { started: 'startMs', length: 'lengthMs', errors: 'errors' }

/** A table's order ({ key, dir }) as the address has it. A third click gives the order up, which leaves the newest first. */
export const orderOf = sorted => ({
  sort: Object.keys(SORT_KEYS).find(name => SORT_KEYS[name] === sorted?.key) ?? 'started',
  dir: sorted?.dir ?? 'desc',
})

/** Rows, given newest first, in the order the table draws them. */
export const rowsInOrder = (rows, { sort, dir }) => (sort === 'started' && dir === 'desc' ? rows : sortedBy(rows, { key: SORT_KEYS[sort], dir }))
