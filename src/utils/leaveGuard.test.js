// The leave guard (leaveGuard.js): with nothing registered, leaving is
// immediate; with a guard, the guard decides; and removing an old guard never
// removes the one registered after it. Then the browser's Back: a form keeps
// track of the copy of its entry it stands on, and never steps off the app.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formHistory, hasPageBefore, setLeaveGuard, requestLeave, hasLeaveGuard } from './leaveGuard'

test('with nothing to lose, leaving is immediate', () => {
  let left = 0
  requestLeave(() => { left++ })
  assert.equal(left, 1)
  assert.equal(hasLeaveGuard(), false)
})

test('a registered guard is asked instead, and leaves only if it says so', () => {
  let asked = null
  let left = 0
  const remove = setLeaveGuard((proceed) => { asked = proceed })
  requestLeave(() => { left++ })
  assert.equal(left, 0)
  asked()
  assert.equal(left, 1)
  remove()
  assert.equal(hasLeaveGuard(), false)
})

test('removing an old guard leaves the newer one in place', () => {
  const removeOld = setLeaveGuard(() => {})
  const removeNew = setLeaveGuard(() => {})
  removeOld()
  assert.equal(hasLeaveGuard(), true)
  removeNew()
  assert.equal(hasLeaveGuard(), false)
})

// A tab of the browser: entries, a place among them, and steps that land later,
// as the browser's do. `outside` is a page that is not the app's: landing on it
// is having left. `idx` is what the router writes on its entries.
function tab(...before) {
  const entries = before.map((path, i) => ({ path, state: path === 'outside' ? null : { idx: i - before.filter(p => p === 'outside').length } }))
  let at = entries.length - 1
  const pending = []
  let heard = []
  const win = {
    location: { get pathname() { return entries[at].path }, get href() { return entries[at].path } },
    history: {
      get length() { return entries.length },
      get state() { return entries[at].state },
      pushState(state, _, path) { entries.splice(at + 1, Infinity, { path, state }); at++ },
      replaceState(state, _, path) { entries[at] = { path, state } },
      go(n) { pending.push(n) },
      back() { pending.push(-1) },
    },
    addEventListener: (_, fn, opts) => { heard.push({ fn, once: opts?.once }) },
  }
  return {
    win,
    /** What the router does to follow a link: a page after this one, or in its place. */
    push: path => win.history.pushState({ idx: win.history.state.idx + 1 }, '', path),
    replace: (path) => { entries[at] = { path, state: { idx: win.history.state.idx } } },
    press(n) { win.history.go(n); this.settle() },
    /** The page is new, its entries are not. */
    reload() { heard = [] },
    settle() {
      while (pending.length) {
        const to = at + pending.shift()
        if (to < 0 || to >= entries.length || to === at) continue
        at = to
        if (entries[at].path === 'outside') return
        const now = heard
        heard = heard.filter(h => !h.once)
        for (const h of now) h.fn({ state: entries[at].state })
      }
    },
    get here() { return entries[at].path },
    get trail() { return entries.slice(0, at + 1).map(e => e.path) },
  }
}

// The form as useLeaveGuard wires it: a change stands it on its copy, and the
// reader's Back asks while there is a change to lose.
function formOn(browser, options) {
  const history = formHistory(browser.win, options)
  const form = {
    history, dirty: false, done: false, asked: 0,
    type() { form.dirty = true; history.cover() },
    undo() { form.dirty = false },
    leave(go, options) { form.done = true; history.leave(go, options); browser.settle() },
  }
  browser.win.addEventListener('popstate', (e) => {
    if (!history.landed(e) || form.done || !form.dirty) return
    history.cover()
    form.asked++
  })
  return form
}

const FORM = '/synthetic/20/edit'
const WAYS_IN = [
  ['from inside the app', ['outside', '/synthetic', '/synthetic/20', FORM]],
  ['by its address, after another site', ['outside', FORM]],
  ['by its address, in a new tab', [FORM]],
]

test('changed, changed back, stepped back from and changed again, a form is still left by its own way out', () => {
  for (const [how, before] of WAYS_IN) {
    for (const [where, go, trail] of [
      ['Save', b => () => b.replace('/synthetic/20'), [...before.slice(0, -1), '/synthetic/20']],
      ['a crumb', b => () => b.push('/synthetic'), [...before, '/synthetic']],
    ]) {
      const browser = tab(...before)
      const form = formOn(browser)
      form.type()
      form.undo()
      browser.press(-1)
      assert.equal(browser.here, FORM, `${how}: the copy took the press`)
      form.type()
      form.leave(go(browser))
      assert.deepEqual(browser.trail, trail, `${how}: ${where}, with no copy left behind`)
    }
  }
})

