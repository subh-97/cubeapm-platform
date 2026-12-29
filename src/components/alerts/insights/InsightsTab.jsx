import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, ExternalLink, Wrench } from 'lucide-react'
import InfoTip from '@/components/shared/InfoTip'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import { parsePodQuery, matchesPod, highlightsFor } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { statusForDelivery } from '@/utils/status'
import { formatElapsed, displayName } from '@/utils/alerts/describe'
import { insightRows, insightsSummary, insightsCsv, topIncidents, byGroup, FLAG_TEXT } from '@/utils/alerts/insights'
import { downloadCsv } from '@/utils/explore/csv'
import { alertRuleUrl, alertEditorUrl } from '@/utils/route'
import KpiCardRow from '@/components/shared/KpiCardRow'
import { sloHref } from '@/components/alerts/rule/links'
import './insights.css'

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
// A change against the previous period, as a figure that says which way: "↑3",
// "↓1", "same". Neutral, never a status hue: more incidents is not by itself a
// severity, and colour is kept for those (CLAUDE.md rule 2).
const change = (d, unit = '') => (d == null ? null : d === 0 ? 'same' : `${d > 0 ? '↑' : '↓'}${Math.abs(Math.round(d * 10) / 10)}${unit}`)

// The one searchable column, the rule, laid out as every other table's is
// (utils/tableQuery): one line of text, free words against the rule's name, and
// the rule's own facets reachable by name — rule.flag:flapping, rule.group:Platform,
// rule.id:508. A rule's flags are tags on that column (shown as chips, below),
// so what reads as a noise label is also something to filter the list by.
const INSIGHT_FIELDS = [{ name: 'rule', key: 'searchName', tags: 'tags' }]
const SEARCH_PLACEHOLDER = 'Search rules ( eg. payment, or rule.flag:always )'

// The facets a row carries, so free text and rule.<facet>:value both find it:
// the folder it lives in, its number, and the labels of whatever flags it
// raised. matchesPod reads the whole value with includes(), so a multi-word
// label ("Always firing") is matched as one, not split on its space.
function insightTags(r) {
  const flags = Object.keys(FLAG_TEXT).filter(k => r.flags[k]).map(k => FLAG_TEXT[k].label)
  return {
    group: r.group,
    id: String(r.id),
    ...(flags.length ? { flag: flags.join(' ') } : {}),
  }
}

/**
 * The Insights tab (production's Stats; docs/alerts/DESIGN.md D11): which
 * rules are noisy, which never do anything, and how that moved against the
 * previous period. Every rule is listed, so "Never fired" can be said at all;
 * the flagged ones lead, each with a Tune action that opens the rule's editor
 * at the same range with its preview already offering a threshold (D7).
 *
 * The rules sit in one searchable table, framed like every other (the user's
 * call, 2026-12-28): a shared query field over the rule, its flags rendered as
 * tag chips so a noise label is also a filter, Tune as a boxed icon at the row's
 * end, and Download CSV at the head's right. The Recent Timeline that used to
 * sit above it was dropped the same day.
 */
