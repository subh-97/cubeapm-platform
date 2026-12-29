// How SLO figures are said (docs/slo/DESIGN.md 3.1). Risks: a rare failure
// printed as none, something left printed as nothing left, a day-first date or
// a "min", and a hover text that names the wrong period.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bothTargetsText, dateText, downtimeCellTitle, endpointCellTitle, endpointsText, leftText, leftWords, minutesText, noMatchText, ownTargetsText,
  periodText, recordText, runsOutSentence, runsOutText, serviceCellTitle, serviceTargetNote, shareText, spentText, targetSentence, targetText, troubleText, troubleTitle,
} from './sloFormat'

const at = (y, m, d, h = 0) => new Date(y, m, d, h).getTime() / 1000
const now = new Date(2026, 11, 28, 13, 30).getTime()
const day = { from: at(2026, 11, 22), to: at(2026, 11, 23), title: 'Tuesday, December 22, 2026', partial: false }
const today = { from: at(2026, 11, 28), to: at(2026, 11, 28, 13), title: 'Monday, December 28, 2026, so far', partial: true }

test('a share keeps the digits that matter and drops the rest', () => {
  assert.deepEqual(
    [0.754, 0.2, 100, 1, 0.0031, 0.00493, 0.005, 0.0001, 0.00004, 0, null, NaN].map(shareText),
    ['0.75%', '0.2%', '100%', '1%', '0.0031%', '0.0049%', '0.01%', '0.0001%', '<0.0001%', '0%', '-', '-'],
  )
})

test('budget left never rounds across the verdict', () => {
  assert.deepEqual([27.93, 96.02, 100, 0.04, 0, -1900, null].map(leftText), ['27.9%', '96%', '100%', '<0.1%', 'None left', 'None left', '-'])
  assert.equal(leftWords(27.9), '27.9% left')
  assert.equal(leftWords(-3), 'none left')
  assert.deepEqual([72.14, 0.4, 2000, 1234.5, null].map(spentText), ['72.1%', '0.4%', '2,000%', '1,235%', '-'])
})

test('a target reads the same wherever it is said', () => {
  const error = { budget: 0.1, counted: true, from: 'endpoint' }
  const latency = { budget: 5, thresholdMs: 8000, counted: true, from: 'service' }
  assert.equal(targetText(error), '0.1%')
  assert.equal(targetText(latency), '5% over 8,000 ms')
  assert.equal(targetText({ budget: null, counted: false }), 'Not counted')
  assert.equal(targetSentence(error, 'error'), 'At most 0.1% may fail.')
  assert.equal(targetSentence(latency, 'latency'), 'At most 5% over 8,000 ms.')
  assert.equal(bothTargetsText({ error, latency }), '0.1% errors, 5% over 8,000 ms')
  assert.equal(ownTargetsText({ error, latency }), '0.1% errors', 'an inherited one is not its own')
  assert.equal(ownTargetsText({ error, latency: { counted: false, from: 'endpoint' } }), '0.1% errors, latency not counted')
  assert.equal(ownTargetsText({ error: { ...error, from: 'global' }, latency }), 'Alerts only')
})

test('the time left is rounded to what a five-minute rate can say', () => {
  assert.deepEqual([0.4, 2, 3, 48, 50.2, 143, 23 * 60 + 58, 3 * 1440 + 250].map(runsOutText), [
    'under 5m', 'under 5m', 'about 5m', 'about 50m', 'about 50m', 'about 2h 25m', 'about 1d', 'about 3d 4h',
  ])
  assert.equal(runsOutText(null), null)
  assert.equal(runsOutSentence({ runsOutMin: 49 }), "Runs out in about 50m at the last 5 minutes' rate")
  assert.equal(runsOutSentence({ runsOutMin: 0 }), 'Nothing left')
  assert.equal(runsOutSentence({ runsOutMin: null }), null)
  assert.equal(runsOutSentence(null), null)
})

