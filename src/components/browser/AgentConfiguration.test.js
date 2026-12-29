// The Agent Configuration tab: what its form holds before anything is saved,
// what it refuses and in which words, and that what it saves is the shape
// data/replayConfig.js and the player's Privacy tab read.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { BROWSER_APPS } from '@/data/browser'
import { REPLAY_DEFAULTS, REPLAY_LOG_LEVELS, REPLAY_STORAGE, replayConfigFor, replayIsOn } from '@/data/replayConfig'
import BrowserSettings from './BrowserSettings.jsx'
import { draftOf, isChanged, problemsOf, recordedText, settingsOf } from './agentConfig'

const [web, admin] = BROWSER_APPS
const noop = () => {}
const render = props => renderToStaticMarkup(createElement(BrowserSettings, {
  tab: 'Agent Configuration', apps: BROWSER_APPS, appId: web.id, agentConfig: {}, setAgentConfig: noop, setToast: noop, ...props,
}))
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const valueOf = (html, name) => html.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`))?.[1]
const isOn = (html, name) => /checked=""/.test(html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))[0])

test('it opens on the defaults, in production\'s words, and says who a change is for', () => {
  const html = render()
  const t = text(html)
  for (const said of [
    'Session sample rate', 'Percent of sessions to collect. 0 is off, 100 is every session.',
    'Replay sample rate', 'Percent of collected sessions to record as replays. 0 is off, 100 is every session.',
    'Replay sample rate for sessions with errors', 'Percent of the other sessions to record from their first error on.',
    'Mask form fields', 'Mask all text', 'Selectors to mask', 'Selectors to block', 'Keep recordings for',
    REPLAY_STORAGE.location, web.name, 'Changes apply to new sessions. Recordings already made stay as they are.',
  ]) assert.ok(t.includes(said), said)
  assert.equal(valueOf(html, 'sessionSampleRate'), String(REPLAY_DEFAULTS.sessionSampleRate))
  assert.equal(valueOf(html, 'replaySampleRate'), String(REPLAY_DEFAULTS.replaySampleRate))
  assert.equal(valueOf(html, 'errorReplaySampleRate'), String(REPLAY_DEFAULTS.errorReplaySampleRate))
  assert.equal(valueOf(html, 'retentionDays'), String(REPLAY_DEFAULTS.retentionDays))
  assert.deepEqual(['logs', 'maskFields', 'maskAllText'].map(k => isOn(html, k)), [true, true, false])
  assert.match(html, /<textarea[^>]*name="maskSelectors"[^>]*>\[data-private\]<\/textarea>/)
  assert.match(html, /<textarea[^>]*name="blockSelectors"[^>]*>\.card-frame<\/textarea>/)
  assert.doesNotMatch(html, /aria-invalid/, 'nothing is wrong before anything is typed')
})

test('every control has a label, and its help is tied to it', () => {
  const html = render()
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]))
  for (const [, id] of html.matchAll(/<label[^>]*for="([^"]+)"/g)) assert.ok(ids.has(id), id)
  for (const [, list] of html.matchAll(/aria-describedby="([^"]+)"/g)) for (const id of list.split(' ')) assert.ok(ids.has(id), id)
  const controls = [...html.matchAll(/<(input|textarea|select)([^>]*)>/g)].filter(m => !/role="switch"/.test(m[2]))
  for (const [, , attrs] of controls) assert.ok(html.includes(`for="${attrs.match(/ id="([^"]+)"/)[1]}"`), attrs)
})

test('what was saved for an app is what its form shows, and no other app\'s', () => {
  const saved = { ...REPLAY_DEFAULTS, replaySampleRate: 25, logs: false, maskAllText: true }
  const html = render({ agentConfig: { [web.id]: saved } })
  assert.equal(valueOf(html, 'replaySampleRate'), '25')
  assert.equal(isOn(html, 'maskAllText'), true)
  assert.doesNotMatch(html, /name="logLevel"/, 'no level is asked for logs that are not kept')
  const other = render({ agentConfig: { [web.id]: saved }, appId: admin.id })
  assert.equal(valueOf(other, 'replaySampleRate'), String(replayConfigFor(admin.id).replaySampleRate))
  assert.ok(text(other).includes('No session is recorded.'))
})

