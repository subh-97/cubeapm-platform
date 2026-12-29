// Insights and Notifications (docs/alerts/DESIGN.md D11, D12), rendered from
// the real seed over the last hour: the chronic rule is flagged (its flag a
// searchable tag) and offered Tune, an SLO's rule goes to its SLO to be tuned,
// production's rule_id link filters the log to that rule, and a status facet
// filters by production's values. What a click does is checked in the browser.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { alertsSeed } from '@/data/alerts'
import { resolveWindow } from '@/data/timeWindow'
import { alertsFor } from '@/utils/alerts/store'
import { parseAlertsSearch } from '@/utils/alertsUrl'
import { sloUrl } from '@/utils/slo/sloUrl'
import InsightsTab from './InsightsTab.jsx'
import NotificationsTab from '@/components/alerts/notifications/NotificationsTab.jsx'
import { REVEAL_STEP } from '@/hooks/useRevealRows'

const HOUR = resolveWindow({ kind: 'preset', value: '1h' })
const alerts = { ...alertsFor(alertsSeed(), HOUR), actions: {} }
const render = el => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>)
const rowsOf = html => html.split('<tr').slice(2)
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

test('Insights: the first twenty rules, the chronic one first, flagged and offered Tune; the rest wait for a scroll', () => {
  const html = render(<InsightsTab alerts={alerts} win={HOUR} />)
  const rows = rowsOf(html)
  assert.ok(alerts.rules.length > REVEAL_STEP)
  assert.equal(rows.length, REVEAL_STEP)
  assert.match(html, /<\/table><div class="reveal-sentinel" aria-hidden="true"><\/div><\/div>/)
  assert.match(rows[0], /notify-service slow sends/)
  // The flag is a tag chip (svc-tag, as the services table draws them).
  assert.match(rows[0], /class="svc-tag ins-flag alwaysFiring"[^>]*><span class="svc-tag-v">Always firing</)
  // Tune is a boxed icon (row-icon-btn, as the Errors table's actions are).
  assert.match(rows[0], /<button type="button" class="row-icon-btn ins-tune" title="Tune notify-service slow sends/)
  const slo = rows.find(r => r.includes('#9011'))
  const target = sloUrl({ tab: 'error', service: 'payment-service', endpoint: 'POST /v1/payments' }).replaceAll('&', '&amp;')
  assert.ok(slo.includes(`<a class="row-icon-btn ins-tune" href="${target}" title="Its thresholds are set by its SLO."`))
  assert.match(slo, /aria-label="Edit [^"]*in SLO"/)
  assert.doesNotMatch(slo, /Tune</)
  // The summary strip reuses the service page's KpiCardRow: bare label + figure,
  // no "vs the previous period" line and no per-card caption (the user's calls,
  // 2026-12-28 and -29), so nothing renders a kpi-change. Failed sends still mark
  // that card `critical` (a status, as the service cards carry — it reads
  // neutral, like them).
  assert.match(html, /class="kpi-grid"/)
  assert.match(text(html), /Incidents \d/)
  assert.doesNotMatch(html, /vs the previous/)
  assert.doesNotMatch(html, /ins-cell/)
  assert.match(text(html), /Flagged rules \d+/)
  assert.doesNotMatch(html, /kpi-change/)
  assert.match(html, /class="kpi-card critical"/)
  assert.match(html, />Download CSV</)
  // Notifications: the count, with any failed sends on their own line below it
  // and no "vs previous" delta there (2026-12-29). The old inline "· N failed"
  // is gone; a failed count now reads plainly "N failed".
  assert.match(html, /class="ins-notif"/)
  assert.match(html, /class="ins-failed [^"]*">\d+ failed</)
  assert.doesNotMatch(html, /· \d+ failed/)
})

test('Insights: one searchable table in place of the Flagged toggle and the Recent Timeline (2026-12-28)', () => {
  const html = render(<InsightsTab alerts={alerts} win={HOUR} />)
  const strip = html.indexOf('class="kpi-grid"')
  const panel = html.indexOf('class="panel ins-panel"')
  assert.ok(strip >= 0 && strip < panel, 'the figures, then the table panel')
  // The shared query field, as the services table has it; no Flagged toggle.
  assert.match(html, /class="svc-search pod-search-field"/)
  assert.match(html, /placeholder="Search rules/)
  assert.doesNotMatch(html, /Flagged \(/)
  assert.doesNotMatch(html, /seg-toggle/)
  // The Recent Timeline is gone.
  assert.doesNotMatch(html, /Recent Timeline/)
  assert.doesNotMatch(html, /rtab-tl/)
  // The rules sit in the shared table, Download CSV at the head's right.
  assert.match(html, /class="panel-head is-stacked"/)
  assert.match(html, /class="table-scroll ins-table"/)
})

test('Insights: Most incidents and By group, two ranked bar lists above the table (2026-12-29)', () => {
  const html = render(<InsightsTab alerts={alerts} win={HOUR} />)
  // Two panels in one row (the shared .two-col grid), ahead of the Rules table.
  assert.match(html, /class="two-col ins-panels"/)
  assert.ok(html.indexOf('two-col ins-panels') < html.indexOf('panel ins-panel'), 'the two panels sit above the table')
  assert.match(text(html), /Most incidents Top 5 alerts by how often they fired/)
  assert.match(text(html), /By group Time spent firing, added up across each group/)
  // Ranked rows, each over a magnitude bar (a brand length, never a status hue — rule 2);
  // the largest in each panel fills its track.
  assert.match(html, /class="ins-rank-fill"/)
  assert.match(html, /class="ins-rank-fill" style="width:\s*100%/)
  // Most incidents links each rule; By group names the group and rolls up its counts.
  assert.match(html, /class="ins-rank-name"><a href="\/alerts\//)
  assert.match(html, /class="ins-rank-name"><strong>/)
  assert.match(text(html), /\d+ alerts? · [\d,]+ incidents?/)
  // Each panel is capped at five rows (the seed window has six firing groups).
  assert.ok((html.match(/class="ins-rank-row"/g) ?? []).length <= 10, 'at most five rows per panel')
})

test('Insights: when nothing fired, both rank panels show the empty line and no bars (2026-12-29)', () => {
  // No stats at all: every rule reads zero, so topIncidents/byGroup filter to empty
  // and each panel falls to its "No alert fired" line — a routine state over a quiet range.
  const quiet = { ...alerts, stats: [], statsBefore: () => null }
  const html = render(<InsightsTab alerts={quiet} win={HOUR} />)
  assert.equal((html.match(/class="ins-rank-empty"/g) ?? []).length, 2, 'both panels say so')
  assert.match(text(html), /No alert fired in last 1 hour/)
  assert.doesNotMatch(html, /ins-rank-fill/)
})

test('Insights: rank bars scale to the largest, a tiny one held at a 1.5% floor (2026-12-29)', () => {
  // Synthetic stats: one rule dwarfs the rest, so the small bars fall below the
  // floor and are clamped — deterministic, unlike a seed window.
  const six = alerts.rules.slice(0, 6)
  const stats = six.map((v, i) => ({ ruleId: v.id, incidents: i === 0 ? 500 : 1, firingSec: i === 0 ? 5000 : 10 }))
  const html = render(<InsightsTab alerts={{ ...alerts, rules: six, stats, statsBefore: () => null }} win={HOUR} />)
  const widths = [...html.matchAll(/class="ins-rank-fill" style="width:\s*([\d.]+)%/g)].map(m => parseFloat(m[1]))
  assert.ok(widths.length >= 2)
  assert.ok(widths.includes(100), 'the largest fills the track')
  assert.ok(widths.some(w => w === 1.5), 'a value far below the max is clamped to the 1.5% floor')
  assert.ok(widths.every(w => w >= 1.5 && w <= 100), 'every bar within bounds')
})

test('Notifications: production\'s rule_id link shows that rule\'s sends only, under a chip that clears it', () => {
  const url = parseAlertsSearch('?tab=alert-logs&rule_id=514')
  const html = render(<NotificationsTab alerts={alerts} url={url} onUrlChange={() => {}} />)
  assert.match(text(html), /Rule redis\.0 memory/)
  assert.match(html, /aria-label="Show every rule&#x27;s notifications"/)
  const rows = html.split('class="nlog-toggle"').slice(1)
  assert.ok(rows.length > 0)
  for (const r of rows) assert.match(r, /class="nlog-rule">redis\.0 memory/)
})

test('Notifications: a status facet filters by production\'s value, and every held or failed row says why', () => {
  const url = parseAlertsSearch('?tab=alert-logs&status=ERROR&status=MUTE')
  const html = render(<NotificationsTab alerts={alerts} url={url} onUrlChange={() => {}} />)
  const rows = html.split('class="nlog-toggle"').slice(1)
  assert.ok(rows.length > 0)
  for (const r of rows) {
    assert.match(r, /title="Status: (ERROR|MUTE)">(Failed|Muted)</)
    assert.match(r, /class="nlog-why">[^<]+</, 'and says why')
  }
})
