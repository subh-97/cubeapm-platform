// One moment, written two ways: for a machine in UTC, and for the reader as the
// list of any page has it. Both in every zone, since in UTC they look alike.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { logRowsForWindow } from '@/data/observability'
import { resolveWindow } from '@/data/timeWindow'
import { MOBILE_TRACES_SOURCE, TRACES_SOURCE } from '@/utils/explorerSources'
import { recordClock, recordIso } from './recordTime'

function inZone(tz, check) {
  const zone = process.env.TZ
  process.env.TZ = tz
  try { check() } finally {
    if (zone == null) delete process.env.TZ
    else process.env.TZ = zone
  }
}
const pad = n => String(n).padStart(2, '0')
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

test('seven past midnight in India is the evening before in UTC', () => inZone('Asia/Kolkata', () => {
  const record = { time: new Date('2026-12-27T18:36:50.049Z'), timeStr: '00:06:50.630' }
  assert.equal(recordClock(record), '2026-12-28 00:06:50.630')
  assert.equal(recordIso(record), '2026-12-27T18:36:50.630Z')
}))

// A whole day of rows, so that every zone but UTC has some whose date in UTC is
// another one.
const EVERY_LIST = [
  ['Logs', win => logRowsForWindow(win)],
  ['Traces', win => TRACES_SOURCE.rowsForWindow(win)],
  ['Mobile Traces', win => MOBILE_TRACES_SOURCE.rowsForWindow(win)],
]
for (const tz of ['Asia/Kolkata', 'America/New_York', 'UTC']) {
  test(`a row's date is the one its time is on, in ${tz}`, () => inZone(tz, () => {
    const win = resolveWindow({ kind: 'preset', value: '24h' })
    for (const [name, rowsOf] of EVERY_LIST) {
      const rows = rowsOf(win)
      const elsewhere = rows.filter(r => r.time.toISOString().slice(0, 10) !== localDate(r.time))
      assert.equal(elsewhere.length > 0, tz !== 'UTC', name)
      for (const r of rows) {
        assert.equal(r.dateStr, localDate(r.time), `${name}: ${r.time.toISOString()}`)
        assert.equal(recordClock(r), `${r.dateStr} ${r.timeStr}`, name)
        assert.ok(Math.abs(Date.parse(recordIso(r)) - r.time.getTime()) < 1000, name)
      }
    }
  }))
}
