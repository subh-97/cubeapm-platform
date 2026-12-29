import { useContext, useMemo } from 'react'
import FilterSelect from '@/components/shared/FilterSelect'
import InfoTip from '@/components/shared/InfoTip'
import InfraCard from '@/components/infra/InfraCard'
import FleetCards from '@/components/infra/FleetCards'
import FleetTable from '@/components/infra/FleetTable'
import PlaceNotFound from '@/components/infra/PlaceNotFound'
import StackPanel from '@/components/infra/StackPanel'
import { InfraTime, named, rowCard, one } from '@/components/infra/infraTime'
import { beforeText } from '@/components/infra/infraPlace'
import { QUEUE_SYSTEMS } from '@/components/infra/queueSystems'
import { revealClass } from '@/hooks/useScrollReveal'
import { previousWindow } from '@/data/errors'
import { previousPeriodText } from '@/utils/errorsPage'
import { infraColor } from '@/utils/chartPalette'
import { INFRA_SOURCE_INDEX } from '@/data/observability'
import './queues.css'

// Infrastructure › RabbitMQ, Amazon MQ and Amazon MSK: the clusters, one
// cluster, one queue or topic (docs/infra/DESIGN-queues.md). It is Kafka's page
// (KafkaView) for systems with charts of their own, so what each draws is
// written down (queueSystems.js) and this draws it.

const capital = word => word[0].toUpperCase() + word.slice(1)

const itemIn = (cluster, name) => cluster?.items.find(it => it.name === name) ?? null

/**
 * The things a reading is broken down by, each with its key, its name and its
 * colour: a cluster's `items`, its consumer `groups` or its `brokers`. With
 * `item`, only what belongs to that one queue or topic.
 *
 * A topic's colour is its place in the data, and a group takes its topic's, as
 * on Kafka. Where a second group reads the same topic it takes a colour past the
 * topics' own: two layers of one stack cannot share one.
 */
function partsOf(cluster, by, item = null) {
  if (!cluster) return []
  if (by === 'brokers') return cluster.brokers.map((b, i) => ({ key: b.name, label: b.name, color: infraColor(i), part: b }))
  const place = new Map(cluster.items.map((it, i) => [it.name, i]))
  if (by === 'items') {
    return cluster.items.map(it => ({ key: it.name, label: it.name, color: infraColor(place.get(it.name)), part: it, item: it.name }))
      .filter(p => !item || p.item === item)
  }
  const read = new Set()
  let spare = cluster.items.length
  return cluster.groups.map(g => {
    const second = read.has(g.item)
    read.add(g.item)
    const name = `${g.name} · ${g.item}`
    return { key: name, label: item ? g.name : name, color: infraColor(second ? spare++ : place.get(g.item)), part: g, item: g.item }
  }).filter(p => !item || p.item === item)
}

/** One breakdown of a cluster. With `item` it is that queue's or topic's own, which has nowhere further to open. */
function SystemStack({ stack, system, cluster, item, onPlace }) {
  const { title, info, by, reading, fmt, tick, whole } = stack
  const { rowsAt, item: itemNoun } = QUEUE_SYSTEMS[system]
  const layersAt = useMemo(() => {
    const clusterIn = named(rowsAt, 'name', cluster)
    return w => partsOf(clusterIn(w), by, item).map(({ key, label, color, part, item: name }) => ({
      key, label, color,
      value: part[reading],
      series: part.series[reading],
      place: item ? null : { source: system, section: cluster, section2: name },
    }))
  }, [rowsAt, by, reading, system, cluster, item])
  return (
    <StackPanel
      title={title}
      info={info}
      noun={by === 'groups' ? 'groups' : `${itemNoun}s`}
      layersAt={layersAt}
      ranked
      fmt={fmt}
      tick={tick}
      whole={whole}
      onPlace={onPlace}
    />
  )
}

/**
 * One card of a cluster's page, or of a queue's with `item`. The figure beside
 * its title is the subject's own reading, whatever its lines are; a reading that
 * cannot be put in one figure (the groups' times) has none.
 */
function SystemCard({ card, system, cluster, item, before }) {
  const { title, info, reading, by, span, area, fmt, tipFmt = fmt, allowDecimals } = card
  const clusterIn = named(QUEUE_SYSTEMS[system].rowsAt, 'name', cluster.name)
  const subjectOf = c => (item ? itemIn(c, item) : c)
  const draw = c => {
    const subject = subjectOf(c)
    return {
      value: tipFmt(subject?.[reading]) || undefined,
      series: by
        ? partsOf(c, by, item).map(({ key, label, color, part }) => ({ key, label, color, rows: part.series[reading] }))
        : subject && one(subject.name, subject.series[reading]),
    }
  }
  return (
    <InfraCard
      title={title}
      info={info && <InfoTip label={`About ${title.toLowerCase()}`}>{info}</InfoTip>}
      valueTitle={beforeText(subjectOf(before.rows.find(c => c.name === cluster.name))?.[reading], tipFmt, before.period)}
      span={span}
      area={area}
      fmt={fmt}
      tipFmt={tipFmt}
      allowDecimals={allowDecimals}
      {...rowCard(cluster, clusterIn)(draw)}
    />
  )
}

