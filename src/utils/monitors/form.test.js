// The monitor form's drafts, its problems and what it says about a pattern
// (docs/monitors/DESIGN.md 3.3).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MONITORS } from '@/data/monitors'
import {
  COMMON_CODES, acceptedCodes, acceptsText, blankDraft, codesText, draftFromMonitor, isDirty, monitorFromDraft, validateMonitor,
} from './form.js'

const good = { ...blankDraft(), name: 'Checkout page', url: 'https://shop.example.com/health' }
const problemsOf = patch => Object.fromEntries(validateMonitor({ ...good, ...patch }).map(p => [p.field, p.message]))
const header = (key, value) => ({ key, value })

test('a filled form has nothing left to finish, and an empty one says what', () => {
  assert.deepEqual(validateMonitor(good), [])
  assert.deepEqual(validateMonitor(blankDraft()), [
    { field: 'name', message: 'Give the monitor a name.' },
    { field: 'url', message: 'Enter the address to check.' },
  ])
})

test('the address has to be a whole http or https one', () => {
  const full = 'Enter a full address starting with http:// or https://.'
  for (const url of ['shop.example.com', 'ftp://shop.example.com', 'https://', 'https:/shop', 'http:///health', 'mailto:ops@cubedemo.example', '//shop.example.com']) {
    assert.deepEqual(problemsOf({ url }), { url: full }, url)
  }
  for (const url of ['http://localhost:3000', '  https://shop.example.com/a?b=c  ', 'HTTPS://SHOP.EXAMPLE.COM']) assert.deepEqual(problemsOf({ url }), {}, url)
})

test('the pattern has to compile and to match some status code', () => {
  assert.deepEqual(problemsOf({ codes: ' ' }), { codes: 'Enter the status codes that count as up, for example "2.." or "200".' })
  assert.deepEqual(problemsOf({ codes: '2(' }), { codes: 'This is not a valid regular expression.' })
  assert.deepEqual(problemsOf({ codes: '20' }), { codes: 'No status code matches this, so the monitor could never be up.' })
  assert.deepEqual(problemsOf({ codes: '418' }), {}, 'an uncommon code is still a code')
})

test('a header row is whole, legal and said once; an empty one is ignored', () => {
  const headers = [
    header('', ''), header('', 'secret'), header('X-Key', ' '), header('X Key', 'a'), header('X-Env', 'demo'), header('x-env', 'live'),
  ]
  assert.deepEqual(problemsOf({ headers }), {
    'header-1': 'Name this header, or remove the row.',
    'header-2': 'Give this header a value, or remove the row.',
    'header-3': 'Use only plain letters, digits and marks like "-", "_" and "." in a header name.',
    'header-5': 'This header is already in the list.',
  })
})

test('a header may have any name HTTP allows', () => {
  for (const key of ['X_Api_Key', 'x.token', 'X-Api-Key', "a!#$%&'*+.^_`|~-9"]) assert.deepEqual(problemsOf({ headers: [header(key, 'v')] }), {}, key)
  for (const key of ['X Key', 'X:Key', 'Clé', 'X(Key)', 'X/Key', 'X"Key"', 'X\tKey']) assert.deepEqual(Object.keys(problemsOf({ headers: [header(key, 'v')] })), ['header-0'], key)
})

test('problems come in the order the fields stand on screen', () => {
  const all = validateMonitor({ ...blankDraft(), headers: [header('', 'x')], codes: '' })
  assert.deepEqual(all.map(p => p.field), ['name', 'url', 'header-0', 'codes'])
})

test('what a pattern accepts is judged on the whole code, as a check judges it', () => {
  assert.deepEqual(acceptedCodes('2..'), { ok: true, common: [200, 201, 204], any: true })
  assert.deepEqual(acceptedCodes('200|503').common, [200, 503])
  assert.deepEqual(acceptedCodes('20').common, [], 'half a code is not a match')
  assert.deepEqual(acceptedCodes('418'), { ok: true, common: [], any: true })
  assert.deepEqual(acceptedCodes('['), { ok: false, common: [], any: false })
})

test('the line under the pattern lists six codes at most and says what the rest read', () => {
  assert.equal(acceptsText('2..'), 'Accepts 200, 201, 204. Any other answer reads Unhealthy.')
  assert.equal(acceptsText('[23]..|40[01]'), 'Accepts 200, 201, 204, 301, 302, 304 and 2 more common codes. Any other answer reads Unhealthy.')
  assert.equal(acceptsText('[23]..|400'), 'Accepts 200, 201, 204, 301, 302, 304 and 1 more common code. Any other answer reads Unhealthy.')
  assert.equal(acceptsText('418'), 'Accepts no common status code.')
  for (const broken of ['', '[', '20']) assert.equal(acceptsText(broken), null, 'the problem is said in its place')
  assert.equal(acceptedCodes('...').common.length, COMMON_CODES.length)
})

test('a pattern is written as the codes it accepts, or as it is when that is clearer', () => {
  const said = { 200: '200', '2..': '200-299', '200|201': '200-201', '200|503': '200, 503', '2..|3..': '200-399', '2..|40[13]': '200-299, 401, 403' }
  for (const [pattern, words] of Object.entries(said)) assert.equal(codesText(pattern), words)
  for (const scattered of ['.0.', '[', '20']) assert.equal(codesText(scattered), scattered)
})

test('a monitor goes through the form and back unchanged', () => {
  for (const m of MONITORS) assert.deepEqual(monitorFromDraft(draftFromMonitor(m), m), m, m.name)
})

test('a new monitor is asked for with GET, trimmed, and in a group', () => {
  assert.deepEqual(monitorFromDraft({ name: ' A ', group: ' ', url: ' https://a.example ', codes: ' 200 ', headers: [header('', ''), header(' X-Key ', ' v ')] }), {
    name: 'A', group_name: 'Default Group', method: 'GET', url: 'https://a.example', headers: { 'X-Key': 'v' }, success_codes_regex: '200',
  })
})

test('a clone copies everything but its name, its id and its past', () => {
  const paused = MONITORS.find(m => m.status === 'PAUSED')
  const copy = monitorFromDraft(draftFromMonitor(paused, { clone: true }))
  assert.equal(copy.name, `Copy of ${paused.name}`)
  assert.equal(copy.url, paused.url)
  for (const key of ['id', 'status', 'pauses', 'versions']) assert.equal(key in copy, false, `${key} is not copied`)
})

test('only a real change is one: an added header row nobody filled is not', () => {
  assert.equal(isDirty(good, { ...good }), false)
  assert.equal(isDirty({ ...good, headers: [header('', '')] }, good), false)
  assert.equal(isDirty({ ...good, headers: [header('X-Key', '')] }, good), true)
  assert.equal(isDirty({ ...good, group: 'Shop' }, good), true)
})
