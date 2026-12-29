// What the recorded sessions promise.
//
// Four risks. A session and its trace name each other, in both directions and
// after a reload, or a link from one opens nothing. The list is worked out
// without drawing a recording, so a row can come to say something its recording
// does not show. The counts are generated, so they can part from the page views
// and failed calls the tabs beside them show, or the outage can stop reaching
// the checkout. And a picture must be the same however its moment was reached,
// with every click on the thing it names.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TIME, REFERENCE_WINDOW, resolveWindow } from './timeWindow.js'
import { previousWindow } from './errors.js'
import {
  ajaxSummaryForWindow, browserErrorGroupsForWindow, browserSessionAt, browserTraceRows, browserTracesForWindow, pageViewsForWindow,
  pageViewsSummaryForWindow, sessionOf,
} from './browser.js'
import { replayConfigFor, replayDeletedAtMs, replayIsOn } from './replayConfig.js'
import { GROUPS, PAGES, PAGES_PER_SESSION, SCRIPTS } from './replayScripts.js'
import {
  REPLAY_FIELDS, featuredReplay, frameAt, replayFor, replayMomentOf, replayNeighbours, replayStateOf, replaysForWindow, secondAfter,
} from './replays.js'
import { buildTrace } from './traceDetail.js'
import { SHOP_SCREENS, maskedOf, ordersListed, targetsOf } from '@/components/shared/shop/shopLayout'
import { SHOP_ORIGIN, productForSku, screenFromPath } from '@/components/shared/shop/shopCatalogue'
import { REPLAY_STEPS } from '@/utils/browserUrl'

const WEB = 'cubedemo-web'
const ADMIN = 'cubedemo-admin'
const BASE_MS = BASE_TIME.getTime()
const preset = v => (v === '1h' ? REFERENCE_WINDOW : resolveWindow({ kind: 'preset', value: v }))
const HOUR = preset('1h')
const DAY = preset('24h')
const WEEK = preset('7d')
const rowsIn = (win, filters) => replaysForWindow(win, WEB, filters).rows
const whole = rows => rows.filter(r => r.recorded === 'sampled')
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0)
const near = (got, want, share, what) => assert.ok(Math.abs(got / want - 1) <= share, `${what}: ${got} is not within ${share * 100}% of ${want}`)
// One in `n` of a list: every kind of session, without drawing them all.
const oneIn = (rows, n) => rows.filter((_, i) => i % n === 0)
const FILMS = oneIn(rowsIn(DAY), 23)

/* ---- names ---- */

test('a session and its trace name each other, and the trace is one Traces opens', () => {
  for (const r of oneIn(rowsIn(WEEK), 997)) {
    assert.match(r.id, /^[0-9a-f]{32}$/)
    assert.equal(sessionOf(r.traceId), r.id)
    assert.equal(browserSessionAt(r.id).traceId, r.traceId)
    const spans = browserTraceRows(r.traceId)
    assert.ok(spans?.length, r.traceId)
    assert.ok(JSON.stringify(spans).includes(r.id), 'the trace carries the session id')
    assert.equal(replayFor(r.id).traceId, r.traceId)
  }
})

test('any browser trace of the app leads to its session, at the event it is of', () => {
  for (const kind of ['server', 'client']) {
    const traces = browserTracesForWindow(HOUR, WEB, { kind, limit: 40 })
    assert.ok(traces.length > 5)
    for (const { traceId: id } of traces) {
      const { session, at } = replayMomentOf(id)
      const replay = replayFor(session)
      assert.equal(replay.traceId, id)
      const event = replay.events.find(e => e.traceId === id)
      assert.equal(at * 1000, secondAfter(event.atMs))
      // Past the event, by less than a second more than the page takes to answer.
      assert.ok(at * 1000 >= event.atMs && at * 1000 - event.atMs < 1300)
    }
  }
})

test('what is no session has no replay, and says why', () => {
  for (const junk of [null, undefined, '', 'x', 'not-a-session', '0'.repeat(32), 'f'.repeat(32), rowsIn(HOUR)[0].traceId]) {
    assert.equal(replayFor(junk), null, String(junk))
    assert.equal(replayStateOf(junk), 'unknown')
  }
  const [admin] = browserTracesForWindow(DAY, ADMIN, { limit: 1 })
  const session = sessionOf(admin.traceId)
  assert.equal(replayStateOf(session), 'off')
  assert.equal(replayFor(session), null)
  assert.equal(replayMomentOf(admin.traceId), null)
})

