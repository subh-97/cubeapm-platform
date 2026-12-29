// What the Locations panel says and draws, over the real seed: the order of
// its rows, its one sentence, and that a figure is the same wherever it shows.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOCATION_IDS, MONITORS, checkSpan, locationOf } from '@/data/monitors'
import { resolveWindow } from '@/data/timeWindow'
import { NOW_SEC, monitorRows } from './model.js'
import { locationColor, locationGroups, locationLines, locationsNote, regionText, waitTick, waitTitle } from './locations.js'

const HOUR = { kind: 'preset', value: '1h' }
const rowOf = (id, patch = {}) => monitorRows([{ ...MONITORS.find(m => m.id === id), ...patch }], [], checkSpan(HOUR))[0]
const names = list => list.map(r => r.name)

test('regions are worst first, the failing one leading, then the longest wait; so are the places in them', () => {
  const groups = locationGroups(rowOf(23))
  assert.deepEqual(names(groups), ['South America', 'North America', 'Europe', 'Asia Pacific'])
  assert.deepEqual(names(groups.at(-1).kids), ['Sydney', 'Singapore', 'Mumbai'])
  assert.deepEqual(groups.map(regionText), ['1 of 1 failing', 'All up', 'All up', 'All up'])
  assert.equal(groups.flatMap(g => g.kids).length, LOCATION_IDS.length)
  for (const g of groups.slice(1)) {
    for (let i = 1; i < g.kids.length; i++) assert.ok(g.kids[i - 1].ms >= g.kids[i].ms, `${g.name} by wait`)
    assert.ok(g.ms <= g.slowest.ms && g.ms >= g.kids.at(-1).ms, 'an average lies between its own')
  }
})

test('one place failing on its own is explained, with the rule; all of them read as the address', () => {
  const note = id => { const row = rowOf(id); return locationsNote(row, locationGroups(row)) }
  assert.match(note(23).lead, /^Failing from São Paulo only, for \d+m\.$/)
  assert.equal(note(23).rule, 'The monitor stays up until half of its locations fail.')
  assert.equal(note(20).lead, 'Failing from all 4 locations.')
  for (const id of [21, 18, 24]) assert.equal(note(id), null)
  const alone = rowOf(23, { locations: ['sa-east-1', 'ap-south-1'] })
  assert.equal(alone.state, 'down', 'one of two is half')
  assert.equal(locationsNote(alone, locationGroups(alone), NOW_SEC).rule, 'That is at least half of its locations, so the monitor fails.')
})

test('a wait is said with what it was before, and a check nobody answered has none', () => {
  const [region] = locationGroups(rowOf(23))
  assert.match(waitTitle(region.kids[0], HOUR), /^Half of the checks in Last 1 hour were answered sooner than this\. [\d.]+ m?s in the previous hour\.$/)
  assert.match(waitTitle(region, HOUR), /^The average of its 1 location in Last 1 hour\./)
  const nobody = rowOf(23, { url: 'https://nope.invalid' })
  for (const k of locationGroups(nobody).flatMap(g => g.kids)) {
    assert.equal(k.ms, null)
    assert.equal(waitTitle(k, HOUR), 'No check was answered in Last 1 hour.')
  }
})

test('the chart has a line for each place, which ends where that place stopped getting an answer', () => {
  const { monitor } = rowOf(23)
  const { eps, epSeries } = locationLines(monitor, resolveWindow(HOUR))
  assert.deepEqual(names(eps), LOCATION_IDS.map(id => locationOf(id).name))
  const line = id => epSeries[LOCATION_IDS.indexOf(id)].series
  assert.equal(line('sa-east-1').at(-3).value, null)
  assert.ok(line('sa-east-1')[5].value > 0)
  assert.ok(line('ap-south-1').filter(p => p.value == null).length <= 1, 'the bucket after now at most')
})

// São Paulo and N. Virginia were two violets nobody could tell apart, one over
// the other at the top of the chart. Measured in OKLab, as chartPalette.test.js
// measures the palette they come from.
test('no two locations\' lines are nearly the same colour', () => {
  const lab = (hex) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
  }
  const apart = (a, b) => Math.hypot(...lab(locationColor(a)).map((v, i) => v - lab(locationColor(b))[i]))
  const pairs = LOCATION_IDS.flatMap((a, i) => LOCATION_IDS.slice(i + 1).map(b => [a, b]))
  for (const [a, b] of pairs) assert.ok(apart(a, b) > 0.09, `${a} and ${b}: ${apart(a, b).toFixed(3)}`)
  assert.ok(apart('sa-east-1', 'us-east-1') > 0.15, apart('sa-east-1', 'us-east-1').toFixed(3))
})

// Last 7 days peaks at 991 ms, and '1000 ms' broke over two lines.
test('the axis is in seconds when its top is one, whatever the highest wait under it', () => {
  assert.deepEqual([0, 250, 500, 750, 1000].map(v => waitTick(v, 991)), ['0 s', '0.25 s', '0.5 s', '0.75 s', '1 s'])
  assert.deepEqual([200, 400].map(v => waitTick(v, 380)), ['200 ms', '400 ms'])
})

test('payments\' own address got slower from everywhere when payments did, by about as much', () => {
  const groups = locationGroups(rowOf(20))
  const { eps, epSeries } = locationLines(rowOf(20).monitor, resolveWindow(HOUR))
  assert.equal(groups.length, 3)
  eps.forEach((ep, i) => {
    const seen = epSeries[i].series.map(p => p.value).filter(v => v != null)
    const [quiet, loud] = [seen[3], seen.at(-4)]
    assert.ok(loud - quiet > 400, `${ep.name} ${quiet} then ${loud}`)
  })
})
