// The two forms that set a target (docs/slo/DESIGN.md 3.4, 3.5). Risks: a
// decimal comma read as a thousand, a draft that comes back from storage saying
// something else, and a tick that says a service is counted when it is not.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftCounts, parseNumber, rowSide, rowsDiffer, sloDraftOf, sloIssues, sloOf, targetIssues, targetRowsOf, targetsOf, tickSide } from './targetDrafts'
import { serviceTargetFor } from './targets'

const blank = { errorBudget: null, slowThreshold: null, slowBudget: null, downtimeBudget: null, errorExcluded: false, slowExcluded: false }
const GLOBAL = { ...blank, id: 'global', errorBudget: 0.5, slowThreshold: 0.25, slowBudget: 5, downtimeBudget: 0.1 }
const PAY = { ...blank, id: 'pay', errorBudget: 1, slowThreshold: 0.3 }
const EP = 'POST /v1/payments'
const own = { id: 1, service: 'pay', endpoint: EP, errorEnabled: true, errorBudget: 0.1, slowEnabled: true, slowThreshold: 0.5, slowBudget: 2 }

test('numbers as typed or pasted', () => {
  for (const [typed, n] of [['0.5', 0.5], [' 0.5% ', 0.5], ['1,000', 1000], ['12,345.5', 12345.5], ['250 ms', 250], ['.5', 0.5], ['5.', 5], ['-1', -1], ['', null], ['  ', null], [undefined, null]]) {
    assert.equal(parseNumber(typed), n, JSON.stringify(typed))
  }
  for (const typed of ['0,5', '1,00', '1,0000', 'abc', '%', '.', '1.2.3', '1e3', '5 %%', '--1']) assert.ok(Number.isNaN(parseNumber(typed)), JSON.stringify(typed))
})

const inherited = serviceTargetFor('pay', { sloTargets: [GLOBAL, PAY] })

test('a draft of an endpoint with no SLO: inherited, the boxes on what applies today', () => {
  const d = sloDraftOf({ service: 'pay', endpoint: EP }, inherited)
  assert.deepEqual([d.error, d.latency], [{ mode: 'inherited', budget: '1' }, { mode: 'inherited', thresholdMs: '300', budget: '5' }])
  assert.equal(d.alertsEnabled, false)
  assert.equal(d.fast.destinations.length, 1, 'one empty card, as a new rule has')
  assert.deepEqual(sloIssues(d), [])
  assert.equal(sloOf(d), null, 'it says nothing, so there is nothing to store')
})

test('a draft comes back as it was stored', () => {
  const slo = {
    id: 7, env: 'UNSET', service: 'pay', endpoint: EP,
    errorEnabled: true, errorBudget: 0.1, errorExcluded: false, slowEnabled: true, slowThreshold: 0.5, slowBudget: 5, slowExcluded: false,
    alertsEnabled: true, fastBurnReceiver: { slack_configs: [{ channel: 'C1', send_resolved: true }] }, slowBurnReceiver: {}, fastBurnGroupIds: [], slowBurnGroupIds: [11],
  }
  const d = sloDraftOf(slo, inherited)
  assert.deepEqual([d.error.mode, d.error.budget, d.latency.thresholdMs], ['own', '0.1', '500'])
  assert.deepEqual([d.slow.receiverGroupIds, d.slow.destinations], [[11], []], 'a group is a receiver: no empty card beside it')
  assert.deepEqual(sloIssues(d), [])
  const back = sloOf(d)
  assert.deepEqual(back.fastBurnReceiver.slack_configs, slo.fastBurnReceiver.slack_configs)
  assert.deepEqual({ ...back, fastBurnReceiver: slo.fastBurnReceiver, slowBurnReceiver: {} }, slo)
})

test('changing the mode drops the numbers it no longer uses; a new object has no id to pretend with', () => {
  const d = sloDraftOf({ ...own, alertsEnabled: false }, inherited)
  const out = sloOf({ ...d, id: null, error: { ...d.error, mode: 'excluded' }, latency: { ...d.latency, mode: 'inherited' } })
  assert.ok(!('id' in out))
  assert.deepEqual([out.errorExcluded, out.errorEnabled, out.errorBudget, out.slowEnabled, out.slowThreshold], [true, false, null, false, null])
  assert.deepEqual(out.fastBurnReceiver.webhook_configs, [], 'the empty card is not kept while alerts are off')
})

