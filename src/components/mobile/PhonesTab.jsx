import { useMemo } from 'react'
import { mobileGroupsForWindow } from '@/data/mobile'
import { statusForCrashRate, statusForMobileHttpErrors } from '@/utils/status'
import { fmtLoadTime, fmtLoadTimeTick, fmtPct2, fmtPctTick } from '@/components/charts/chartDefaults'
import LegendLineChart from '@/components/charts/LegendLineChart'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import InfoTip from '@/components/shared/InfoTip'
import ScopeBar from '@/components/shared/ScopeBar'
import StatusDot from '@/components/shared/StatusDot'
import FigureCard from './FigureCard'
import MobLink from './MobLink'
import MobPanel from './MobPanel'
import { fmtWhole, linesOf } from './figures'
import { phoneFilters, phonePatch, tracesFilters } from './mobileLabels'

const percent = v => fmtPct2(v) || '—'
const time = v => fmtLoadTime(v) || '—'
// A judged rate, marked as its card is; one with nothing to judge has no mark.
const rated = (statusOf, v) => (
  <span className="mob-rated">{v != null && <StatusDot status={statusOf(v)} size="sm" />}{percent(v)}</span>
)

// What a table can say about a group of phones: its column, its line where the
// graph draws one, and its raw figure in the CSV. A figure named as the card
// above it is named the same.
const COLUMNS = {
  crashRate: { label: 'Crash rate', csv: 'crash_rate_pct', render: r => rated(statusForCrashRate, r.crashRate) },
  launches: { label: 'App launches', csv: 'app_launches', fmt: fmtWhole },
  requests: { label: 'Requests', csv: 'requests', fmt: fmtWhole },
  responseMs: { label: 'Response time (avg)', csv: 'response_time_avg_ms', fmt: time, axis: fmtLoadTimeTick },
  httpErrPct: { label: 'Error %', csv: 'error_pct', render: r => rated(statusForMobileHttpErrors, r.httpErrPct), fmt: percent, axis: fmtPctTick },
  interactionMs: { label: 'Interaction (avg)', csv: 'interaction_time_avg_ms', fmt: time, axis: fmtLoadTimeTick },
  crashFree: { label: 'Crash-free users', csv: 'crash_free_users_pct', fmt: percent },
  devices: { label: 'Unique devices', csv: 'unique_devices', fmt: fmtWhole },
  crashedDevices: { label: 'Devices with crashes', csv: 'devices_with_crashes', fmt: fmtWhole },
  adoption: {
    label: 'Adoption', csv: 'adoption_pct', render: r => <CellBar fill={r.adoption ?? 0}>{percent(r.adoption)}</CellBar>,
    info: <InfoTip label="About Adoption">This release&apos;s share of the devices active in the range. The column adds up to 100%.</InfoTip>,
  },
}
// A session is a launch; the Release Versions table calls it what production does.
const SESSIONS = { ...COLUMNS.launches, label: 'Unique sessions', csv: 'unique_sessions' }

const PHONE_FIGURES = ['crashRate', 'launches', 'requests', 'responseMs', 'httpErrPct', 'interactionMs']
const PHONE_GRAPHS = ['launches', 'responseMs', 'httpErrPct', 'interactionMs', 'requests']
const PHONE_CARDS = ['crashRate', 'httpErrPct', 'responseMs']

const TABS = {
  devices: {
    dim: 'device', head: 'Device model', noun: 'devices', all: 'Show all devices',
    cards: PHONE_CARDS, figures: PHONE_FIGURES, graphs: PHONE_GRAPHS, columns: COLUMNS,
  },
  os: {
    dim: 'os', head: 'OS version', noun: 'OS versions', all: 'Show all OS versions',
    cards: PHONE_CARDS, figures: PHONE_FIGURES, graphs: PHONE_GRAPHS, columns: COLUMNS,
  },
  'release-versions': {
    dim: 'release', head: 'Release', noun: 'releases', all: 'Show all releases',
    cards: ['crashRate', 'crashFree', 'httpErrPct'],
    figures: ['crashRate', 'crashFree', 'launches', 'devices', 'crashedDevices', 'adoption'],
    graphs: ['launches', 'devices', 'crashedDevices'],
    columns: { ...COLUMNS, launches: SESSIONS },
  },
}