test('the back office is not recorded', () => {
  assert.equal(replayIsOn(replayConfigFor(ADMIN)), false)
  assert.deepEqual(replaysForWindow(HOUR, ADMIN), { rows: [], total: 0, matching: 0, on: false })
  assert.equal(featuredReplay(HOUR, ADMIN), null)
})

/* ---- the list ---- */

test('rows are newest first, inside the window, ended, and named once', () => {
  for (const win of [HOUR, DAY, previousWindow(HOUR)]) {
    const rows = rowsIn(win)
    rows.forEach((r, i) => {
      assert.ok(r.startMs >= win.start * 1000 && r.startMs < win.end * 1000)
      assert.ok(r.endMs <= BASE_MS && r.lengthMs > 0)
      if (i) assert.ok(rows[i - 1].startMs >= r.startMs)
    })
    assert.equal(new Set(rows.map(r => r.id)).size, rows.length)
  }
})

test('a session is the same one at every range', () => {
  const hour = rowsIn(HOUR).map(r => r.id)
  const day = new Set(rowsIn(DAY).map(r => r.id))
  assert.ok(hour.every(id => day.has(id)))
  // A span picked by hand holds the same ones as the list it was picked from.
  const picked = resolveWindow({ kind: 'absolute', from: BASE_MS - 5 * 3600000, to: BASE_MS - 2 * 3600000 })
  const inside = rowsIn(DAY).filter(r => r.startMs >= picked.start * 1000 && r.startMs < picked.end * 1000)
  assert.ok(inside.length > 0)
  assert.deepEqual(rowsIn(picked).map(r => r.id), inside.map(r => r.id))
})

test('the filters keep what they say, and the counts are of what is listed', () => {
  const all = replaysForWindow(HOUR, WEB)
  assert.equal(all.total, all.rows.length)
  assert.equal(all.matching, all.total)
  const errors = replaysForWindow(HOUR, WEB, { errors: true })
  assert.equal(errors.matching, all.rows.filter(r => r.jsErrors + r.failedCalls > 0).length)
  assert.equal(errors.total, all.total)
  const mobile = replaysForWindow(HOUR, WEB, { mobile: true })
  assert.ok(mobile.matching > 0 && mobile.rows.every(r => r.device === 'mobile' || r.device === 'tablet'))
  const both = replaysForWindow(HOUR, WEB, { errors: true, mobile: true })
  assert.ok(both.rows.every(r => r.errors > 0 && r.isMobile))
})

test('the search reads each field, and one half typed filters nothing', () => {
  const all = rowsIn(HOUR)
  const someone = all.find(r => r.user)
  const found = q => rowsIn(HOUR, { q })
  assert.ok(found(someone.user).includes(someone))
  assert.ok(found(`user:${someone.user}`).every(r => r.user === someone.user))
  assert.ok(found('user:anonymous').every(r => r.user === null))
  const checkout = found('page:/checkout')
  assert.equal(checkout.length, all.filter(r => replayFor(r.id).events.some(e => e.route === '/checkout')).length)
  assert.ok(found('browser:safari').every(r => /safari/i.test(r.browser)))
  assert.ok(found('device:tablet').every(r => r.device === 'tablet'))
  const refused = found('error:clientSecret')
  assert.ok(refused.length > 0 && refused.every(r => r.payFailures > 0))
  assert.equal(found('user:').length, all.length)
  assert.deepEqual(REPLAY_FIELDS.map(f => f.name), ['user', 'page', 'device', 'browser', 'error'])
})