test('every date puts the month first, and the year only when it is another one', () => {
  assert.equal(periodText(day, now), 'Tuesday, December 22')
  assert.equal(periodText(today, now), 'Monday, December 28, so far')
  assert.equal(periodText({ title: 'Sunday, November 29, 2026 to Saturday, December 5, 2026' }, now), 'Sunday, November 29 to Saturday, December 5')
  assert.equal(periodText({ title: 'Sunday, December 28, 2025 to Saturday, January 3, 2026' }, now), 'Sunday, December 28, 2025 to Saturday, January 3')
  assert.equal(periodText({ title: 'December 2025' }, now), 'December 2025')
  assert.equal(dateText(at(2025, 11, 28)), 'December 28, 2025')
})

test('a cell says what it counted', () => {
  const row = { objective: 'error', target: { budget: 0.1, counted: true } }
  const cell = { share: 0.0607, bad: 28.2, of: 46096, endpointsOver: [] }
  assert.equal(endpointCellTitle(row, cell, day, 'days', now), 'Tuesday, December 22: 28 of 46,096 requests failed (0.06%). Target 0.1%. Opens this endpoint on that day.')
  assert.equal(
    endpointCellTitle({ objective: 'latency', target: { budget: 5, thresholdMs: 8000, counted: true } }, cell, day, 'weeks', now),
    'Tuesday, December 22: 28 of 46,096 requests that did not fail took over 8,000 ms (0.06%). Target 5%. Opens this endpoint on that week.',
  )
  assert.match(endpointCellTitle({ objective: 'error', target: { counted: false } }, cell, day, 'days', now), /\(0\.06%\)\. Not counted\. Opens/)
  const service = { ...row, endpoint: null, endpoints: 5, leftOut: [] }
  assert.equal(
    serviceCellTitle(service, cell, day, now),
    'Tuesday, December 22: 28 of 46,096 requests to its 5 endpoints failed (0.06%). Every endpoint was within its target.',
    'whose requests they are, since a service can answer more than its endpoints here',
  )
  assert.match(serviceCellTitle({ ...service, endpoints: 1 }, cell, day, now), /requests to its 1 endpoint failed/)
  assert.match(serviceCellTitle({ ...service, objective: 'latency' }, cell, day, now), /28 of 46,096 successful requests to its 5 endpoints were slow \(0\.06%\)\./)
  assert.match(
    serviceCellTitle(service, { ...cell, endpointsOver: [{ endpoint: 'POST /v1/payments', share: 0.754, budget: 0.1 }] }, today, now),
    /so far: .* Over target: POST \/v1\/payments \(0\.75% against 0\.1%\)\.$/,
  )
  assert.equal(serviceCellTitle(service, { share: null, endpointsOver: [] }, day, now), 'Tuesday, December 22: no requests.')
})

test('a cell says which endpoints it leaves out, and never calls them within a target', () => {
  const cell = { share: 0.06, requests: 46096, bad: 28, of: 46096, endpointsOver: [] }
  const service = { objective: 'latency', target: { counted: true }, endpoints: 2, leftOut: ['POST /v1/notify/bulk-sync'] }
  assert.equal(
    serviceCellTitle(service, cell, day, now),
    'Tuesday, December 22: 28 of 46,096 successful requests to 1 of its 2 endpoints were slow (0.06%). Every counted endpoint was within its target. Not counted: POST /v1/notify/bulk-sync.',
  )
  const none = { ...service, target: { counted: false }, leftOut: ['GET /a', 'GET /b'] }
  assert.equal(serviceCellTitle(none, cell, day, now), 'Tuesday, December 22: 28 of 46,096 successful requests to its 2 endpoints were slow (0.06%). Not counted.')
  // Not counted, and no level left that says how slow is slow: there were requests.
  const unjudged = { share: null, requests: 46096, bad: null, of: 46096, endpointsOver: [] }
  assert.equal(serviceCellTitle(none, unjudged, day, now), 'Tuesday, December 22: not counted, and no target says what is slow.')
  assert.equal(
    endpointCellTitle({ objective: 'latency', target: { counted: false, thresholdMs: null } }, unjudged, day, 'days', now),
    'Tuesday, December 22: not counted, and no target says what is slow. Opens this endpoint on that day.',
  )
})