test('a form nobody touched gives back the settings it was opened on', () => {
  for (const app of BROWSER_APPS) assert.deepEqual(settingsOf(draftOf(replayConfigFor(app.id))), { ...replayConfigFor(app.id) })
})

test('a form is only worth asking about when it says something its settings do not', () => {
  for (const app of BROWSER_APPS) assert.equal(isChanged(draftOf(replayConfigFor(app.id)), replayConfigFor(app.id)), false, app.name)
  const draft = draftOf(REPLAY_DEFAULTS)
  // A slip that would be saved as what is there already loses nothing.
  for (const same of [{ replaySampleRate: ' 10 ' }, { retentionDays: '030' }, { maskSelectors: '[data-private]\n\n[data-private]' }]) {
    assert.equal(isChanged({ ...draft, ...same }, REPLAY_DEFAULTS), false, JSON.stringify(same))
  }
  // A number that will not do is still something that was typed.
  for (const other of [{ replaySampleRate: '0' }, { replaySampleRate: 'ten' }, { retentionDays: '' }, { logs: false }, { logLevel: 'error' }, { blockSelectors: '' }]) {
    assert.equal(isChanged({ ...draft, ...other }, REPLAY_DEFAULTS), true, JSON.stringify(other))
  }
  // Saved, the same form has nothing left to lose.
  const typed = { ...draft, replaySampleRate: ' 55 ', maskSelectors: '.name\n' }
  assert.equal(isChanged(typed, REPLAY_DEFAULTS), true)
  assert.equal(isChanged(typed, settingsOf(typed)), false)
})

test('what is typed becomes settings: numbers, and selectors one to a line', () => {
  const settings = settingsOf({
    ...draftOf(REPLAY_DEFAULTS), replaySampleRate: ' 12.5 ', retentionDays: '7', maskSelectors: ' .name \n\n.phone\n.name', blockSelectors: '',
  })
  assert.equal(settings.replaySampleRate, 12.5)
  assert.equal(settings.retentionDays, 7)
  assert.deepEqual(settings.maskSelectors, ['.name', '.phone'])
  assert.deepEqual(settings.blockSelectors, [])
  assert.equal(replayIsOn(settings), true)
  assert.ok(REPLAY_LOG_LEVELS.includes(settings.logLevel))
})

test('a number outside its range, or not one, is refused in a sentence', () => {
  const draft = draftOf(REPLAY_DEFAULTS)
  assert.deepEqual(problemsOf(draft), {})
  for (const ok of ['0', '100', '0.5', ' 20 ']) assert.deepEqual(problemsOf({ ...draft, replaySampleRate: ok }), {}, ok)
  for (const bad of ['', '-1', '101', '0,5', 'ten', '1e2']) {
    assert.deepEqual(problemsOf({ ...draft, replaySampleRate: bad }), { replaySampleRate: 'Enter a percentage from 0 to 100.' }, bad)
  }
  for (const bad of ['0', '366', '7.5', '']) {
    assert.deepEqual(problemsOf({ ...draft, retentionDays: bad }), { retentionDays: 'Enter a whole number of days from 1 to 365.' }, bad)
  }
  const readable = s => !s.includes('{')
  assert.deepEqual(problemsOf({ ...draft, blockSelectors: '.card-frame\n.pay {' }, readable), { blockSelectors: '“.pay {” is not a CSS selector.' })
})

test('the three rates are put together, since each is a share of what the last one leaves', () => {
  const said = (a, b, c) => recordedText({ sessionSampleRate: String(a), replaySampleRate: String(b), errorReplaySampleRate: String(c) })
  assert.equal(said(100, 10, 20), '10 of every 100 sessions are recorded from start to finish, and up to 18 more from their first error on.')
  assert.equal(said(50, 10, 20), '5 of every 100 sessions are recorded from start to finish, and up to 9 more from their first error on.')
  assert.equal(said(10, 10, 0), '1 of every 100 sessions is recorded from start to finish.')
  assert.equal(said(100, 0, 20), 'No session is recorded from its start, and up to 20 of every 100 from their first error on.')
  assert.equal(said(100, 0, 0), 'No session is recorded.')
  assert.equal(said(0, 10, 20), 'No session is collected, so none is recorded.')
  assert.equal(said('', 10, 20), '')
})