test('a row says what its recording shows', () => {
  const same = [
    'id', 'traceId', 'user', 'startMs', 'endMs', 'lengthMs', 'pages', 'jsErrors', 'failedCalls', 'errors', 'device', 'browser', 'version',
    'os', 'entry', 'exit', 'furthest', 'errorAtLast', 'payFailures', 'lastEvent', 'recorded',
  ]
  for (const r of FILMS) {
    const f = replayFor(r.id)
    for (const k of same) assert.deepEqual(f[k], r[k], k)
    const of = label => f.events.filter(e => e.label === label)
    const pages = of('Page')
    assert.equal(of('Error').length, r.jsErrors)
    assert.equal(of('Failed').length, r.failedCalls)
    assert.equal(pages.length, r.pages)
    assert.equal(pages[0].route, r.entry)
    assert.equal(pages.at(-1).route, r.exit)
    assert.equal(f.events.filter(e => e.traceId).length, 1, 'one trace is kept from a session')
    // The page's own console line is written with the error it is about.
    const last = f.events.filter(e => e.kind !== 'log').at(-1)
    assert.equal(last.label, r.lastEvent.label)
    assert.equal(last.kind === 'page' ? last.route : last.title, r.lastEvent.title)
    assert.ok(REPLAY_STEPS.includes(r.furthest))
  }
})

/* ---- the counts ---- */

test('sessions follow the page views and the share that is recorded', () => {
  const { replaySampleRate } = replayConfigFor(WEB)
  for (const win of [HOUR, DAY, WEEK]) {
    const minutes = (win.end - win.start) / 60
    const views = pageViewsSummaryForWindow(win, WEB).rpm * minutes
    // Those just begun have no recording yet: up to one session's length of them.
    near(whole(rowsIn(win)).length, (views / PAGES_PER_SESSION) * (replaySampleRate / 100), win === HOUR ? 0.08 : 0.03, 'recorded whole')
  }
  assert.ok(rowsIn(HOUR).length < 1200, 'an hour is some hundreds')
})

test('the pages sessions open are the pages Page Views counts', () => {
  const seen = new Map()
  for (const r of whole(rowsIn(DAY))) for (const p of r.path) seen.set(PAGES[p].route, (seen.get(PAGES[p].route) ?? 0) + 1)
  for (const row of pageViewsForWindow(DAY, WEB).rows) {
    near(seen.get(row.endpoint), row.rpm * 1440 * (replayConfigFor(WEB).replaySampleRate / 100), 0.16, row.endpoint)
  }
})

test('the errors in them are as many as Errors and Ajax Calls show', () => {
  const views = pageViewsSummaryForWindow(DAY, WEB).rpm
  const calls = ajaxSummaryForWindow(DAY, WEB)
  const thrown = browserErrorGroupsForWindow(DAY, WEB, 'server').reduce((a, g) => a + g.count, 0) / 1440
  const rows = whole(rowsIn(DAY))
  near(sum(rows, 'jsErrors') / sum(rows, 'pages'), thrown / views, 0.25, 'script errors a page')
  near(sum(rows, 'failedCalls') / sum(rows, 'pages'), (calls.rpm * calls.errPct) / 100 / views, 0.25, 'failed calls a page')
})

test('sessions with errors are recorded more often, from the first error on', () => {
  const late = rowsIn(DAY).filter(r => r.recorded === 'error')
  assert.ok(late.length > 0 && late.every(r => r.errors > 0))
  for (const r of oneIn(late, 97)) {
    const { events } = replayFor(r.id)
    assert.equal(events[0].kind, 'page')
    assert.equal(events[0].atMs, 0)
    assert.ok(events.findIndex(e => e.traceId) <= 2, 'nothing but the page it was on comes before')
  }
})

const reached = rows => REPLAY_STEPS.map((_, i) => rows.filter(r => REPLAY_STEPS.indexOf(r.furthest) >= i).length)

test('an hour falls off like a shop does, and worst after Pay now', () => {
  const now = reached(rowsIn(HOUR))
  now.forEach((n, i) => assert.ok(n > 0 && (!i || n < now[i - 1]), now.join(' > ')))
  const before = reached(rowsIn(previousWindow(HOUR)))
  const paid = n => n[4] / n[3]
  assert.ok(paid(before) > 0.9, `nearly everyone got through: ${paid(before)}`)
  assert.ok(paid(now) < paid(before) - 0.03, `${paid(now)} against ${paid(before)}`)
  // The steps before it did not move with it.
  for (let i = 1; i < 4; i++) near(now[i] / now[i - 1], before[i] / before[i - 1], 0.12, REPLAY_STEPS[i])
  const left = rowsIn(HOUR).filter(r => r.furthest === 'checkout')
  assert.ok(left.filter(r => r.payFailures > 0).length > left.length / 2, 'most who left at the checkout saw a payment fail')
})

