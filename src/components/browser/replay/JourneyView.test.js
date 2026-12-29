// The Journey as drawn: that the figures on the funnel, in the table and over
// the list are one count, that the steps are one choice for the keyboard, and
// that no colour of severity is spent on a bar.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { REFERENCE_WINDOW, resolveWindow } from '@/data/timeWindow'
import { fmtShare, journeyForWindow } from '@/data/replayJourney'
import { REPLAY_TAB, browserUrl, parseBrowserSearch } from '@/utils/browserUrl'
import JourneyView from './JourneyView.jsx'

const WEB = 'cubedemo-web'
const placeOf = search => parseBrowserSearch(`service=${WEB}&tab=${REPLAY_TAB}&replay=journey${search}`)
const render = ({ search = '', range = '1h', ...props } = {}) => {
  const place = placeOf(search)
  const timeRange = { kind: 'preset', value: range }
  const win = range === '1h' ? REFERENCE_WINDOW : resolveWindow(timeRange)
  return renderToStaticMarkup(createElement(JourneyView, {
    appId: WEB, win, timeRange, place, onPlace() {}, placeHref: patch => browserUrl({ ...place, ...patch }),
    agentConfig: null, onOpenTrace() {}, onOpenSettingsTab() {}, setToast() {}, ...props,
  }))
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const radios = html => [...html.matchAll(/<button type="button" role="radio" aria-checked="(true|false)" aria-label="([^"]*)" tabindex="(-?\d)"/g)]
  .map(([, on, label, tab]) => ({ on: on === 'true', label, tab }))
const n = v => v.toLocaleString('en-US')
const HOUR = journeyForWindow(REFERENCE_WINDOW, WEB)

test('the funnel is five steps, one of them chosen and the only Tab stop', () => {
  for (const [search, chosen] of [['', 'Checkout'], ['&step=cart', 'Cart'], ['&step=paid', 'Paid']]) {
    const steps = radios(render({ search }))
    assert.deepEqual(steps.map(s => s.label.split(':')[0]), ['Visit', 'Product', 'Cart', 'Checkout', 'Paid'])
    assert.deepEqual(steps.filter(s => s.on).map(s => s.label.split(':')[0]), [chosen])
    assert.deepEqual(steps.map(s => s.tab), steps.map(s => (s.on ? '0' : '-1')))
  }
})

test('a step says its figures and the previous period\'s, to a reader and to a screen reader', () => {
  const html = render()
  const labels = radios(html).map(s => s.label.replace(/&lt;/g, '<'))
  HOUR.steps.slice(1, 4).forEach((s, i) => {
    const was = `${fmtShare(s.prev.leftPct)} in the previous hour.`
    assert.ok(labels[i + 1].startsWith(`${s.label}: ${n(s.reached)} sessions, ${fmtShare(s.share)} of visits. ${fmtShare(s.leftPct)} left here, `), labels[i + 1])
    assert.ok(labels[i + 1].endsWith(was), labels[i + 1])
  })
  assert.match(labels[3], /Up from /)
  assert.match(labels[4], /^Paid: [\d,]+ sessions, \d+% of visits\. \d+% paid, \d+% in the previous hour\.$/)
})

test('what is drawn is what is counted: band and hatching together are the bar', () => {
  const html = render()
  const flows = [...html.matchAll(/class="jrn-left" style="flex-grow:(\d+)"><\/span><span class="jrn-on" style="flex-grow:(\d+)"/g)]
  assert.deepEqual(flows.map(([, left, on]) => [Number(left), Number(on)]), HOUR.steps.slice(0, 4).map(s => [s.left, s.went]))
})

test('it opens on the step with news, says why, and offers a session that shows it', () => {
  const html = render()
  const { left, payFailed, rows } = HOUR.steps[3]
  assert.ok(text(html).includes(`Of the ${left} who left there, ${payFailed} saw a payment fail.`))
  const shown = rows.find(r => r.payFailures > 0)
  assert.ok(html.includes(`href="${browserUrl({ ...placeOf(''), session: shown.id }).replace(/&/g, '&amp;')}"`), 'the link opens one of them')
  assert.ok(text(html).includes(`Sessions that left at Checkout ${left} sessions`))
})

test('the list under a step is that step\'s, and each row opens its session', () => {
  for (const step of HOUR.steps) {
    const html = render({ search: `&step=${step.id}` })
    const title = step.id === 'paid' ? 'Sessions that paid' : `Sessions that left at ${step.label}`
    assert.ok(text(html).includes(`${title} ${n(step.rows.length)} sessions`), title)
    for (const r of step.rows.slice(0, 20)) assert.ok(html.includes(`session=${r.id}`), r.id)
  }
})

test('with no news there is no notice, and a line says where most leave', () => {
  const html = render({ range: '7d' })
  assert.doesNotMatch(html, /home-nudge/)
  assert.doesNotMatch(html, /jrn-figure"><span class="status-dot/)
  assert.match(text(html), /No step lost noticeably more people than in the previous 7 days\. Most leave at Product:/)
})

test('a range that reaches past the retention compares with nothing, and says so', () => {
  const to = REFERENCE_WINDOW.nowSec * 1000
  const range = { kind: 'absolute', from: to - 30 * 24 * 3600e3, to }
  const html = render({ win: resolveWindow(range), timeRange: range })
  assert.match(text(html), /No earlier recordings to compare/)
  assert.doesNotMatch(text(html), /Up from |Previous period is|in the previous/)
})

test('a range with nothing recorded says so and keeps the way back to the list', () => {
  const at = REFERENCE_WINDOW.nowSec * 1000 - 60 * 24 * 3600e3
  const html = render({ win: resolveWindow({ kind: 'absolute', from: at, to: at + 3600e3 }) })
  assert.match(text(html), /No recorded sessions/)
  assert.match(html, /aria-label="Show recordings as"/)
  assert.doesNotMatch(html, /role="radio"/)
})
