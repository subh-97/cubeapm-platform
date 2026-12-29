// What a script's page says and which picture it shows, over the seed's runs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MONITORS, MONITORS_NOW, latestRun, scriptRuns } from '@/data/monitors'
import { ACTIONS, HIDDEN, everyText, failureText, pageAt, runPlace, scriptText, stepText, stoppedThere } from './script.js'

const checkout = MONITORS.find(m => m.id === 9)
const login = MONITORS.find(m => m.id === 10)
const week = m => scriptRuns(m, { from: MONITORS_NOW - 7 * 86400, to: MONITORS_NOW + 60 })

test('every step reads as a line, and a hidden value is not in it', () => {
  assert.deepEqual(checkout.steps.map(stepText).slice(0, 3), ['Open shop.cubedemo.com', 'Type “headphones” in Search', 'Click Halden wireless headphones'])
  assert.equal(stepText({ action: 'type', target: 'Password', value: 'x', secret: true }), `Type “${HIDDEN}” in Password`)
  for (const action of Object.keys(ACTIONS)) assert.match(stepText({ action, target: 'thing', value: 'v' }), /^[A-Z].*thing/, action)
  assert.deepEqual([60, 300].map(everyText), ['every minute', 'every 5 minutes'])
  assert.equal(scriptText(login), 'Browser script, 5 steps from https://shop.cubedemo.com/login, every 5 minutes')
})

test('a failure is told by what the run recorded: the call, its code and its wait', () => {
  const run = latestRun(checkout)
  const { detail } = run.steps[6]
  const { expected, seen } = failureText(run)
  assert.equal(expected, 'The page says “Order confirmed”.')
  assert.ok(seen.startsWith(`Payment did not go through. ${detail.endpoint} on ${detail.service} answered ${detail.code} after `))
  assert.ok(detail.afterMs <= run.steps[6].ms, 'the call is part of the step')
  assert.equal(failureText(week(checkout).find(r => r.ok)), null)
  const unopened = week(checkout).find(r => r.failedStep === 1)
  assert.ok(unopened, 'one or two in the week')
  assert.deepEqual([failureText(unopened).expected, unopened.state], ['shop.cubedemo.com opens.', 'down'])
  assert.deepEqual([pageAt(unopened, 1).kind, pageAt(unopened, 1).note, pageAt(unopened, 5).reached], ['none', 'The page did not open.', false])
})

test('how often it stopped there is counted from the first run that did, this one included', () => {
  const run = latestRun(checkout)
  const { failed, of, since } = stoppedThere(checkout, run)
  const same = scriptRuns(checkout, { from: since, to: MONITORS_NOW + 60 })
  assert.equal(of, same.length)
  assert.equal(failed, same.filter(r => r.failedStep === run.failedStep).length)
  assert.ok(failed > 1 && !same.at(-1).ok)
})

test('each step shows the shop\'s page as it was then, and the same picture every time', () => {
  const passed = week(checkout).find(r => r.ok)
  const screens = passed.steps.map((_, i) => pageAt(passed, i + 1).screen)
  assert.equal(new Set(screens).size > 3, true, screens.join())
  assert.equal(screens[6], screens[7], 'paying lands where the last step looks')
  const run = latestRun(checkout)
  assert.deepEqual([pageAt(run, 7).screen, pageAt(run, 7).state.failed, pageAt(run, 7).url], ['checkout', true, 'https://shop.cubedemo.com/checkout'])
  assert.deepEqual([pageAt(run, 8).n, pageAt(run, 8).reached], [7, false], 'one it never got to shows where it stopped')
  assert.equal(pageAt(run, 7), pageAt(run, 7))
  assert.match(runPlace(run), /^[A-Z]/)
})

test('an address that answered a wrong code opened nothing, and is not said to be silent', () => {
  const target = 'https://payment.cubedemo.com/actuator/health'
  const run = latestRun({ ...login, id: 91, url: target, steps: [{ id: 1, action: 'open', target }, { id: 2, action: 'expectText', target: 'ok' }] })
  assert.equal(run.state, 'unhealthy')
  assert.equal(pageAt(run, 1).note, 'It answered 503, so there was no page to show.')
})

test('a hidden search has no picture: what it found would say what it was', () => {
  const run = latestRun({ ...checkout, steps: checkout.steps.map(s => (s.action === 'type' && s.target === 'Search' ? { ...s, secret: true } : s)) })
  const found = pageAt(run, 2)
  assert.deepEqual([found.kind, found.url], ['none', `https://shop.cubedemo.com/search?q=${HIDDEN}`])
  assert.match(found.note, /hidden/)
  assert.equal(pageAt(run, 3).kind, 'shop')
  for (const { n } of run.steps.map((_, i) => ({ n: i + 1 }))) assert.ok(!JSON.stringify(pageAt(run, n)).includes('q=headphones'))
})

test('a script about another site has its steps and no picture', () => {
  const elsewhere = { ...login, id: 90, url: 'https://docs.cubeapm.com', steps: [{ id: 1, action: 'open', target: 'https://docs.cubeapm.com' }, { id: 2, action: 'expectText', target: 'Install' }] }
  const run = latestRun(elsewhere)
  assert.ok(run.ok)
  assert.deepEqual([pageAt(run, 2).kind, pageAt(run, 2).url], ['none', 'https://docs.cubeapm.com'])
})