test('the scripts add up, and each says where it got to', () => {
  near(GROUPS.reduce((a, g) => a + g.share, 0), 1, 1e-9, 'shares')
  for (const s of SCRIPTS) {
    assert.equal(s.path.includes('D'), s.pay === 'ok' || s.pay === 'retry')
    assert.equal(s.furthest, Math.max(...Array.from(s.path, p => PAGES[p].step)))
  }
})

/* ---- the film ---- */

test('events and tracks are in order, inside the recording, and on a page of the shop', () => {
  for (const r of FILMS) {
    const f = replayFor(r.id)
    for (const track of ['events', 'frames', 'scroll', 'cursor', 'presses', 'marks', 'masked']) {
      f[track].forEach((x, i) => {
        assert.ok(x.atMs >= 0 && x.atMs <= f.lengthMs, `${track} at ${x.atMs} of ${f.lengthMs}`)
        if (i) assert.ok(x.atMs >= f[track][i - 1].atMs, track)
      })
    }
    assert.equal(f.frames[0].atMs, 0)
    for (const e of f.events) {
      assert.ok(e.url.startsWith(SHOP_ORIGIN) && screenFromPath(e.url.slice(SHOP_ORIGIN.length)), e.url)
      if (e.kind === 'call') assert.ok(e.beganAtMs <= e.atMs && (e.traceId === null) !== (e.traceNote === null))
    }
    for (const { fromMs, toMs } of f.idle) {
      assert.ok(fromMs < toMs && toMs <= f.lengthMs)
      assert.ok(f.events.every(e => e.atMs <= fromMs || e.atMs >= toMs), 'nothing happens while idle')
    }
    for (const m of f.marks) assert.equal(f.events[m.eventIndex].atMs, m.atMs)
  }
})

test('every click lands on the part it names, on screen', () => {
  let clicks = 0
  for (const r of FILMS) {
    const f = replayFor(r.id)
    assert.equal(f.presses.length, f.events.filter(e => e.kind === 'click').length)
    for (const p of f.presses) {
      const { screen, state, cursor } = frameAt(f, p.atMs)
      const box = targetsOf(screen, { ...state, pressed: undefined }, f.viewport)[p.target]
      assert.ok(box, `${p.target} is on ${screen}`)
      assert.ok(cursor.x >= box.x && cursor.x <= box.x + box.w && cursor.y >= box.y && cursor.y <= box.y + box.h, `${p.target} on ${screen}`)
      assert.ok(cursor.x >= 0 && cursor.x <= f.size.w && cursor.y >= 0 && cursor.y <= f.size.h)
      clicks++
    }
  }
  assert.ok(clicks > 1000)
})

test('a moment is the same picture played to or jumped to', () => {
  const picks = [featuredReplay(HOUR, WEB), ...oneIn(FILMS, 60).map(r => replayFor(r.id))]
  for (const f of picks) {
    const times = []
    for (let ms = 0; ms <= f.lengthMs; ms += 1370) times.push(ms)
    const played = times.map(ms => frameAt(f, ms))
    const jumped = [...times].reverse().map(ms => frameAt(f, ms)).reverse()
    assert.deepEqual(jumped, played)
    for (const p of played) {
      assert.ok(SHOP_SCREENS.includes(p.screen))
      assert.equal(p.state.scrollY, p.scrollY)
      assert.ok(p.url.startsWith(SHOP_ORIGIN))
      assert.equal('payAt' in p.state, false)
    }
    // Before the start and past the end are the first and the last pictures.
    assert.deepEqual(frameAt(f, -500), frameAt(f, 0))
    assert.deepEqual(frameAt(f, f.lengthMs + 9999), frameAt(f, f.lengthMs))
    assert.equal(frameAt(f, 0).click, null)
  }
})

