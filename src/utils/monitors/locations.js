// A monitor from each place it is checked from: the rows of the page's
// Locations panel, the lines of its chart and what they say. Ours, not the
// product's (docs/decisions/monitors-page.md).

import { LOCATION_IDS, MONITORS_NOW, locationOf, locationsOf, monitorFigures, monitorNow, spanBefore, stripBlocks, usualResponse } from '@/data/monitors'
import { fmtLoadTime, fmtLoadTimeTick, niceAxis } from '@/components/charts/chartDefaults'
import { browserColor } from '@/utils/chartPalette'
import { formatElapsed } from '@/utils/alerts/describe'
import { previousPeriodText } from '@/utils/errorsPage'
import { rangeLabel } from '@/utils/timeRange'
import { NOW_SEC, STATE_META, isFailing } from './model'

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

// Each location's place in the Browser page's palette, in the order of
// LOCATIONS. Not the first eight: that order keeps neighbours in a list apart,
// and here the lines that run close together are the ones as far away as each
// other. Chosen for the widest gap between any two, and between those.
const HUES = [0, 5, 2, 3, 11, 13, 8, 9]
/** A location's colour, the same on every monitor, whichever of them it has. */
export const locationColor = id => browserColor(HUES[LOCATION_IDS.indexOf(id)])

/**
 * A tick of the chart's axis. A chart of a few lines is told their highest wait
 * and draws up to the round number over it, and it is the round number that says
 * whether the axis is in seconds: under a highest of 991 ms its top is '1 s'.
 */
export const waitTick = (v, top = v) => fmtLoadTimeTick(v, niceAxis(top).top)

const mean = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)
const known = list => list.filter(v => v != null)
// What is failing first, then the longest wait.
const byTrouble = (a, b) => b.rank - a.rank || (b.ms ?? 0) - (a.ms ?? 0)

/**
 * The locations of a monitor's row in their regions, both worst first: what
 * fails, then what waits longest. A location's `ms` is the usual wait of the
 * range and `msBefore` the period before's; a region's are the means of its
 * locations', so two near ones do not outvote a far one. Colours are the
 * chart's, by the location's own place in the list, the same on every monitor.
 */
export function locationGroups(row) {
  const { monitor, span } = row
  const prev = spanBefore(span)
  const kids = locationsOf(monitor).map(id => {
    const { name, region } = locationOf(id)
    const now = monitorNow(monitor, id)
    const figures = monitorFigures(monitor, span.from, span.to, id)
    return {
      key: id, id, name, region, ...now,
      stateWord: STATE_META[now.state].label,
      rank: STATE_META[now.state].rank,
      figures,
      before: monitorFigures(monitor, prev.from, prev.to, id),
      uptimePct: figures.uptimePct,
      strip: stripBlocks(monitor, span.from, span.to, id),
      ms: usualResponse(monitor, id, span.from, span.to),
      msBefore: usualResponse(monitor, id, prev.from, prev.to),
    }
  })
  const regions = [...new Set(kids.map(k => k.region))].map(name => {
    const own = kids.filter(k => k.region === name).sort(byTrouble)
    const [up, checked] = ['up', 'checked'].map(key => own.reduce((n, k) => n + k.figures[key], 0))
    return {
      key: `region:${name}`, name, kids: own,
      rank: own[0].rank,
      failing: own.filter(k => isFailing(k.state)).length,
      ms: mean(known(own.map(k => k.ms))),
      msBefore: mean(known(own.map(k => k.msBefore))),
      slowest: own.reduce((a, k) => ((k.ms ?? -1) > (a?.ms ?? -1) ? k : a), null),
      uptimePct: checked ? (up / checked) * 100 : null,
      lastCheck: null,
    }
  })
  return regions.sort(byTrouble)
}

/** A wait's hover text: over what, and what it was before. */
export function waitTitle(r, timeRange) {
  if (r.ms == null) return `No check was answered in ${rangeLabel(timeRange)}.`
  const was = r.msBefore == null ? '' : ` ${fmtLoadTime(r.msBefore)} in ${previousPeriodText(timeRange)}.`
  return r.kids
    ? `The average of its ${plural(r.kids.length, 'location')} in ${rangeLabel(timeRange)}.${was}`
    : `Half of the checks in ${rangeLabel(timeRange)} were answered sooner than this.${was}`
}

/** A region's state in words: '1 of 2 failing', or that none is. */
export const regionText = r => (r.failing ? `${r.failing} of ${r.kids.length} failing` : r.kids.every(k => k.state === 'up') ? 'All up' : STATE_META[r.kids[0].state].label)

const listed = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/**
 * What the locations say together, `{ lead, rule }`, or null when there is
 * nothing to explain: a few of them failing on a monitor that is up, or all of
 * them on one that is not. The rule is in it, because "7 of 8" does not say
 * whether that is bad.
 */
export function locationsNote(row, groups, nowSec = NOW_SEC) {
  const kids = groups.flatMap(g => g.kids)
  const failing = kids.filter(k => isFailing(k.state))
  if (!failing.length) return null
  if (failing.length === kids.length) {
    return kids.length === 1 ? null : { lead: `Failing from all ${kids.length} locations.`, rule: 'So it is the address, and not the way there.' }
  }
  const since = Math.min(...failing.map(k => k.since))
  const lead = `Failing from ${listed(failing.map(k => k.name))} only, for ${formatElapsed(nowSec - since)}.`
  return {
    lead,
    rule: isFailing(row.state) ? 'That is at least half of its locations, so the monitor fails.' : 'The monitor stays up until half of its locations fail.',
  }
}

/** The chart's lines over a window: a row per location, in the data's own order, and its waits bucket by bucket. */
export function locationLines(monitor, win) {
  const ids = locationsOf(monitor)
  const at = win.buckets.map((b, i) => ({ b, to: win.buckets[i + 1]?.t ?? win.end }))
  return {
    eps: ids.map(id => ({ id, name: locationOf(id).name, ms: usualResponse(monitor, id, win.start, win.end) })),
    epSeries: ids.map(id => ({
      series: at.map(({ b, to }) => ({ t: b.t, label: b.label, exactTime: b.exactTime, value: b.t > MONITORS_NOW ? null : usualResponse(monitor, id, b.t, to) })),
    })),
  }
}
