// The status resolvers every severity colour on the platform goes through.
//
// The risk is at the edges. A threshold written `<` where the standard says
// `≤` moves a page that sits exactly on 2.5 s from Good to Needs improvement,
// and nothing on screen looks wrong — the dot is just a different colour. The
// web-vital bands are Google's, inclusive at both ends, so both ends are
// pinned for each metric; and the older resolvers are pinned beside them so
// adding a scale for the Browser page cannot quietly move the service page's.
//
// The HTTP-code resolver below is the Mobile Traces page's: a mobile record's
// status_code is the code the server answered with, not OTel's ERROR/UNSET, and
// every severity colour on that page resolves through it. No answer and 5xx are
// critical, 4xx a warning, the rest healthy, and anything that is not a code
// says nothing.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  statusForDelivery,
  STATUS, WEB_VITAL_THRESHOLDS, WEB_VITAL_RATINGS, statusForWebVital, statusForHttpStatus,
  statusForLatency, statusForErrorRate, worstStatus,
  THRESHOLDS, ALERT_STATE_LABELS, alertStateKey, statusForAlertState,
} from './status.js'

test('no answer and server errors are critical', () => {
  for (const code of ['0', '500', '502', '503', '504', '599', 0, 503]) {
    assert.equal(statusForHttpStatus(code), STATUS.critical, String(code))
  }
})

test('client errors are a warning', () => {
  for (const code of ['400', '404', '429', '499', 404]) {
    assert.equal(statusForHttpStatus(code), STATUS.warning, String(code))
  }
})

test('informational, success and redirects are healthy, and so is UNSET', () => {
  for (const code of ['100', '200', '204', '301', '304', '399', 200, 'UNSET']) {
    assert.equal(statusForHttpStatus(code), STATUS.healthy, String(code))
  }
})

test('anything that is not a code is neutral', () => {
  for (const code of ['', null, undefined, 'ERROR', 'OK', '600', '99', '2xx', '-1', '20 0']) {
    assert.equal(statusForHttpStatus(code), STATUS.neutral, String(code))
  }
})

test('LCP is good to 2.5 s, needs improvement to 4 s, and poor past it', () => {
  assert.equal(statusForWebVital('lcp', 0), STATUS.healthy)
  assert.equal(statusForWebVital('lcp', 2500), STATUS.healthy)
  assert.equal(statusForWebVital('lcp', 2501), STATUS.warning)
  assert.equal(statusForWebVital('lcp', 4000), STATUS.warning)
  assert.equal(statusForWebVital('lcp', 4001), STATUS.critical)
  assert.equal(statusForWebVital('lcp', 4550), STATUS.critical, "production's /product/:sku")
})

test('INP is good to 200 ms, needs improvement to 500 ms, and poor past it', () => {
  assert.equal(statusForWebVital('inp', 200), STATUS.healthy)
  assert.equal(statusForWebVital('inp', 200.01), STATUS.warning)
  assert.equal(statusForWebVital('inp', 500), STATUS.warning)
  assert.equal(statusForWebVital('inp', 500.01), STATUS.critical)
  assert.equal(statusForWebVital('inp', 569.73), STATUS.critical, "production's /checkout")
})

test('CLS is good to 0.1, needs improvement to 0.25, and poor past it', () => {
  assert.equal(statusForWebVital('cls', 0.1), STATUS.healthy)
  assert.equal(statusForWebVital('cls', 0.11), STATUS.warning)
  assert.equal(statusForWebVital('cls', 0.25), STATUS.warning)
  assert.equal(statusForWebVital('cls', 0.26), STATUS.critical)
  assert.equal(statusForWebVital('cls', 0), STATUS.healthy, 'a page that never shifts')
})

test('no reading, or a metric nobody rates, is no data rather than a guess', () => {
  for (const v of [null, undefined, NaN, '2500']) assert.equal(statusForWebVital('lcp', v), STATUS.neutral, String(v))
  assert.equal(statusForWebVital('fid', 50), STATUS.neutral)
  assert.equal(statusForWebVital(undefined, 50), STATUS.neutral)
})