test('while nothing changes the state is one object, so the page is not drawn again', () => {
  const f = featuredReplay(HOUR, WEB)
  const click = f.events.find(e => e.label === 'Click').atMs
  assert.equal(frameAt(f, 100).state, frameAt(f, 140).state)
  assert.notEqual(frameAt(f, 100).state, frameAt(f, click + 10).state)
})

test('the current event is the last one that has happened', () => {
  const f = featuredReplay(HOUR, WEB)
  f.events.forEach((e, i) => {
    const { eventIndex } = frameAt(f, e.atMs)
    assert.ok(eventIndex >= i && f.events[eventIndex].atMs === e.atMs)
  })
})

// What each event leaves on the page, by its title: the moment itself against
// the second the event is gone to.
const left = (then, now) => now.url !== then.url
const DID = [
  [/^(Checkout|View cart|Search|Cart|Orders|Account)$/, left],
  [/^Add to cart$/, (then, now) => now.state.added || left(then, now)],
  [/^Remove$/, (then, now) => now.state.cart.length < then.state.cart.length],
  [/^Save for later$/, (then, now) => now.state.saved || left(then, now)],
  [/^Second picture$/, (then, now) => now.state.view === 1 || left(then, now)],
  [/^Colour /, (then, now) => now.state.tone || left(then, now)],
  [/^Size /, (then, now) => now.state.size || left(then, now)],
  [/^POST (payment|order)/, (then, now) => then.state.failed && now.state.failed],
]

test('an event is gone to at a second by which the page shows what it did', () => {
  const seen = new Map()
  for (const r of rowsIn(HOUR)) {
    const f = replayFor(r.id)
    for (const e of f.events) {
      const did = DID.find(([title]) => title.test(e.title))
      if (!did || (e.kind !== 'click' && e.label !== 'Failed')) continue
      const at = secondAfter(e.atMs)
      assert.ok(did[1](frameAt(f, e.atMs), frameAt(f, at)), `${e.title} at ${e.atMs}, gone to at ${at}, in ${r.id}`)
      seen.set(did, (seen.get(did) ?? 0) + 1)
    }
  }
  assert.equal(seen.size, DID.length)
})

/* Each page against the call, the click or the order that it comes after. */

test('a search that failed lists nothing, and is not called by words nobody typed', () => {
  let failures = 0
  for (const r of rowsIn(HOUR)) {
    const f = replayFor(r.id)
    for (const e of f.events) {
      assert.doesNotMatch(e.title, /v1\/search\/\w/)
      if (e.label !== 'Failed' || !/v1\/search$/.test(e.title)) continue
      failures++
      const { screen, state } = frameAt(f, e.atMs)
      const cards = Object.keys(targetsOf(screen, state, f.viewport)).filter(n => n.startsWith('product-'))
      assert.equal(state.failed, true, r.id)
      // The popular ones, whatever was searched for.
      assert.ok(screen === 'search' && cards.length < 4, `${cards} in ${r.id}`)
      // Nor did it list anything before its first answer.
      const [first] = f.events.filter(x => x.kind === 'page' && x.url === e.url)
      if (r.jsErrors === 0) assert.ok(frameAt(f, first.atMs).state.waiting || frameAt(f, first.atMs).state.failed, r.id)
    }
  }
  assert.ok(failures > 20)
})

test('a page behind which a call was lost is marked from then on, and no other is', () => {
  for (const r of FILMS) {
    const f = replayFor(r.id)
    for (const { atMs, screen, state, url } of f.frames) {
      const lost = f.events.some(e => e.label === 'Failed' && e.url === url && e.atMs <= atMs)
      if (state.failed) assert.ok(lost, `${screen} at ${atMs} in ${r.id}`)
    }
    for (const e of f.events) {
      if (e.label === 'Failed' && !e.url.endsWith('/checkout')) assert.equal(frameAt(f, e.atMs).state.failed, true, r.id)
    }
  }
})