test('downtime is said in hours and minutes, and with when', () => {
  assert.deepEqual([104, 35, 40.32, 0.2, 0].map(minutesText), ['1h 44m', '35m', '40m', '0m', '0m'])
  const oct8 = { from: at(2026, 9, 8), to: at(2026, 9, 9), title: 'Thursday, October 8, 2026' }
  assert.equal(downtimeCellTitle({ bad: 104 }, oct8, 'days'), 'Down for 1h 44m on October 8.')
  assert.equal(downtimeCellTitle({ bad: 0 }, oct8, 'days'), 'No downtime on October 8.')
  assert.equal(downtimeCellTitle({ bad: 104 }, { from: at(2026, 9, 4), to: at(2026, 9, 11), title: '' }, 'weeks'), 'Down for 1h 44m from October 4 to October 10.')
  assert.equal(downtimeCellTitle({ bad: 104 }, { from: at(2026, 9, 1), to: at(2026, 10, 1), title: 'October 2026' }, 'months'), 'Down for 1h 44m in October 2026.')
  assert.equal(downtimeCellTitle({ bad: 0 }, today, 'days'), 'No downtime since midnight.')
  assert.equal(downtimeCellTitle({ bad: 0 }, { ...today, from: at(2026, 11, 27) }, 'weeks'), 'No downtime since December 27.')
  assert.equal(downtimeCellTitle({ bad: 0 }, { from: at(2026, 11, 1), to: at(2026, 11, 28, 13), title: 'December 2026, so far', partial: true }, 'months'), 'No downtime in December 2026 so far.')
})

test('the small counts agree with their nouns', () => {
  assert.equal(endpointsText({ endpoints: 5, inTrouble: 1 }), '1 of 5 endpoints')
  assert.equal(endpointsText({ endpoints: 2, inTrouble: 0 }), '2 endpoints')
  assert.equal(endpointsText({ endpoints: 1, inTrouble: 0 }), '1 endpoint')
  assert.equal(serviceTargetNote({ ownTargets: 1, target: { from: 'service' } }), '1 own target')
  assert.equal(serviceTargetNote({ ownTargets: 2, target: { from: 'service' } }), '2 own targets')
  assert.equal(serviceTargetNote({ ownTargets: 0, target: { from: 'global' } }), 'Global default')
  assert.equal(troubleText({ missed: 1, atRisk: 3 }), '1 missed', 'missed wins')
  assert.equal(troubleText({ missed: 0, atRisk: 2 }), '2 at risk')
  assert.equal(troubleText({ missed: 0, atRisk: 0 }), null)
  assert.equal(troubleTitle({ missed: 1, atRisk: 3 }, 'latency'), '1 endpoint has missed its target, across all services')
  assert.equal(troubleTitle({ missed: 0, atRisk: 4 }, 'error'), '4 endpoints are at risk, across all services')
  assert.equal(troubleTitle({ missed: 1, atRisk: 0 }, 'downtime'), 'CubeAPM has missed its target')
  assert.equal(troubleTitle({ missed: 0, atRisk: 0 }, 'error'), undefined)
})

test('an empty table and a short record say why', () => {
  assert.equal(noMatchText({ state: 'at-risk', tab: 'error' }), 'No service is at risk on errors.')
  assert.equal(noMatchText({ state: 'missed', tab: 'latency', service: 'order-service' }), 'No endpoint of order-service has missed its target on latency.')
  assert.equal(
    recordText({ missing: 29, asked: 40, unit: 'months', recordStart: at(2025, 11, 28) }),
    'The record starts on December 28, 2025, so 29 of the 40 months asked for have nothing to show.',
  )
  assert.match(recordText({ missing: 1, asked: 12, unit: 'months', recordStart: at(2025, 11, 28) }), /1 of the 12 months asked for has nothing/)
})