export default function InsightsTab({ alerts, win }) {
  const navigate = useNavigate()
  const before = useMemo(() => alerts.statsBefore?.() ?? null, [alerts])
  const rows = useMemo(() => insightRows(alerts.rules, alerts.stats, before), [alerts.rules, alerts.stats, before])
  const summary = insightsSummary(rows)
  // The rows the table searches: each rule with the name the search reads
  // (what the cell shows, not the raw template) and its facets as tags.
  const searchable = useMemo(
    () => rows.map(r => ({ ...r, searchName: displayName(r.view), tags: insightTags(r) })),
    [rows],
  )
  const [query, setQuery] = useState('')
  // A query that does not parse leaves the rows alone rather than emptying the
  // table under someone mid-rule.flag:(.
  const { node, ok } = parsePodQuery(query, INSIGHT_FIELDS)
  const shown = useMemo(
    () => (ok ? searchable.filter(r => matchesPod(node, r, INSIGHT_FIELDS)) : searchable),
    [searchable, node, ok],
  )
  const hits = useMemo(() => (ok ? highlightsFor(node, INSIGHT_FIELDS).rule : []), [node, ok])

  const go = url => (e) => { if (!isPlain(e)) return; e.preventDefault(); navigate(url) }
  const range = win.label?.toLowerCase() ?? 'the range'

  // The summary strip, reusing the service page's scorecard row (KpiCardRow):
  // a label and its figure, nothing under it. No "vs the previous period" line,
  // and no "N always firing" note under Flagged rules either (the user's calls,
  // 2026-12-28 and -29) — the cards stay bare, as the service page's do; the
  // table below still carries the per-rule deltas and the flag breakdown.
  // Failed notifications has its status as the service cards have theirs, and
  // like them draws no colour for it (DESIGN.md D11). Nothing here is alerted on
  // or explored, so no card carries a ⋮ (menu: false).
  const cards = [
    { lbl: 'Incidents', val: summary.incidents.toLocaleString(), status: 'neutral', menu: false },
    { lbl: 'Notifications sent', val: summary.notifications.toLocaleString(), status: 'neutral', menu: false },
    { lbl: 'Failed notifications', val: summary.failed.toLocaleString(), status: summary.failed > 0 ? statusForDelivery('ERROR') : 'neutral', menu: false },
    { lbl: 'Flagged rules', val: summary.flagged, status: 'neutral', menu: false },
  ]

  const columns = [
    {
      key: 'name', label: 'Rule', align: 'left', sortKey: 'name',
      render: r => (
        <span className="ins-rule">
          <a href={alertRuleUrl(r.id)} onClick={go(alertRuleUrl(r.id))}>{highlightTerms(displayName(r.view), hits, 'svc-hit')}</a>
          <span className="ins-rule-meta">{r.group} · #{r.id}{r.paused ? ' · paused' : ''}</span>
          {Object.keys(FLAG_TEXT).filter(k => r.flags[k]).map(k => (
            <span key={k} className={`svc-tag ins-flag ${k}`} title={FLAG_TEXT[k].help}>
              <span className="svc-tag-v">{highlightTerms(FLAG_TEXT[k].label, hits, 'svc-hit')}</span>
            </span>
          ))}
        </span>
      ),
    },
    {
      key: 'incidents', label: 'Incidents',
      info: <InfoTip label="About Incidents">Times the rule went into firing in the range. A warning that escalates to critical is one incident; one already firing when the range opens is not counted again.</InfoTip>,
      render: r => <Figure value={r.incidents.toLocaleString()} delta={change(r.deltas?.incidents)} />,
    },
    {
      key: 'firing', label: 'Time firing', sortKey: 'firingPct',
      info: <InfoTip label="About Time firing">How long the rule spent firing in the range, and that as a share of the range.</InfoTip>,
      render: r => (
        <CellBar fill={r.firingPct}>
          <Figure value={`${formatElapsed(r.firingSec)} · ${Math.round(r.firingPct * 10) / 10}%`} delta={change(r.deltas?.firingPct, ' pts')} />
        </CellBar>
      ),
    },
    {
      key: 'median', label: 'Median incident', sortKey: 'medianSec',
      info: <InfoTip label="About Median incident">Half the incidents in the range lasted less than this. Short and many is flapping.</InfoTip>,
      render: r => (r.medianSec == null ? '—' : formatElapsed(r.medianSec)),
    },
    {
      key: 'notifications', label: 'Notifications',
      info: <InfoTip label="About Notifications">Messages sent for the rule in the range, to every integration of every receiver group it notifies, reminders included. Failed sends are counted apart.</InfoTip>,
      // Just the count, with any failed sends on the line below it (the user's
      // call, 2026-12-29) — no "vs previous" delta here, where the failed note
      // already fills the cell; the other number columns keep theirs.
      render: r => (
        <span className="ins-notif">
          <span>{r.notifications.toLocaleString()}</span>
          {r.failed > 0 && <span className={`ins-failed ${statusForDelivery('ERROR')}`}>{r.failed} failed</span>}
        </span>
      ),
    },
    {
      key: 'tune', label: '', sortable: false,
      render: (r) => {
        const name = displayName(r.view)
        // An SLO's rule is tuned where its thresholds are set, not in the editor.
        if (r.view.managedBy?.kind === 'slo') {
          const href = sloHref(r.view.managedBy)
          return (
            <a className="row-icon-btn ins-tune" href={href} title="Its thresholds are set by its SLO." aria-label={`Edit ${name} in SLO`} onClick={(e) => { if (!isPlain(e)) return; e.preventDefault(); navigate(href) }}>
              <ExternalLink aria-hidden="true" />
            </a>
          )
        }
        const locked = r.view.readonly
        return (
          <button
            type="button"
            className="row-icon-btn ins-tune"
            aria-disabled={locked || undefined}
            title={locked ? `${name} is read-only` : `Tune ${name} — open it in the editor, previewed over ${range}`}
            aria-label={locked ? `${name} is read-only` : `Tune ${name}`}
            onClick={locked ? undefined : () => navigate(alertEditorUrl(r.id), { state: { focus: 'tiers' } })}
          >
            <Wrench aria-hidden="true" />
          </button>
        )
      },
    },
  ]

  return (
    <div className="svc-main ins-tab">
      <KpiCardRow cards={cards} />
      {!before && (
        <p className="ae-hint">
          No comparison: the period before {range} reaches past the 8 days the rules are evaluated over.
        </p>
      )}
      <div className="two-col ins-panels">
        <section className="panel ins-rank-panel">
          <header className="ins-rank-head">
            <h3>Most incidents</h3>
            <p>Top 5 alerts by how often they fired</p>
          </header>
          <RankBars
            empty={`No alert fired in ${range}.`}
            items={topIncidents(rows).map(r => ({
              key: r.id,
              name: <a href={alertRuleUrl(r.id)} onClick={go(alertRuleUrl(r.id))}>{displayName(r.view)}</a>,
              valueText: r.incidents.toLocaleString(),
              value: r.incidents,
            }))}
          />
        </section>
        <section className="panel ins-rank-panel">
          <header className="ins-rank-head">
            <h3>By group</h3>
            <p>Time spent firing, added up across each group’s alerts</p>
          </header>
          <RankBars
            empty={`No alert fired in ${range}.`}
            items={byGroup(rows, 5).map(g => ({
              key: g.group,
              name: <strong>{g.group}</strong>,
              meta: `${g.alerts} ${g.alerts === 1 ? 'alert' : 'alerts'} · ${g.incidents.toLocaleString()} ${g.incidents === 1 ? 'incident' : 'incidents'}`,
              valueText: formatElapsed(g.firingSec),
              value: g.firingSec,
            }))}
          />
        </section>
      </div>
      <div className="panel ins-panel">
        <div className="panel-head is-stacked">
          <div className="panel-head-row">
            <div className="panel-head-left">Rules ({rows.length})</div>
            <button type="button" className="hbtn" onClick={() => downloadCsv(insightsCsv(rows), 'alert-insights')}>
              <Download aria-hidden="true" />Download CSV
            </button>
          </div>
          <TableQuerySearch
            onApply={setQuery}
            fields={INSIGHT_FIELDS}
            placeholder={SEARCH_PLACEHOLDER}
            status={<SearchCount active={!!query.trim()} shown={shown.length} total={rows.length} noun="rules" />}
          />
        </div>
        <SortableTable
          columns={columns}
          rows={shown}
          rowKey={r => r.id}
          className="ins-table"
          empty={query.trim() ? `No rule matches “${query.trim()}”.` : 'No rules.'}
        />
      </div>
    </div>
  )
}

function Figure({ value, delta }) {
  return (
    <span className="ins-figure">
      {value}
      {delta && <span className="ins-delta">{delta}</span>}
    </span>
  )
}

// A ranked bar list, for the Most incidents and By group panels: each entry is
// a line — a name (optionally with a muted meta clause) and its value at the
// right — over a magnitude bar scaled to the largest value. The bar is the
// brand blue the table's CellBar uses: a length, not a severity, so colour on
// this tab stays reserved for a failed notification (CLAUDE.md rule 2). The
// track is decorative — the figure already states the value — so it is hidden
// from assistive tech.
function RankBars({ items, empty }) {
  if (!items.length) return <p className="ins-rank-empty">{empty}</p>
  const max = items.reduce((m, i) => Math.max(m, i.value), 0) || 1
  return (
    <ul className="ins-rank" role="list">
      {items.map(i => (
        <li key={i.key} className="ins-rank-row">
          <div className="ins-rank-line">
            <span className="ins-rank-name">{i.name}{i.meta && <span className="ins-rank-meta"> · {i.meta}</span>}</span>
            <span className="ins-rank-val">{i.valueText}</span>
          </div>
          <div className="ins-rank-track" aria-hidden="true">
            <div className="ins-rank-fill" style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