test('a product\'s page is of the product its address names, and the one that was pressed', () => {
  let anchors = 0
  for (const r of [...rowsIn(HOUR), ...FILMS]) {
    const f = replayFor(r.id)
    for (const { screen, state, url } of f.frames) if (screen === 'product') assert.ok(url.endsWith(`/product/${state.sku}`), `${state.sku} at ${url}`)
    f.events.forEach((e, i) => {
      if (e.route !== '/product/:sku' || !i) return
      const pressed = f.events.slice(0, i).findLast(x => x.kind === 'click')
      assert.equal(pressed.title, productForSku(e.url.split('/').at(-1)).name, r.id)
      if (e.traceId) anchors++
    })
  }
  assert.ok(anchors > 20)
})

test('the page a trace was kept on has the address the trace has', () => {
  for (const r of rowsIn(HOUR)) {
    const e = replayFor(r.id).events.find(x => x.traceId)
    const { tags } = buildTrace(e.traceId).root
    // The shop's search has its words after it, which the trace leaves out.
    assert.equal(e.url.split('?')[0], tags['page.url'] ?? tags['http.url'], r.id)
  }
})

test('the orders listed have the one just paid for, as it was paid, and the one opened next', () => {
  let paid = 0
  let opened = 0
  for (const r of [...rowsIn(HOUR), ...FILMS]) {
    const f = replayFor(r.id)
    const pages = f.events.filter(e => e.kind === 'page').map(e => frameAt(f, e.atMs))
    pages.forEach(({ screen, state }, i) => {
      if (screen !== 'orders') return
      const list = ordersListed(state)
      assert.equal(new Set(list).size, 4)
      const [before, after] = [pages[i - 1], pages[i + 1]]
      // A recording that began here is without the page before.
      if (before) assert.equal(before.screen === 'confirmed', Boolean(state.placed))
      if (state.placed && before) {
        assert.equal(list[0], before.state.orderId)
        assert.deepEqual(state.placed.lines, before.state.cart)
        paid++
      }
      if (after?.screen === 'order' && after.state.orderId) {
        assert.ok(list.includes(after.state.orderId), r.id)
        assert.ok(f.events.some(e => e.kind === 'click' && e.title === after.state.orderId))
        opened++
      }
    })
  }
  assert.ok(paid > 20 && opened > 20, `${paid} ${opened}`)
})

test('nothing typed is kept, and what was hidden is listed where it happened', () => {
  let fields = 0
  for (const r of FILMS) {
    const f = replayFor(r.id)
    for (const { state } of f.frames) {
      assert.equal(state.mask, true)
      for (const v of Object.values(state.fields ?? {})) assert.equal(typeof v, 'number')
    }
    assert.equal(f.maskedCount.total, f.masked.length)
    assert.equal(f.maskedCount.field + f.maskedCount.text + f.maskedCount.blocked, f.masked.length)
    for (const m of f.masked) {
      const { screen, state, url } = frameAt(f, m.atMs)
      assert.equal(url, m.url)
      assert.ok(maskedOf(screen, state, f.viewport).some(x => x.name === m.name), `${m.name} on ${screen}`)
    }
    fields += f.maskedCount.field
    if (f.furthest === 'checkout') assert.ok(f.maskedCount.blocked >= 1, 'the card frame is never recorded')
  }
  assert.ok(fields > 0)
})

test('an order\'s page lists the order, not the cart', () => {
  let orders = 0
  for (const r of FILMS) {
    for (const { screen, state } of replayFor(r.id).frames) {
      // A cart here would be read as what was ordered: "0 items, $0.00".
      if (screen === 'order') { assert.equal('cart' in state, false); orders++ }
      if (screen === 'confirmed' || screen === 'checkout') assert.ok(state.cart.length > 0, `${screen} of nothing`)
    }
  }
  assert.ok(orders > 0)
})

test('people are customer ids', () => {
  const users = rowsIn(HOUR).map(r => r.user).filter(Boolean)
  assert.ok(users.length > 0 && users.every(u => /^cus_[0-9a-f]{8}$/.test(u)))
  assert.ok(users.length < rowsIn(HOUR).length, 'some signed in, some did not')
})

/* ---- the example ---- */

