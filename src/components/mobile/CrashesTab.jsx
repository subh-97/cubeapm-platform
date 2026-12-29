import { useMemo } from 'react'
import { mobileCrashesForWindow } from '@/data/mobile'
import { SortableTable } from '@/components/shared/SortableTable'
import InfoTip from '@/components/shared/InfoTip'
import Count from './Count'
import FigureCard from './FigureCard'
import MobPanel from './MobPanel'
import SeenAt from './SeenAt'
import { fmtWhole } from './figures'
import { platformWord, shortException, shortLocation } from './mobileLabels'

const rowKey = r => r.location
const isoOf = ms => (ms == null ? '' : new Date(ms).toISOString())

const CSV_COLUMNS = [
  { label: 'crash_location', value: r => r.location },
  { label: 'exception', value: r => r.exception },
  { label: 'platform', value: r => platformWord(r.platform) },
  { label: 'count', value: r => r.count },
  { label: 'count_previous', value: r => r.prevCount },
  { label: 'devices', value: r => r.devices },
  { label: 'releases', value: r => r.releases.join(' ') },
  { label: 'first_seen', value: r => isoOf(r.firstSeen) },
  { label: 'last_seen', value: r => isoOf(r.lastSeen) },
]

// The cards' muted lines: what each figure is out of. One with nothing to say
// keeps its line, so the three charts stand level.
const NOTHING = '\u00a0'
const ofSessions = s => (s ? `${s.crashes.toLocaleString()} of ${s.launches.toLocaleString()} sessions` : NOTHING)
const ofDevices = s => (s ? `${s.crashedDevices.toLocaleString()} of ${s.devices.toLocaleString()} devices crashed` : NOTHING)
const ofCrashes = s => (s?.crashes ? `Over ${s.crashes.toLocaleString()} ${s.crashes === 1 ? 'crash' : 'crashes'}` : NOTHING)

/** Where the app crashed, most often first. A row opens that crash. */
export default function CrashesTab({ page }) {
  const { win, scope, prevText } = page
  const { rows } = useMemo(() => mobileCrashesForWindow(win, scope), [win, scope])
  const open = r => page.go({ ...page.onTab('crashes'), crash_location: r.location })

  const q = page.search.trim()
  const shown = useMemo(() => {
    const find = q.toLowerCase()
    return find ? rows.filter(r => `${r.location} ${r.exception} ${platformWord(r.platform)}`.toLowerCase().includes(find)) : rows
  }, [rows, q])

  const columns = [
    {
      key: 'location', label: 'Crash location', align: 'left',
      render: r => (
        <span className="mob-two">
          <span className="mob-two-top">
            <button type="button" className="mob-name mono" title={r.location} onClick={(e) => { e.stopPropagation(); open(r) }}>{shortLocation(r.location)}</button>
            {r.isNew && <span className="kpi-chip mob-chip" title={`First reported in ${r.firstSeenIn}, the newest release`}>New in {r.firstSeenIn}</span>}
          </span>
          <span className="mob-two-sub">{shortException(r.exception)} · {platformWord(r.platform)}</span>
        </span>
      ),
    },
    { key: 'count', label: 'Count', render: r => <Count value={r.count} prev={r.prevCount} prevText={prevText} /> },
    { key: 'devices', label: 'Devices', render: r => fmtWhole(r.devices) },
    { key: 'releases', label: 'Releases', sortable: false, render: r => <span title={r.releases.join(', ')}>{r.releases.length === 1 ? r.releases[0] : r.releases.length}</span> },
    {
      key: 'firstSeen', label: 'First seen', render: r => <SeenAt ms={r.firstSeen} />,
      info: <InfoTip label="About First seen">When this location was first reported, in any time range.</InfoTip>,
    },
    {
      key: 'lastSeen', label: 'Last seen', render: r => <SeenAt ms={r.lastSeen} />,
      info: <InfoTip label="About Last seen">The latest crash here in the time range.</InfoTip>,
    },
  ]

  return (
    <>
      <div className="charts-row">
        <FigureCard figure="crashRate" page={page} note={ofSessions} />
        <FigureCard figure="crashFree" page={page} note={ofDevices} />
        <FigureCard figure="memoryMb" page={page} note={ofCrashes} />
      </div>
      <MobPanel
        page={page}
        title="Crash locations"
        noun="crash locations"
        searchPlaceholder="Search locations or exceptions…"
        shown={shown.length}
        total={rows.length}
        csv={{ name: 'mobile-crashes', columns: CSV_COLUMNS, rows: shown }}
        table={(
          <SortableTable
            className="mob-table mob-crashes"
            columns={columns}
            rows={shown}
            rowKey={rowKey}
            defaultSort="count"
            onRowClick={open}
            empty={q ? `No crash locations match "${q}"` : 'No crashes in this time range'}
          />
        )}
      />
    </>
  )
}
