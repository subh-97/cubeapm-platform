// What a press does on the Monitors pages and in the rule editor. Saving,
// cancelling and deleting go back to the page behind when that is where they
// lead, so no Back seems dead and none lands on a monitor that is gone; and a
// header orders the monitors inside their groups.
//
// The pages render on the server, which has no presses and runs no effects. So
// the page an entry names is drawn with every component called in a wrapper of
// its own (as InfraView.test.js does), and the one handler a press would reach
// is called on the way past; the history under it is a tab's, kept here.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import React, { cloneElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { Router } from 'react-router-dom'
import { MONITORS_NOW, scriptRuns } from '@/data/monitors'
import { alertsStore } from '@/utils/alerts/store'
import MonitorsView from './MonitorsView.jsx'
import MonitorView from './MonitorView.jsx'
import MonitorEditorView from './MonitorEditorView.jsx'
import AlertsView from './AlertsView.jsx'
import AlertRuleView from './AlertRuleView.jsx'
import AlertEditorView from './AlertEditorView.jsx'

// The router refuses to go anywhere before its layout effect has run.
React.useLayoutEffect = (effect) => { effect() }

const noop = () => {}
const said = []
const common = { goHome: noop, setTimeRange: noop, setToast: (message) => { if (message) said.push(message.props?.text ?? message) }, onOpenLink: noop, timeRange: { kind: 'preset', value: '1h' } }

function pageAt(pathname) {
  const [, section, id, edit] = pathname.split('/')
  if (section === 'alerts' && !id) return <AlertsView {...common} />
  if (section === 'alerts' && id === 'new') return <AlertEditorView {...common} />
  if (section === 'alerts') return edit ? <AlertEditorView {...common} ruleId={id} /> : <AlertRuleView {...common} ruleId={id} />
  if (!id) return <MonitorsView {...common} />
  if (id === 'new' || edit) return <MonitorEditorView {...common} monitorId={edit ? id : null} />
  return <MonitorView {...common} monitorId={id} />
}

// A tab with these addresses opened in it, each from the one before, on the last.
function tab(...addresses) {
  const entries = addresses.map((href, idx) => ({ href, state: { idx, usr: null } }))
  let at = entries.length - 1
  let heard = []
  const put = (to, usr) => ({ href: typeof to === 'string' ? to : to.pathname + (to.search ?? ''), state: { idx: at, usr: usr ?? null } })
  const history = {
    get state() { return entries[at].state },
    get length() { return entries.length },
    go(n) {
      at += n
      assert.ok(entries[at], 'stepped off the app')
      const told = heard
      heard = []
      told.forEach(fn => fn({ state: entries[at].state }))
    },
  }
  globalThis.window = {
    history,
    location: { origin: 'https://apm.test', get pathname() { return entries[at].href.split('?')[0] } },
    addEventListener: (type, fn) => { if (type === 'popstate') heard.push(fn) },
    removeEventListener: noop,
  }
  const navigator = {
    createHref: String,
    go: n => history.go(n),
    push(to, usr) { at++; entries.splice(at, entries.length, put(to, usr)) },
    replace(to, usr) { entries[at] = put(to, usr) },
  }
  return {
    navigator,
    // The page showing, and what Back would show after it.
    get trail() { return entries.slice(0, at + 1).map(e => e.href).reverse() },
    get location() {
      const [pathname, search = ''] = entries[at].href.split('?')
      return { pathname, search: search && `?${search}`, hash: '', key: String(at), state: entries[at].state.usr }
    },
  }
}

// Each press, as the handler it reaches: given an element's props, whether it did.
const PRESSES = {
  open: id => p => p.onOpen && p.groups && (p.onOpen(p.groups.flatMap(g => g.kids).find(r => r.id === id)), true),
  create: () => p => [p.children].flat().includes('New monitor') && p.onClick && (p.onClick(), true),
  cloneRow: id => p => p.onOpen && p.groups && (p.onAction('clone', p.groups.flatMap(g => g.kids).find(r => r.id === id)), true),
  edit: () => p => p.onAction && p.row && (p.onAction('edit'), true),
  clone: () => p => p.onAction && p.row && (p.onAction('clone'), true),
  copyLink: () => p => p.onAction && p.row && (p.onAction('copyLink'), true),
  save: () => p => p.onSubmit && (p.onSubmit({ preventDefault: noop }), true),
  // The form is still up, and hears the second, until the history has moved.
  saveTwice: () => p => p.onSubmit && (p.onSubmit({ preventDefault: noop }), p.onSubmit({ preventDefault: noop }), true),
  // Another tab deletes what the form is open on, and then Save is pressed.
  saveGone: id => p => p.onSubmit && (alertsStore().actions.removeMonitor(id), p.onSubmit({ preventDefault: noop }), true),
  cancel: () => p => p.children === 'Cancel' && p.onClick && (p.onClick(), true),
  editRule: () => p => p.onEdit && (p.onEdit(), true),
  saveRule: () => p => p.children === 'Save changes' && (p.onClick(), true),
  createRuleTwice: () => p => p.children === 'Save rule' && (p.onClick(), p.onClick(), true),
  saveRuleGone: id => p => p.children === 'Save changes' && (alertsStore().actions.remove(id), p.onClick(), true),
  openRule: id => p => p.handlers?.onOpenRule && (p.handlers.onOpenRule(id), true),
  rowRule: (action, id) => p => p.handlers?.onAction && (p.handlers.onAction({ id }, action), true),
  crumb: href => p => p.href === href && p.onClick && (p.onClick({ button: 0, preventDefault: noop, stopPropagation: noop }), true),
  // Pressed until the arrow is as asked.
  sort: (key, dir) => p => p.sortKey === key && ((p.sort?.key === key && p.sort.dir === dir) || (p.onToggle(key), false)),
  // Asked first: the dialog the first press opens is drawn by the second pass.
  delete: () => p => (p.onConfirm ? (p.onConfirm(), true) : p.onAction && (p.row || p.view) && (p.onAction('delete'), false)),
}