test('the example is there at every range, and tells the whole story', () => {
  const f = featuredReplay(HOUR, WEB)
  // By name: it must outlive a reload, an hour and a summer. A change to the
  // scripts or to browser.js's ids moves it, and then this is the new one.
  assert.equal(f.id, 'ef2e98f744d0f9869a04812f48ba1ead')
  for (const win of [preset('30m'), DAY, WEEK]) assert.equal(featuredReplay(win, WEB).id, f.id)
  // It began a quarter of an hour ago to within seconds, so Last 15 minutes has
  // it or not by where its first bucket falls, and then takes another like it.
  assert.ok(featuredReplay(preset('15m'), WEB).payFailures > 0)
  assert.ok(rowsIn(HOUR).some(r => r.id === f.id), 'it is one of the list')
  assert.ok(f.lengthMs >= 120000 && f.lengthMs <= 240000, `${f.lengthMs}`)
  assert.equal(f.pages, 6)
  assert.equal(`${f.browser} ${f.os} ${f.device}`, 'Chrome Windows desktop')
  assert.equal(f.furthest, 'checkout')
  assert.ok(f.errorAtLast)
  const said = f.events.map(e => `${e.label} ${e.kind === 'page' ? e.route : e.title}`)
  let from = 0
  for (const step of [
    'Page /', 'Click Search', 'Page /search', 'Page /product/:sku', 'Click Add to cart', 'Page /cart', 'Click Checkout', 'Page /checkout',
    'Click Pay now', 'Failed POST payment.cubedemo.com/v1/payments', 'Action rage click: Pay now', 'Failed POST payment.cubedemo.com/v1/payments',
  ]) {
    const at = said.indexOf(step, from)
    assert.ok(at >= 0, `${step} after ${said[from - 1]}`)
    from = at + 1
  }
  assert.ok(f.events.filter(e => e.kind === 'click').length >= 10)
  const call = f.events.find(e => e.traceId)
  assert.equal(call.status, '503')
  assert.ok(call.durationMs >= 1000, `a slow wait: ${call.durationMs}`)
  // It waits, then it says so.
  assert.equal(frameAt(f, call.beganAtMs + 300).state.paying, true)
  assert.equal(frameAt(f, call.atMs).state.failed, true)
  // The pictures open it at=134. How long a payment takes follows the clock, by up
  // to a fifth of a second, and that must not take the answer into another second.
  for (const more of [-200, 0, 200]) assert.equal(secondAfter(call.atMs + more), 134000, `${call.atMs} and ${more}`)
  // It opens on what led to the failure, not in a stretch Skip inactive would skip.
  assert.ok(f.openAtMs < call.atMs && f.openAtMs > call.atMs - 6000)
  assert.ok(f.idle.every(x => f.openAtMs < x.fromMs || f.openAtMs >= x.toMs))
  assert.ok(f.cart.length > 0 && f.cartCents > 0)
})

/* ---- the edges ---- */

test('next to a session are the ones before and after it, listed or not', () => {
  const rows = rowsIn(HOUR)
  assert.deepEqual(replayNeighbours(rows, replayFor(rows[5].id)), { newer: rows[4], older: rows[6] })
  assert.equal(replayNeighbours(rows, replayFor(rows[0].id)).newer, null)
  assert.equal(replayNeighbours(rows, replayFor(rows.at(-1).id)).older, null)
  const without = rows.filter((_, i) => i !== 5)
  assert.deepEqual(replayNeighbours(without, replayFor(rows[5].id)), { newer: rows[4], older: rows[6] })
  assert.deepEqual(replayNeighbours(rows, null), { newer: null, older: null })
})

test('a window with nothing measured has nothing recorded, and nothing outlives its retention', () => {
  const ahead = resolveWindow({ kind: 'absolute', from: BASE_MS + 2 * 3600000, to: BASE_MS + 3 * 3600000 })
  assert.ok(ahead.start * 1000 > BASE_MS)
  assert.equal(replaysForWindow(ahead, WEB).total, 0)
  assert.equal(featuredReplay(ahead, WEB), null)
  const { retentionDays } = replayConfigFor(WEB)
  assert.equal(replayDeletedAtMs(0, retentionDays), retentionDays * 86400000)
  const old = { ...HOUR, start: HOUR.start - 40 * 86400, end: HOUR.end - 40 * 86400 }
  assert.equal(replaysForWindow(old, WEB).total, 0)
})
