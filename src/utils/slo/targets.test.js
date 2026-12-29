// Who decides a target (docs/slo/DESIGN.md 5.2). Risks: a level that is skipped
// or that leaks through one that said "not counted", and seconds shown as
// milliseconds. The forms that set a target are targetDrafts.test.js's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { downtimeTargetFor, serviceTargetFor, targetFor } from './targets'

const blank = { errorBudget: null, slowThreshold: null, slowBudget: null, downtimeBudget: null, errorExcluded: false, slowExcluded: false }
const GLOBAL = { ...blank, id: 'global', errorBudget: 0.5, slowThreshold: 0.25, slowBudget: 5, downtimeBudget: 0.1 }
const PAY = { ...blank, id: 'pay', errorBudget: 1, slowThreshold: 0.3 }
const EP = 'POST /v1/payments'
const own = { id: 1, service: 'pay', endpoint: EP, errorEnabled: true, errorBudget: 0.1, slowEnabled: true, slowThreshold: 0.5, slowBudget: 2 }
const at = (slos, sloTargets) => targetFor('pay', EP, { slos, sloTargets })

test('the nearest level that says anything decides, each number on its own', () => {
  const t = at([own], [GLOBAL, PAY])
  assert.deepEqual(t.error, { budget: 0.1, counted: true, from: 'endpoint' })
  assert.deepEqual(t.latency, { budget: 2, thresholdMs: 500, counted: true, from: 'endpoint' })
  assert.equal(t.slo, own)

  const service = at([], [GLOBAL, PAY])
  assert.deepEqual(service.error, { budget: 1, counted: true, from: 'service' })
  assert.deepEqual(service.latency, { budget: 5, thresholdMs: 300, counted: true, from: 'service' }, 'its threshold, everyone\'s budget')
  assert.equal(service.slo, null)

  assert.deepEqual(at([], [GLOBAL]).latency, { budget: 5, thresholdMs: 250, counted: true, from: 'global' })
  assert.equal(at([], [GLOBAL, { ...blank, id: 'pay' }]).error.from, 'global', 'a service with nothing set is not a level')
  assert.equal(targetFor('pay', 'GET /other', { slos: [own], sloTargets: [GLOBAL] }).error.budget, 0.5, 'an SLO is one endpoint\'s')
})

test('an objective without a target of its own inherits, whatever numbers its object still carries', () => {
  const t = at([{ ...own, errorEnabled: false, slowEnabled: false }], [GLOBAL, PAY])
  assert.deepEqual([t.error.budget, t.error.from, t.latency.thresholdMs, t.latency.from], [1, 'service', 300, 'service'])
  assert.equal(t.slo.id, 1, 'it still has an object, for its alerts')
})

test('"not counted" is an answer at any level, and an endpoint\'s own target overrides its service\'s', () => {
  const excluded = at([{ ...own, slowExcluded: true }], [GLOBAL, PAY]).latency
  assert.deepEqual(excluded, { budget: null, thresholdMs: 300, counted: false, from: 'endpoint' }, 'the threshold stays: the share is still shown')
  const services = [GLOBAL, { ...PAY, errorExcluded: true }]
  assert.deepEqual(at([], services).error, { budget: null, counted: false, from: 'service' })
  assert.deepEqual(at([own], services).error, { budget: 0.1, counted: true, from: 'endpoint' })
  const everyone = [{ ...GLOBAL, errorExcluded: true }, PAY]
  assert.equal(at([], everyone).error.counted, true, 'the service said otherwise')
  assert.deepEqual(targetFor('other', EP, { slos: [], sloTargets: everyone }).error, { budget: null, counted: false, from: 'global' })
  assert.equal(at([], []).error.counted, false, 'nobody set a target: nothing to judge')
  assert.equal(targetFor('pay', EP).latency.thresholdMs, null)
})

test('a level that is not counted ends the search and lends nothing, so a target that needed it is not counted', () => {
  const off = { ...GLOBAL, slowExcluded: true }
  const latency = service => serviceTargetFor('pay', { sloTargets: [off, { ...blank, id: 'pay', ...service }] }).latency
  assert.deepEqual(latency({ slowThreshold: 0.3 }), { budget: null, thresholdMs: 300, counted: false, from: 'global' }, 'how slow is slow, and nobody to say how many may be')
  assert.deepEqual(latency({ slowBudget: 5 }), { budget: null, thresholdMs: null, counted: false, from: 'global' }, 'how many may be slow, and nobody to say how slow')
  assert.deepEqual(latency({}), { budget: null, thresholdMs: null, counted: false, from: 'global' })
  assert.deepEqual(latency({ slowThreshold: 0.3, slowBudget: 5 }), { budget: 5, thresholdMs: 300, counted: true, from: 'service' }, 'a whole target of its own needs nobody')
  // The same under a service: its endpoints do not reach past it to everyone's budget.
  const under = targetFor('pay', EP, { slos: [{ ...own, slowBudget: null }], sloTargets: [GLOBAL, { ...PAY, slowExcluded: true }] }).latency
  assert.deepEqual(under, { budget: null, thresholdMs: 500, counted: false, from: 'service' })
})

test('the defaults on their own', () => {
  assert.deepEqual(serviceTargetFor('pay', { sloTargets: [GLOBAL, PAY] }).error, { budget: 1, counted: true, from: 'service' })
  assert.deepEqual(serviceTargetFor(null, { sloTargets: [GLOBAL, PAY] }).error, { budget: 0.5, counted: true, from: 'global' })
  assert.deepEqual(downtimeTargetFor({ sloTargets: [GLOBAL] }), { budget: 0.1 })
  assert.deepEqual(downtimeTargetFor({}), { budget: null })
})
