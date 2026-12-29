// The player's Privacy tab says where a recording is kept and what it left out.
// Both are claims a customer checks, so they are held to the recording itself and
// to the settings it was made under.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { featuredReplay, replayFor, replaysForWindow } from '@/data/replays'
import { REPLAY_STORAGE, replayConfigFor, replayDeletedAtMs } from '@/data/replayConfig'
import { formatLocal } from '@/utils/timeRange'
import PrivacyTab from './PrivacyTab.jsx'

const WEB = 'cubedemo-web'
const render = replay => renderToStaticMarkup(createElement(PrivacyTab, { replay, onSeek() {}, onOpenSettingsTab() {} }))
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ')
const items = html => [...html.matchAll(/class="rpv-item"[^>]*aria-label="([^"]*)"/g)].map(m => m[1])
const FEATURED = featuredReplay(REFERENCE_WINDOW, WEB)

test('it says where the recording is, that it is nowhere else, and the day it goes', () => {
  const t = text(render(FEATURED))
  const { retentionDays } = replayConfigFor(WEB)
  assert.ok(t.includes(`Stored in ${REPLAY_STORAGE.location}`), t)
  assert.match(t, /Sent anywhere else No /)
  assert.ok(t.includes(`${retentionDays} days, deleted on ${formatLocal(replayDeletedAtMs(FEATURED.startMs), 'MMM DD, YYYY')}`), t)
  assert.match(t, /Changes apply to new sessions/)
})

test('every part the recording hid is listed once, under what hid it, with its moment', () => {
  const html = render(FEATURED)
  const { field, blocked, total } = FEATURED.maskedCount
  assert.ok(field > 0 && blocked > 0)
  assert.equal(items(html).length, total)
  assert.ok(text(html).includes(`Form fields ${field} masked`))
  assert.ok(text(html).includes(`Blocked parts ${blocked} not recorded`))
  assert.ok(items(html).some(l => /^Card details on \/checkout, go to \d\d:\d\d$/.test(l)), items(html).join(' | '))
})

test('a session that hid nothing says so of each kind', () => {
  const row = replaysForWindow(REFERENCE_WINDOW, WEB).rows.find(r => replayFor(r.id).maskedCount.total === 0)
  const html = render(replayFor(row.id))
  assert.equal(items(html).length, 0)
  assert.match(text(html), /Nothing on these pages had to be hidden\./)
  assert.match(text(html), /Form fields Nothing typed Text marked private None on these pages Blocked parts None on these pages/)
})

test('no part it lists gives away what was in it', () => {
  // A field's row is its label, its page and its time: nothing of the value.
  for (const r of replaysForWindow(REFERENCE_WINDOW, WEB).rows.slice(0, 60)) {
    assert.doesNotMatch(items(render(replayFor(r.id))).join(' '), /@|\d{4} \d{4}/)
  }
})