test('every rating has a name, and the bands are in order', () => {
  for (const s of [STATUS.healthy, STATUS.warning, STATUS.critical]) assert.ok(WEB_VITAL_RATINGS[s], s)
  assert.deepEqual(WEB_VITAL_RATINGS, { healthy: 'Good', warning: 'Needs improvement', critical: 'Poor' })
  for (const [metric, t] of Object.entries(WEB_VITAL_THRESHOLDS)) assert.ok(t.good < t.poor, metric)
})

// The Browser page's thresholds are additive. The service page's scales stay
// where they were: p90 at 150 / 300 ms, errors at 1% / 3%.
test('the server latency and error-rate scales are unchanged', () => {
  assert.equal(statusForLatency(149), STATUS.healthy)
  assert.equal(statusForLatency(150), STATUS.warning)
  assert.equal(statusForLatency(300), STATUS.critical)
  assert.equal(statusForLatency(null), STATUS.neutral)
  assert.equal(statusForErrorRate(0.99), STATUS.healthy)
  assert.equal(statusForErrorRate(1), STATUS.warning)
  assert.equal(statusForErrorRate(3), STATUS.critical)
  assert.equal(worstStatus(STATUS.healthy, statusForWebVital('inp', 600)), STATUS.critical)
})

// The Alerts module's states (docs/alerts/DESIGN.md D1). Firing takes its colour
// from severity, and only severity=critical is red: production paints every
// firing alert red, which is the "everything is the same colour" finding in
// reverse, and was signed off against as Q2.
test('a firing alert is critical only when it says so; any other firing alert is a warning', () => {
  assert.equal(statusForAlertState('firing', 'critical'), STATUS.critical)
  assert.equal(statusForAlertState('firing', 'warning'), STATUS.warning)
  assert.equal(statusForAlertState('firing', undefined), STATUS.warning, 'no severity label')
  assert.equal(statusForAlertState('firing', 'info'), STATUS.warning, 'a severity the scale does not know')
  assert.equal(ALERT_STATE_LABELS[alertStateKey('firing')], 'Warning')
  assert.equal(ALERT_STATE_LABELS[alertStateKey('firing', 'critical')], 'Critical')
})

test('pending is news, not severity; OK is healthy; the rest are neutral and told apart by label', () => {
  assert.equal(statusForAlertState('pending'), STATUS.info)
  assert.equal(statusForAlertState('ok'), STATUS.healthy)
  for (const s of ['nodata', 'error', 'paused']) assert.equal(statusForAlertState(s), STATUS.neutral, s)
  assert.deepEqual(
    ['pending', 'ok', 'nodata', 'error', 'paused'].map(s => ALERT_STATE_LABELS[alertStateKey(s)]),
    ['Pending', 'OK', 'No data', 'Rule error', 'Paused'],
  )
})

test('a state the scale does not know is neutral and has no label, rather than a guess', () => {
  for (const s of ['inactive', 'normal', '', undefined, null, 'FIRING']) {
    assert.equal(statusForAlertState(s), STATUS.neutral, String(s))
    assert.equal(alertStateKey(s), null, String(s))
  }
})

// Exported so a rule made from a service card fires exactly when the card turns
// amber or red. The table is shared now, so it is frozen and pinned to the
// edges the resolvers above already test.
test('the exported thresholds are the ones the service badges use, and cannot be changed', () => {
  assert.deepEqual(THRESHOLDS, { latencyP90Ms: { warn: 150, critical: 300 }, errorRatePct: { warn: 1, critical: 3 } })
  assert.equal(statusForLatency(THRESHOLDS.latencyP90Ms.warn), STATUS.warning)
  assert.equal(statusForErrorRate(THRESHOLDS.errorRatePct.critical), STATUS.critical)
  assert.ok(Object.isFrozen(THRESHOLDS) && Object.isFrozen(THRESHOLDS.latencyP90Ms) && Object.isFrozen(THRESHOLDS.errorRatePct))
})

test('a delivery reads sent as healthy and failed as critical; held ones say nothing about health', () => {
  assert.deepEqual(['SUCCESS', 'ERROR', 'MUTE', 'SNOOZE', undefined].map(statusForDelivery), ['healthy', 'critical', 'neutral', 'neutral', 'neutral'])
})

