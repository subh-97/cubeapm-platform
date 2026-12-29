// The trace page's tabs: which one it opens on, and what App has to be told so
// that Back from a page a tab opened lands on that tab again
// (docs/profiles/DESIGN.md 3.8). The spans, the search and the tables have their
// own tests; this is only the strip under them.
//
// Server-rendered, so the Profiles tab, a bundle of its own, is seen waiting.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { TRACE_TABS } from '@/data/traceResolvers'
import { slowRequestsForWindow } from '@/data/services'
import { resolveWindow } from '@/data/timeWindow'
import TraceDetail from './TraceDetail.jsx'

const RANGE = { kind: 'preset', value: '1h' }
const EXPECTED = /useLayoutEffect does nothing on the server/
const { traceId } = slowRequestsForWindow(resolveWindow(RANGE))[0]

function page(props) {
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try {
    return renderToStaticMarkup(
      <TraceDetail traceId={traceId} timeRange={RANGE} setTimeRange={() => {}} goHome={() => {}} goTraces={() => {}} onOpenLink={() => {}} {...props} />,
    )
  } finally {
    console.error = error
  }
}
const open = html => html.match(/<button role="tab" aria-selected="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]+)/)?.[1]

test('a trace opens on its summary, or on the tab it was left on', () => {
  assert.equal(open(page()), 'Summary')
  const profiles = page({ initialTab: 'profiles' })
  assert.equal(open(profiles), 'Profiles')
  assert.match(profiles, /<div class="tw-empty" role="status">Loading profiles…<\/div>/)
})

test('a tab this trace does not offer reads as the summary', () => {
  for (const initialTab of ['nonsense', 'constructor']) assert.equal(open(page({ initialTab })), 'Summary', initialTab)
  assert.ok(TRACE_TABS.includes('profiles'))
})