function press(t, name, ...args) {
  const reach = PRESSES[name](...args)
  let done = false
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk)
    if (!isValidElement(node)) return node
    const { type, props, key } = node
    if (!done) done = reach(props) === true
    if (typeof type === 'function' && !type.prototype?.isReactComponent) return <Unfold key={key} el={node} />
    if (props.children == null) return node
    const kids = walk(props.children)
    return Array.isArray(kids) ? cloneElement(node, undefined, ...kids) : cloneElement(node, undefined, kids)
  }
  function Unfold({ el }) {
    return walk(el.type(el.props))
  }
  const { pathname } = t.location
  const html = renderToStaticMarkup(<Router location={t.location} navigator={t.navigator}>{walk(pageAt(pathname))}</Router>)
  assert.ok(done, `${name} on ${pathname}`)
  return html
}

function walk(opened, ...presses) {
  alertsStore().actions.reset()
  const t = tab(...opened)
  for (const p of presses) press(t, ...[p].flat())
  return t.trail
}

test('a form goes back to the page it was opened from', () => {
  const list = '/synthetic?q=s'
  assert.deepEqual(walk([list], ['open', 23], 'edit', 'cancel'), ['/synthetic/23', list])
  assert.deepEqual(walk([list], ['open', 23], 'edit', 'save'), ['/synthetic/23', list])
  assert.deepEqual(walk([list], 'create', 'cancel'), [list])
  assert.deepEqual(walk([list], ['open', 23], 'clone', 'cancel'), ['/synthetic/23', list])
  // Made: the new monitor stands where the form did.
  assert.deepEqual(walk([list], ['open', 23], 'clone', 'save'), ['/synthetic/25', '/synthetic/23', list])
  // Its crumb is its Cancel, when that is the page behind it.
  assert.deepEqual(walk([list], ['open', 23], 'edit', ['crumb', '/synthetic/23']), ['/synthetic/23', list])
  assert.deepEqual(walk(['/synthetic/23/edit'], ['crumb', '/synthetic/23']), ['/synthetic/23', '/synthetic/23/edit'])
  // Opened by its address, there is nothing behind it to go back to.
  assert.deepEqual(walk(['/synthetic/23/edit'], 'cancel'), ['/synthetic/23'])
  assert.deepEqual(walk(['/synthetic/23/edit'], 'save'), ['/synthetic/23'])
})

test('deleting from the page goes back to the list it was opened from, and never leaves the monitor behind', () => {
  const list = '/synthetic?q=store'
  assert.deepEqual(walk(['/home', list], ['open', 23], 'delete'), [list, '/home'])
  assert.deepEqual(walk([list], ['open', 23], 'edit', 'save', 'delete'), [list])
  assert.deepEqual(walk([list], ['cloneRow', 23], 'save', 'delete'), [list], 'made from the list, the new one knows it')
  // Opened from somewhere else, the list takes its place.
  assert.deepEqual(walk(['/alerts/426', '/synthetic/15'], 'delete'), ['/synthetic', '/alerts/426'])
  assert.deepEqual(walk([list], ['open', 23], 'clone', 'save', 'delete'), ['/synthetic', '/synthetic/23', list])
  assert.equal(alertsStore().getState().monitors.some(m => m.id === 25), false)
  alertsStore().actions.reset()
})

// It left them out, so the run being shown to somebody opened as the latest.
test('Copy link on a script\'s page takes the run and the step on screen with it', () => {
  const copied = []
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: (link) => { copied.push(link); return Promise.resolve() } } } })
  alertsStore().actions.reset()
  // Of a site nobody can draw: a picture is measured, and nothing is laid out here.
  const flow = alertsStore().getState().monitors.find(m => m.id === 10)
  const steps = [{ id: 1, action: 'open', target: 'https://docs.cubeapm.com' }, { id: 2, action: 'expectText', target: 'Docs' }]
  const { monitor: { id } } = alertsStore().actions.saveMonitor({ ...flow, id: null, url: steps[0].target, steps })
  const [{ atSec }] = scriptRuns(alertsStore().getState().monitors.find(m => m.id === id), { from: MONITORS_NOW, to: MONITORS_NOW + 60 })
  for (const search of [`?run=${atSec}&step=1`, '?step=2', '?run=1&step=2', '']) press(tab(`/synthetic/${id}${search}`), 'copyLink')
  assert.deepEqual(copied, [`?run=${atSec}&step=1`, '?step=2', '', ''].map(search => `https://apm.test/synthetic/${id}${search}`))
  alertsStore().actions.reset()
})