test('what the endpoint\'s drawer refuses, in its order', () => {
  const d = { ...sloDraftOf(own, inherited), alertsEnabled: true }
  const bad = { ...d, error: { mode: 'own', budget: '0' }, latency: { mode: 'own', thresholdMs: '0.5', budget: '100' }, fast: { receiverGroupIds: [], destinations: [] } }
  assert.deepEqual(sloIssues(bad), [
    { field: 'error-budget', message: 'Enter a number above 0 and below 100.' },
    { field: 'latency-threshold', message: 'Enter whole milliseconds, 1 or more.' },
    { field: 'latency-budget', message: 'Enter a number above 0 and below 100.' },
    { field: 'fast-notify', message: 'Add a receiver, or turn burn-rate alerts off.' },
    { field: 'slow-destination-0', message: 'Enter a webhook URL starting with http:// or https://.' },
  ])
  for (const budget of ['', 'abc', '0,5', '-1', '150']) assert.equal(sloIssues({ ...d, alertsEnabled: false, error: { mode: 'own', budget } }).length, 1, budget)
  assert.deepEqual(sloIssues({ ...bad, error: { mode: 'inherited', budget: 'x' }, latency: { mode: 'excluded', thresholdMs: '', budget: '' }, alertsEnabled: false }), [], 'boxes that are not in use hold nothing up')
  const none = { ...d, error: { ...d.error, mode: 'excluded' }, latency: { ...d.latency, mode: 'excluded' } }
  assert.equal(sloIssues(none)[0].message, 'Count errors or latency first: there is nothing to alert on.')
  assert.equal(draftCounts({ ...d, error: { ...d.error, mode: 'inherited' }, inherited: serviceTargetFor('pay', { sloTargets: [GLOBAL, { ...PAY, errorExcluded: true }] }) }, 'error'), false, 'inherited, from a service that leaves it out')
})

test('the defaults as rows and back', () => {
  const stored = [GLOBAL, { ...PAY, slowExcluded: true }]
  const rows = targetRowsOf(stored, ['pay', 'other'])
  assert.deepEqual(rows.map(r => r.id), ['global', 'pay', 'other'])
  assert.deepEqual([rows[1].errorBudget, rows[1].slowThreshold, rows[1].slowBudget, rows[1].slowCounted, rows[2].errorCounted], ['1', '300', '', false, true])
  assert.deepEqual(targetIssues(rows), [])
  assert.deepEqual(targetsOf(rows), [GLOBAL, { ...PAY, slowExcluded: true }, { ...blank, id: 'other' }])
})

test('what the defaults refuse', () => {
  const rows = targetRowsOf([GLOBAL], ['pay'])
  const [all, pay] = rows
  const only = (patchAll, patchPay = {}) => targetIssues([{ ...all, ...patchAll }, { ...pay, ...patchPay }])
  assert.deepEqual(only({ errorBudget: '', slowThreshold: ' ' }), [
    { field: 'global-errorBudget', message: 'All services needs a value.' }, { field: 'global-slowThreshold', message: 'All services needs a value.' },
  ])
  assert.deepEqual(only({}, { errorBudget: '100', slowThreshold: '2.5', slowBudget: 'abc' }).map(i => i.field), ['pay-errorBudget', 'pay-slowThreshold', 'pay-slowBudget'])
  for (const downtimeBudget of ['0', '100', '101']) {
    assert.deepEqual(only({ downtimeBudget }), [{ field: 'global-downtimeBudget', message: 'Enter a number above 0 and below 100.' }], downtimeBudget)
  }
  assert.deepEqual(only({ downtimeBudget: '99.9' }), [])
  assert.deepEqual(only({ downtimeBudget: '' })[0].message, 'All services needs a value.')
  const off = { slowCounted: false, slowThreshold: 'abc', slowBudget: '' }
  assert.deepEqual(only(off, off), [], 'a disabled box holds nothing up')
  assert.equal(targetsOf([{ ...pay, ...off }])[0].slowThreshold, null)
})

// ---------- "All services" not counted ----------

const rowsWith = (all, services) => targetRowsOf([{ ...GLOBAL, ...all }, ...services], ['pay', 'other'])
const patched = (rows, id, patch) => rows.map(r => (r.id === id ? { ...r, ...patch } : r))
const press = (rows, id, objective, on) => patched(rows, id, tickSide(rows, rows.find(r => r.id === id), objective, on))

test('a tick says what the table will: a service with nothing of its own is not counted when All services is not', () => {
  const rows = rowsWith({ errorExcluded: true, slowExcluded: true }, [{ ...PAY, slowThreshold: null }])
  const [all, pay, other] = rows
  assert.deepEqual(rowSide(rows, all, 'error'), { ticked: false, orphaned: false })
  assert.deepEqual(rowSide(rows, pay, 'error'), { ticked: true, orphaned: false }, 'a budget of its own')
  assert.deepEqual(rowSide(rows, other, 'error'), { ticked: false, orphaned: true })
  assert.deepEqual(rowSide(rows, pay, 'latency'), { ticked: false, orphaned: true }, 'each side on its own')
  // Every row, whatever is stored: the tick and the resolver say the same.
  for (const [errorExcluded, slowExcluded] of [[false, false], [true, false], [false, true], [true, true]]) {
    for (const service of [blank, PAY, { ...PAY, slowBudget: 3 }, { ...blank, slowThreshold: 0.2 }, { ...blank, slowBudget: 3 }, { ...PAY, errorExcluded: true, slowExcluded: true }]) {
      const sloTargets = [{ ...GLOBAL, errorExcluded, slowExcluded }, { ...service, id: 'pay' }]
      const all = targetRowsOf(sloTargets, ['pay'])
      for (const objective of ['error', 'latency']) {
        assert.equal(rowSide(all, all[1], objective).ticked, serviceTargetFor('pay', { sloTargets })[objective].counted, JSON.stringify([objective, sloTargets]))
      }
    }
  }
})