const rowKey = r => r.value

/**
 * Is it only one kind of phone: the same figures for every device, OS or
 * release, worst crash rate first. A row picked cuts the cards above down to
 * its phones, and offers the lists that are about them.
 */
export default function PhonesTab({ page }) {
  const { state, win, scope } = page
  const { dim, head, noun, all, cards, figures, graphs, columns } = TABS[state.tab]
  const data = useMemo(() => mobileGroupsForWindow(win, scope, dim), [win, scope, dim])
  const { rows } = data
  const { pick } = state
  const picked = rows.find(r => r.value === pick)
  const at = pick ? { dim, value: pick } : null
  const choose = value => page.go({ ...state, pick: value === pick ? '' : value })

  const q = page.search.trim()
  const shown = useMemo(() => {
    const find = q.toLowerCase()
    return find ? rows.filter(r => r.value.toLowerCase().includes(find)) : rows
  }, [rows, q])

  // A list cut to the picked phones: its tab, with them as the page's filter.
  const listOf = (tab, text) => {
    const to = { ...page.onTab(tab), ...phonePatch(dim, picked.phone, state) }
    return <MobLink href={page.hrefOf(to)} onOpen={() => page.go(to)}>{text}</MobLink>
  }

  const chart = {
    labelKey: 'value', yTop: 0, syncId: page.syncId, win, onFocus: page.onFocus,
    legendSort: 'valueDesc', legendScroll: true,
    noun, searchPlaceholder: `Search ${noun}…`,
    selected: pick || null, onSelect: value => page.go({ ...state, pick: value ?? '' }),
  }
  const lines = (d, key) => linesOf(d.rows, d.series[key])

  return (
    <>
      {at && (
        <ScopeBar
          label={<>Showing <span className="rt-scope-what">{pick}</span></>}
          action={picked && (
            <>
              {listOf('crashes', 'Open its crashes')}
              {listOf('errors', 'Open its failed requests')}
              <MobLink onOpen={() => page.openTraces(tracesFilters(phoneFilters(dim, picked.phone), state))}>View its events in Mobile Traces</MobLink>
            </>
          )}
          onClear={() => choose(pick)}
          clearLabel={all}
        />
      )}
      <div className="charts-row">
        {cards.map(figure => <FigureCard key={figure} figure={figure} page={page} at={at} />)}
      </div>
      <MobPanel
        page={page}
        title={page.tabLabel(state.tab)}
        menuColumns={figures.map(key => columns[key].label)}
        noun={noun}
        shown={shown.length}
        total={rows.length}
        csv={{
          name: `mobile-${state.tab}`,
          columns: [{ label: dim, value: rowKey }, ...figures.map(key => ({ label: columns[key].csv, value: r => r[key] }))],
          rows: shown,
        }}
        graph={graphs.map(key => (
          <LegendLineChart
            key={key} title={columns[key].label} dataKey={key} fmtFn={columns[key].fmt} axisFormat={columns[key].axis}
            {...lines(data, key)} forWindow={w => lines(mobileGroupsForWindow(w, scope, dim), key)} {...chart}
          />
        ))}
        table={(
          <SortableTable
            key={dim}
            className="mob-table"
            columns={[
              {
                key: 'value', label: head, align: 'left',
                render: r => (
                  <span className="mob-two-top">
                    <button type="button" className="mob-name is-text" aria-pressed={r.value === pick} onClick={(e) => { e.stopPropagation(); choose(r.value) }}>{r.value}</button>
                    {r.isNewest && <span className="kpi-chip mob-chip">Newest</span>}
                  </span>
                ),
              },
              ...figures.map((key) => {
                const { label, render, fmt, info } = columns[key]
                return { key, label, info, render: render ?? (r => fmt(r[key])) }
              }),
            ]}
            rows={shown}
            rowKey={rowKey}
            defaultSort="crashRate"
            onRowClick={r => choose(r.value)}
            selectedKey={pick || undefined}
            empty={q ? `No ${noun} match "${q}"` : 'No sessions in this time range'}
          />
        )}
      />
    </>
  )
}