// Three readings that belong together stay one row where the page is narrow, as a
// fleet's do, rather than two and one.
const gridOf = cards => `infra-card-grid${cards.some(c => c.span === 'third') ? ' is-fleet' : ''}`

function Sections({ sections, system, cluster, item = null, before, onPlace }) {
  return sections.map(({ stack, cards }) => (stack ? (
    <SystemStack key={stack.title} stack={stack} system={system} cluster={cluster.name} item={item} onPlace={onPlace} />
  ) : (
    <div key={cards[0].title} className={gridOf(cards)}>
      {cards.map(card => <SystemCard key={card.title} card={card} system={system} cluster={cluster} item={item} before={before} />)}
    </div>
  )))
}

/**
 * RabbitMQ, Amazon MQ or Amazon MSK, wherever the address points.
 *
 *   system     which of them: the source list's id and `place.source` alike
 *   place      { source, section, section2 } off the address: the cluster or
 *              broker, then the queue or topic in it; null for none
 *   onPlace    goes to another place, as a step of history
 *   timeRange  the app's range, for the words a comparison is named with
 *   reveal     the scroll-reveal state the strip takes its class from
 *
 * The window, the drag and the syncId come from InfraTime, as KafkaView's do. No
 * router hooks: the page's tests render it without a Router.
 */
export default function QueueSystemView({ system, place, onPlace, timeRange, reveal }) {
  const { win } = useContext(InfraTime)
  const { cluster: clusterNoun, item: itemNoun, rowsAt, fields, metrics, columns, clusterPage, itemPage } = QUEUE_SYSTEMS[system]
  const clusters = rowsAt(win)
  // Memoised because previousWindow makes a new window each time it is asked,
  // and a new window is a new build of everything in it.
  const before = useMemo(
    () => ({ rows: rowsAt(previousWindow(win)), period: previousPeriodText(timeRange) }),
    [rowsAt, win, timeRange],
  )
  const placeOf = (section = null, section2 = null) => ({ source: system, section, section2 })
  const section = place?.section
  const section2 = place?.section2

  if (!section) {
    return (
      <>
        <FleetCards rows={clusters} rowsAt={rowsAt} nameKey="name" noun={`${clusterNoun}s`} metrics={metrics} before={before} />
        <FleetTable
          rows={clusters}
          columns={columns}
          fields={fields}
          noun={`${clusterNoun}s`}
          defaultSort="lag"
          className="queue-table"
          before={before}
          placeOf={c => placeOf(c.name)}
          onPlace={onPlace}
        />
      </>
    )
  }

  const cluster = clusters.find(c => c.name === section)
  if (!cluster) {
    // By the source list's name, which is lit beside this and is the page the
    // button goes back to.
    const { label } = INFRA_SOURCE_INDEX[system]
    return (
      <PlaceNotFound
        title={`${capital(clusterNoun)} not found`}
        description={`No ${label} ${clusterNoun} called “${section}” reported in this time range.`}
        back={{ label: `Back to ${label}`, place: placeOf() }}
        onPlace={onPlace}
      />
    )
  }
  const item = section2 ? itemIn(cluster, section2) : null

  // The strip is drawn above both pages, so the select a reader has just used is
  // still there, with the focus, when the page under it changes. The pages are
  // keyed on where they are, so a legend search or an isolated layer does not
  // follow the reader to another queue.
  return (
    <>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label={capital(clusterNoun)}
          value={cluster.name}
          options={clusters.map(c => c.name)}
          onSelect={c => onPlace(placeOf(c))}
        />
        <FilterSelect
          className="is-endpoint"
          label={capital(itemNoun)}
          value={item?.name ?? ''}
          options={cluster.items.map(it => it.name)}
          placeholder="ALL"
          clearLabel="ALL"
          onSelect={it => onPlace(placeOf(cluster.name, it || null))}
        />
      </div>
      {!section2 ? (
        <Sections key={section} sections={clusterPage} system={system} cluster={cluster} before={before} onPlace={onPlace} />
      ) : item ? (
        <Sections key={`${section}/${section2}`} sections={itemPage} system={system} cluster={cluster} item={item.name} before={before} onPlace={onPlace} />
      ) : (
        <PlaceNotFound
          title={`${capital(itemNoun)} not found`}
          description={`${cluster.name} has no ${itemNoun} called “${section2}” in this time range.`}
          back={{ label: `Back to ${cluster.name}`, place: placeOf(cluster.name) }}
          onPlace={onPlace}
        />
      )}
    </>
  )
}