// PostgreSQL Query Insights' three scales (docs/query-insights/DESIGN.md D13),
// each inclusive at its threshold.
test('database load per vCPU: 0.7 warns, 1 is critical, inclusive', async () => {
  const { statusForDbLoad } = await import('./status.js')
  assert.equal(statusForDbLoad(0.69), STATUS.healthy)
  assert.equal(statusForDbLoad(0.7), STATUS.warning)
  assert.equal(statusForDbLoad(0.99), STATUS.warning)
  assert.equal(statusForDbLoad(1), STATUS.critical)
  assert.equal(statusForDbLoad(null), STATUS.neutral)
})

test('blocked sessions: one warns, three is critical', async () => {
  const { statusForBlocked } = await import('./status.js')
  assert.equal(statusForBlocked(0), STATUS.healthy)
  assert.equal(statusForBlocked(1), STATUS.warning)
  assert.equal(statusForBlocked(2), STATUS.warning)
  assert.equal(statusForBlocked(3), STATUS.critical)
})

test('idle in transaction: 5 s warns, 30 s is critical', async () => {
  const { statusForIdleTxn } = await import('./status.js')
  assert.equal(statusForIdleTxn(4.9), STATUS.healthy)
  assert.equal(statusForIdleTxn(5), STATUS.warning)
  assert.equal(statusForIdleTxn(30), STATUS.critical)
  assert.equal(statusForIdleTxn(undefined), STATUS.neutral)
})

test('a monitor: up is healthy, up but slow warns, down is critical, the rest say nothing', async () => {
  const { statusForMonitor } = await import('./status.js')
  assert.deepEqual(['up', 'unhealthy', 'down'].map(statusForMonitor), [STATUS.healthy, STATUS.warning, STATUS.critical])
  for (const s of ['paused', 'pending', 'UP', '', 'toString', null, undefined]) assert.equal(statusForMonitor(s), STATUS.neutral, String(s))
})

test('error budget: 75% spent warns, all of it is critical, inclusive', async () => {
  const { statusForBudgetSpent, SLO_THRESHOLDS } = await import('./status.js')
  assert.deepEqual(SLO_THRESHOLDS, { budgetSpentPct: { warn: 75, critical: 100 } })
  assert.equal(statusForBudgetSpent(0), STATUS.healthy)
  assert.equal(statusForBudgetSpent(74.99), STATUS.healthy)
  assert.equal(statusForBudgetSpent(75), STATUS.warning)
  assert.equal(statusForBudgetSpent(99.99), STATUS.warning)
  assert.equal(statusForBudgetSpent(100), STATUS.critical)
  assert.equal(statusForBudgetSpent(431), STATUS.critical)
  assert.equal(statusForBudgetSpent(null), STATUS.neutral)
  assert.equal(statusForBudgetSpent(NaN), STATUS.neutral)
  assert.ok(Object.isFrozen(SLO_THRESHOLDS) && Object.isFrozen(SLO_THRESHOLDS.budgetSpentPct))
})

test('the Mobile scales, inclusive at each threshold, and frozen', async () => {
  const { statusForCrashRate, statusForAnrRate, statusForMobileHttpErrors, MOBILE_THRESHOLDS } = await import('./status.js')
  assert.deepEqual(MOBILE_THRESHOLDS, {
    crashRatePct: { warn: 1, critical: 4 }, anrRatePct: { warn: 0.5, critical: 2.5 }, httpErrorPct: { warn: 3, critical: 8 },
  })
  for (const [resolve, t] of [
    [statusForCrashRate, MOBILE_THRESHOLDS.crashRatePct],
    [statusForAnrRate, MOBILE_THRESHOLDS.anrRatePct],
    [statusForMobileHttpErrors, MOBILE_THRESHOLDS.httpErrorPct],
  ]) {
    assert.equal(resolve(0), STATUS.healthy)
    assert.equal(resolve(t.warn - 0.01), STATUS.healthy)
    assert.equal(resolve(t.warn), STATUS.warning)
    assert.equal(resolve(t.critical - 0.01), STATUS.warning)
    assert.equal(resolve(t.critical), STATUS.critical)
    assert.equal(resolve(null), STATUS.neutral)
    assert.ok(Object.isFrozen(t))
  }
  assert.ok(Object.isFrozen(MOBILE_THRESHOLDS))
})