test('Back always asks while there is something to lose, however often it is pressed', () => {
  for (const [how, before] of WAYS_IN) {
    const browser = tab(...before)
    const form = formOn(browser)
    form.type()
    form.undo()
    browser.press(-1)
    assert.equal(form.asked, 0, `${how}: nothing to ask yet`)
    form.type()
    for (const n of [1, 2, 3]) {
      browser.press(-1)
      assert.deepEqual([browser.here, form.asked], [FORM, n], how)
    }
    assert.equal(browser.trail.length, before.length + 1, `${how}: one copy, not three`)
    assert.equal(form.history.alone, before.length === 1, how)
    // Leave, said to the dialog: on to what was open before the form.
    if (!form.history.alone) {
      form.leave(() => browser.win.history.back())
      assert.equal(browser.here, before.at(-2), how)
    }
  }
})

test('Forward onto the copy is standing on it again', () => {
  const browser = tab(...WAYS_IN[0][1])
  const form = formOn(browser)
  form.type()
  form.undo()
  browser.press(-1)
  assert.equal(form.history.covered, false)
  browser.press(1)
  assert.equal(form.history.covered, true)
  form.type()
  form.leave(() => browser.replace('/synthetic/20'))
  assert.deepEqual(browser.trail, ['outside', '/synthetic', '/synthetic/20', '/synthetic/20'])
})

test('a form reloaded on its copy knows it, and takes it off on the way out', () => {
  const browser = tab(...WAYS_IN[0][1])
  formOn(browser).type()
  browser.reload()
  const form = formOn(browser, { reloaded: true })
  assert.equal(form.history.covered, true)
  form.type()
  form.leave(() => browser.replace('/synthetic/20'))
  assert.deepEqual(browser.trail, ['outside', '/synthetic', '/synthetic/20', '/synthetic/20'])
})

test('a form that returns to the page it was opened from goes back to it, so the next Back is not dead', () => {
  const nowhere = () => assert.fail('there is a page to go back to')
  for (const changed of [false, true]) {
    const browser = tab(...WAYS_IN[0][1])
    const form = formOn(browser)
    if (changed) form.type()
    form.leave(nowhere, { back: true })
    assert.deepEqual(browser.trail, ['outside', '/synthetic', '/synthetic/20'])
    browser.press(-1)
    assert.equal(browser.here, '/synthetic')
  }
  // Opened by its address there is no page of the app to go back to.
  for (const [, before] of WAYS_IN.slice(1)) {
    const browser = tab(...before)
    const form = formOn(browser)
    form.type()
    assert.equal(hasPageBefore(browser.win), false)
    form.leave(() => browser.replace('/synthetic/20'), { back: true })
    assert.deepEqual(browser.trail, [...before.slice(0, -1), '/synthetic/20'])
  }
})

// A step the form took itself, and one that has already left it, are not the
// reader's Back: asking then would be a second question, on another page.
test('only the reader\'s own Back or Forward lands on the form', () => {
  const heard = (browser, history) => {
    const out = []
    browser.win.addEventListener('popstate', e => out.push(history.landed(e)))
    return out
  }
  const browser = tab(...WAYS_IN[0][1])
  const history = formHistory(browser.win)
  const landed = heard(browser, history)
  history.cover()
  browser.press(-1)
  assert.deepEqual(landed, [true], 'off its copy, on to itself')
  browser.press(-1)
  assert.deepEqual([browser.here, landed.at(-1)], ['/synthetic/20', false], 'already on the page behind')

  const other = tab(...WAYS_IN[0][1])
  const own = formHistory(other.win)
  const steps = heard(other, own)
  own.cover()
  own.leave(() => other.replace('/synthetic/20'))
  other.settle()
  assert.deepEqual(steps, [false], 'its own step off the copy')
})

test('a form reached by Forward, on the copy a saved one left ahead, still asks and still leaves', () => {
  const browser = tab('outside', '/synthetic', '/synthetic/new')
  const first = formOn(browser)
  first.type()
  first.leave(() => browser.replace('/synthetic/25'))
  browser.press(1)
  assert.equal(browser.here, '/synthetic/new', 'its copy is still ahead')

  browser.reload()
  const form = formOn(browser)
  form.type()
  browser.press(-1)
  assert.deepEqual([browser.here, form.asked], ['/synthetic/new', 1])
  form.leave(() => browser.win.history.back())
  assert.deepEqual(browser.trail, ['outside', '/synthetic', '/synthetic/25'])
})

test('leaving twice over leaves once', () => {
  const browser = tab(...WAYS_IN[0][1])
  const form = formOn(browser)
  form.type()
  let left = 0
  form.history.leave(() => { left++ })
  form.history.leave(() => { left++ })
  browser.settle()
  assert.equal(left, 1)
  assert.equal(browser.here, FORM)
})