test('pressing that tick asks for the numbers, and they are what counts the service', () => {
  const rows = rowsWith({ slowExcluded: true }, [])
  assert.deepEqual(targetIssues(rows), [], 'left alone it holds nothing up')
  const asked = press(rows, 'other', 'latency', true)
  assert.deepEqual(rowSide(asked, asked[2], 'latency'), { ticked: true, orphaned: true })
  const needs = 'All services is not counted, so this needs a value.'
  assert.deepEqual(targetIssues(asked), [{ field: 'other-slowThreshold', message: needs }, { field: 'other-slowBudget', message: needs }])
  const half = patched(rows, 'other', { slowBudget: '5' })
  assert.deepEqual(targetIssues(half), [{ field: 'other-slowThreshold', message: needs }], 'half a target counts nothing, so the rest of it is due')
  const whole = patched(half, 'other', { slowThreshold: '300' })
  assert.deepEqual([targetIssues(whole), rowSide(whole, whole[2], 'latency')], [[], { ticked: true, orphaned: false }], 'typed, it needs no tick')
  assert.equal(serviceTargetFor('other', { sloTargets: targetsOf(whole) }).latency.counted, true)
  const off = press(asked, 'other', 'latency', false)
  assert.deepEqual([targetIssues(off), rowSide(off, off[2], 'latency')], [[], { ticked: false, orphaned: true }])
  // Numbers typed and then unticked are a service switched off, with the numbers kept.
  const dropped = press(patched(asked, 'other', { slowBudget: '5' }), 'other', 'latency', false)
  assert.deepEqual([targetIssues(dropped), rowSide(dropped, dropped[2], 'latency').ticked, targetsOf(dropped)[2].slowExcluded, dropped[2].slowBudget], [[], false, true, '5'])
})

test('a tick pressed and pressed again leaves a service as it was, and counted when All services is', () => {
  for (const objective of ['error', 'latency']) {
    const all = { errorExcluded: true, slowExcluded: true }
    // One that inherits, one switched off by hand, one with a target of its own.
    for (const service of [{ ...blank, id: 'other' }, { ...blank, id: 'other', errorExcluded: true, slowExcluded: true }, { ...PAY, id: 'other', slowBudget: 5 }]) {
      const rows = rowsWith(all, [service])
      const { ticked } = rowSide(rows, rows[2], objective)
      const back = press(press(rows, 'other', objective, !ticked), 'other', objective, ticked)
      assert.deepEqual(targetsOf(back), targetsOf(rows), `${objective} ${JSON.stringify(service)}`)
      assert.equal(rowsDiffer(back, rows), false, 'so Cancel has nothing to ask about')
      const counted = press(back, 'global', objective, true)
      assert.equal(rowSide(counted, counted[2], objective).ticked, !service.errorExcluded, 'All services counted again')
      // And there an unticked one is switched off, whatever was asked before.
      const asked = press(press(rows, 'other', objective, true), 'global', objective, true)
      const off = press(asked, 'other', objective, false)
      assert.equal(rowSide(off, off[2], objective).ticked, false)
    }
  }
})

test('a form nothing would be stored from is not changed', () => {
  const rows = rowsWith({}, [PAY])
  const off = press(rows, 'global', 'error', false)
  assert.equal(rowsDiffer(off, rows), true)
  assert.deepEqual(press(off, 'global', 'error', true), rows, 'All services unticked and ticked again')
  assert.equal(rowsDiffer(patched(rows, 'other', { errorBudget: '0.' }), rows), true, 'half a number is something typed')
})

test('with All services counted a tick is only a tick', () => {
  const rows = rowsWith({}, [{ ...PAY, errorExcluded: true }])
  assert.deepEqual(rowSide(rows, rows[1], 'error'), { ticked: false, orphaned: false }, 'switched off here, not left behind')
  const on = press(rows, 'pay', 'error', true)
  assert.deepEqual([rowSide(on, on[1], 'error'), targetIssues(on)], [{ ticked: true, orphaned: false }, []])
  const blankBox = press(rows, 'other', 'error', false)
  assert.deepEqual(targetIssues(press(blankBox, 'other', 'error', true)), [], 'and a blank inherits again')
})