test('one press too many of Save makes one monitor, and one rule', () => {
  const count = key => alertsStore().getState()[key].length
  alertsStore().actions.reset()
  const [monitors, rules] = [count('monitors'), count('rules')]
  const list = '/synthetic'
  const [made, ...behind] = walk([list], ['cloneRow', 23], 'saveTwice')
  assert.match(made, /^\/synthetic\/\d+$/)
  assert.deepEqual(behind, [list])
  assert.equal(count('monitors'), monitors + 1)
  walk(['/alerts'], ['rowRule', 'clone', 426], 'createRuleTwice')
  assert.equal(count('rules'), rules + 1)
  alertsStore().actions.reset()
})

test('saving what somebody deleted says so, stays on the form and does not bring it back', () => {
  said.length = 0
  assert.deepEqual(walk(['/synthetic/23/edit'], ['saveGone', 23]), ['/synthetic/23/edit'])
  assert.equal(alertsStore().getState().monitors.some(m => m.id === 23), false)
  assert.deepEqual(walk(['/alerts/426/edit'], ['saveRuleGone', 426]), ['/alerts/426/edit'])
  assert.equal(alertsStore().getState().rules.some(r => r.id === 426), false)
  assert.deepEqual(said, ['Storefront was not saved. It has been deleted.', 'Synthetic down - Docs was not saved. It has been deleted.'])
  alertsStore().actions.reset()
})

test('deleting a rule from its page goes back to the list, and never leaves the rule behind', () => {
  const list = '/alerts?group=Payments'
  assert.deepEqual(walk(['/home', list], ['openRule', 501], 'delete'), [list, '/home'])
  assert.deepEqual(walk([list], ['openRule', 501], 'editRule', 'saveRule', 'delete'), [list])
  assert.deepEqual(walk([list], ['rowRule', 'edit', 501], 'saveRule', 'delete'), [list], 'edited from the list, it knows it')
  assert.deepEqual(walk(['/synthetic/15', '/alerts/426'], 'delete'), ['/alerts', '/synthetic/15'], 'opened from elsewhere, the list takes its place')
  assert.equal(alertsStore().getState().rules.some(r => r.id === 426), false)
  // Told where it was opened from, and that is not the list: the same.
  const t = tab('/synthetic/15', '/alerts/501')
  t.navigator.replace('/alerts/501', { from: '/synthetic/15' })
  press(t, 'delete')
  assert.deepEqual(t.trail, ['/alerts', '/synthetic/15'])
  alertsStore().actions.reset()
})

test('a rule edited from its page goes back to that page, not on to a second one', () => {
  const rule = '/alerts/501'
  assert.deepEqual(walk(['/alerts', rule], 'editRule', 'saveRule'), [rule, '/alerts'])
  assert.deepEqual(walk(['/alerts', rule], 'editRule', ['crumb', rule]), [rule, '/alerts'], 'its crumb is its Cancel')
  // The link a notification carried is what is behind the form, so it is what comes back.
  assert.deepEqual(walk([`${rule}?alert_id=x`], 'editRule', 'saveRule'), [`${rule}?alert_id=x`])
  // From the list, the rule takes the form's place; by its address, the same.
  assert.deepEqual(walk(['/alerts', `${rule}/edit`], 'saveRule'), [rule, '/alerts'])
  assert.deepEqual(walk([`${rule}/edit`], 'saveRule'), [rule])
  alertsStore().actions.reset()
})

test('a header orders the monitors inside their groups, and one a group is blank in moves only them', () => {
  alertsStore().actions.reset()
  const names = html => [...html.matchAll(/class="mon-(group-)?name"[^>]*>([^<]*)</g)].map(m => (m[1] ? `# ${m[2]}` : m[2]))
  const sorted = (key, dir) => names(press(tab('/synthetic'), 'sort', key, dir))
  const shop = ['Order API health', 'Search API health', 'Storefront']
  assert.deepEqual(sorted('uptimePct', 'desc'),
    ['# CubeAPM Public', '# External Deps', 'GitHub Status', 'Cloudflare', '# Cubedemo Shop', 'Login flow', ...shop, 'Checkout flow', 'Payment API health', 'Admin console'],
    'highest first, one with no uptime last')
  // When a script last ran depends on the minute, so only the addresses are held to it.
  assert.deepEqual(sorted('lastCheck', 'asc').filter(name => !name.endsWith(' flow')),
    ['# Cubedemo Shop', 'Admin console', 'Payment API health', ...shop, '# External Deps', 'Cloudflare', 'GitHub Status', '# CubeAPM Public'],
    'the paused one was checked longest ago')
})
