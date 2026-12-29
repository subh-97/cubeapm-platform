import { useContext, useMemo } from 'react'
import FilterSelect from '@/components/shared/FilterSelect'
import InfraCard from '@/components/infra/InfraCard'
import FleetCards from '@/components/infra/FleetCards'
import FleetTable from '@/components/infra/FleetTable'
import PlaceNotFound from '@/components/infra/PlaceNotFound'
import { InfraTime, perWindow, named, rowCard, one } from '@/components/infra/infraTime'
import { beforeText } from '@/components/infra/infraPlace'
import { fmtPlainTick, fmtRpm2 } from '@/components/charts/chartDefaults'
import { revealClass } from '@/hooks/useScrollReveal'
import { nginxForWindow } from '@/data/kafkaNginx'
import { previousWindow } from '@/data/errors'
import { previousPeriodText } from '@/utils/errorsPage'
import { NGINX_FIELDS } from '@/utils/tableQuery'
import { infraColor } from '@/utils/chartPalette'

// Infrastructure › Nginx: the hosts, and one host
// (docs/infra/DESIGN-kafka-nginx.md 3.4 and 3.5). stub_status reports traffic
// and connections and nothing about what was answered or how fast, so neither
// page claims a service behind it.

const nginxAt = perWindow(nginxForWindow)

const placeOf = host => ({ source: 'nginx', section: host, section2: null })
const hostPlace = h => placeOf(h.host)
const ALL_HOSTS = placeOf(null)

const RATE = { fmt: fmtPlainTick, tipFmt: fmtRpm2, allowDecimals: false }

const HOST_METRICS = [
  { title: 'Requests per Minute', dataKey: 'requests', seriesOf: h => h.series.requests, ...RATE },
  { title: 'Connections per Minute', dataKey: 'accepted', seriesOf: h => h.series.accepted, ...RATE },
  { title: 'Connections Dropped per Minute', dataKey: 'dropped', seriesOf: h => h.series.dropped, ...RATE },
]

const HOST_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true },
  { key: 'requests', label: 'Requests / min', fmt: fmtRpm2 },
  { key: 'connections', label: 'Connections', fmt: fmtRpm2 },
  { key: 'accepted', label: 'Connections / min', fmt: fmtRpm2 },
  { key: 'dropped', label: 'Connections Dropped / min', fmt: fmtRpm2 },
]

const lines = (h, keys) => keys.map((key, i) => ({ key, label: key, color: infraColor(i), rows: h.series[key] }))

function HostPage({ host, before }) {
  const card = rowCard(host, named(nginxAt, 'host', host.host))
  const then = before.rows.find(h => h.host === host.host)
  const was = key => beforeText(then?.[key], fmtRpm2, before.period)
  const figure = v => fmtRpm2(v) || undefined
  return (
    <div className="infra-card-grid">
      <InfraCard title="Requests per Minute" valueTitle={was('requests')} {...RATE} {...card(h => ({ value: figure(h.requests), series: one(h.host, h.series.requests) }))} />
      <InfraCard title="Connections" valueTitle={was('connections')} area {...RATE} {...card(h => ({ value: figure(h.connections), series: lines(h, ['waiting', 'writing', 'reading']) }))} />
      <InfraCard title="Connections per Minute" valueTitle={was('accepted')} span="full" {...RATE} {...card(h => ({ value: figure(h.accepted), series: lines(h, ['accepted', 'dropped']) }))} />
    </div>
  )
}

/**
 * Nginx, wherever the address points. Props as KafkaView's, `place.section`
 * being the host, and `onOpenLink`, App's, for the machine's own page.
 */
export default function NginxView({ place, onPlace, timeRange, onOpenLink, reveal }) {
  const { win } = useContext(InfraTime)
  const hosts = nginxAt(win)
  const before = useMemo(
    () => ({ rows: nginxAt(previousWindow(win)), period: previousPeriodText(timeRange) }),
    [win, timeRange],
  )
  const section = place?.section

  if (!section) {
    return (
      <>
        <FleetCards rows={hosts} rowsAt={nginxAt} nameKey="host" noun="hosts" metrics={HOST_METRICS} />
        <FleetTable
          rows={hosts}
          columns={HOST_COLUMNS}
          fields={NGINX_FIELDS}
          noun="hosts"
          defaultSort="requests"
          before={before}
          placeOf={hostPlace}
          onPlace={onPlace}
        />
      </>
    )
  }

  const host = hosts.find(h => h.host === section)
  if (!host) {
    return (
      <PlaceNotFound
        title="Host not found"
        description={`No Nginx host called “${section}” reported in this time range.`}
        back={{ label: 'Back to Nginx', place: ALL_HOSTS }}
        onPlace={onPlace}
      />
    )
  }
  return (
    <>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label="Host"
          value={host.host}
          options={hosts.map(h => h.host)}
          onSelect={h => onPlace(placeOf(h))}
        />
        <button
          type="button"
          className="hbtn small infra-strip-end"
          title={`CPU, memory and disk of ${host.host}`}
          onClick={() => onOpenLink?.({ view: 'infra', source: 'host', resource: host.host })}
        >
          Open host metrics
        </button>
      </div>
      <HostPage key={host.host} host={host} before={before} />
    </>
  )
}
