import { useContext, useMemo } from 'react'
import FilterSelect from '@/components/shared/FilterSelect'
import InfraCard from '@/components/infra/InfraCard'
import FleetCards from '@/components/infra/FleetCards'
import FleetTable from '@/components/infra/FleetTable'
import PlaceNotFound from '@/components/infra/PlaceNotFound'
import StackPanel from '@/components/infra/StackPanel'
import { InfraTime, perWindow, named, rowCard, one, fmtFineTick } from '@/components/infra/infraTime'
import { beforeText } from '@/components/infra/infraPlace'
import { GROUP_LAG_INFO } from '@/components/infra/infraStack'
import { fmtCount, fmtPlainTick, fmtRpm2 } from '@/components/charts/chartDefaults'
import { revealClass } from '@/hooks/useScrollReveal'
import { kafkaForWindow } from '@/data/kafkaNginx'
import { previousWindow } from '@/data/errors'
import { previousPeriodText } from '@/utils/errorsPage'
import { KAFKA_FIELDS } from '@/utils/tableQuery'
import { infraColor } from '@/utils/chartPalette'

// Infrastructure › Kafka: the clusters, one cluster, one topic
// (docs/infra/DESIGN-kafka-nginx.md 3.1 to 3.3). The question a reader brings
// is whether a consumer group is falling behind, so lag leads each page that
// can break it down, with messages in and messages read under it to say why.

const kafkaAt = perWindow(kafkaForWindow)

const placeOf = (cluster, topic = null) => ({ source: 'kafka', section: cluster, section2: topic })
const clusterPlace = c => placeOf(c.cluster)
const ALL_CLUSTERS = placeOf(null)

const CLUSTER_METRICS = [
  { title: 'Topics', dataKey: 'topicCount', seriesOf: c => c.series.topics, fmt: fmtCount, tipFmt: fmtCount, allowDecimals: false },
  { title: 'Messages In per Minute', dataKey: 'msgsIn', seriesOf: c => c.series.msgsIn, fmt: fmtPlainTick, tipFmt: fmtRpm2 },
  { title: 'Total Lag', dataKey: 'lag', seriesOf: c => c.series.lag, fmt: fmtPlainTick, tipFmt: fmtRpm2 },
]

const CLUSTER_COLUMNS = [
  { key: 'cluster', label: 'Cluster', align: 'left', mono: true },
  { key: 'brokers', label: 'Brokers', fmt: fmtCount },
  { key: 'topicCount', label: 'Topics', fmt: fmtCount },
  { key: 'groupCount', label: 'Consumer Groups', fmt: fmtCount },
  { key: 'msgsIn', label: 'Messages In / min', fmt: fmtRpm2 },
  { key: 'lag', label: 'Total Lag', fmt: fmtRpm2 },
]

// A cluster's breakdowns, by topic or by consumer group: which of its lists a
// panel's layers are, and which reading of each. A group with `topicInLabel`
// says what it reads, since lag belongs to a group and a topic together.
const PANELS = {
  lag: {
    title: 'Consumer Group Lag',
    list: 'groups',
    reading: 'lag',
    topicInLabel: true,
    info: GROUP_LAG_INFO,
  },
  msgsIn: { title: 'Messages In per Minute', list: 'topics', reading: 'msgsIn' },
  consumed: { title: 'Messages Consumed per Minute', list: 'groups', reading: 'consumed' },
  partitions: { title: 'Partitions', list: 'topics', reading: 'partitions', fmt: fmtCount, tick: fmtCount, whole: true },
  members: {
    title: 'Consumer Group Members',
    list: 'groups',
    reading: 'members',
    tick: fmtFineTick,
    info: 'Consumers connected to the group, sampled once a minute. A consumer that connects, reads and leaves between two samples is not counted, so a group can read messages while this shows 0.',
  },
}

/**
 * A breakdown's layers over one window. A group takes its topic's colour, so a
 * topic is one colour on all five panels, and in both charts of a Compare.
 */
function layersIn(cluster, { list, reading, topicInLabel }, topic) {
  if (!cluster) return []
  return cluster[list].filter(it => !topic || it.topic === topic).map(it => ({
    key: it.group ?? it.topic,
    label: topicInLabel && !topic ? `${it.group} · ${it.topic}` : it.group ?? it.topic,
    color: infraColor(cluster.topics.findIndex(t => t.topic === it.topic)),
    value: it[reading],
    series: it.series[reading],
    place: topic ? null : placeOf(cluster.cluster, it.topic),
  }))
}

/** One breakdown of a cluster. With `topic` it is that topic's own, which has nowhere further to open. */
function KafkaPanel({ panel, cluster, topic = null, onPlace }) {
  const { title, info, list, fmt, tick, whole } = panel
  const layersAt = useMemo(() => {
    const clusterIn = named(kafkaAt, 'cluster', cluster)
    return w => layersIn(clusterIn(w), panel, topic)
  }, [panel, cluster, topic])
  return <StackPanel title={title} info={info} noun={list} layersAt={layersAt} fmt={fmt} tick={tick} whole={whole} onPlace={onPlace} />
}

function ClusterPage({ cluster, before, onPlace }) {
  const name = cluster.cluster
  const card = rowCard(cluster, named(kafkaAt, 'cluster', name))
  const then = before.rows.find(c => c.cluster === name)
  const panel = p => <KafkaPanel panel={p} cluster={name} onPlace={onPlace} />
  return (
    <>
      {panel(PANELS.lag)}
      {panel(PANELS.msgsIn)}
      {panel(PANELS.consumed)}
      <div className="infra-card-grid">
        <InfraCard title="Brokers" valueTitle={beforeText(then?.brokers, fmtCount, before.period)} allowDecimals={false} fmt={fmtCount} {...card(c => ({ value: fmtCount(c.brokers) || undefined, series: one(name, c.series.brokers) }))} />
        <InfraCard title="Topics" valueTitle={beforeText(then?.topicCount, fmtCount, before.period)} allowDecimals={false} fmt={fmtCount} {...card(c => ({ value: fmtCount(c.topicCount) || undefined, series: one(name, c.series.topics) }))} />
      </div>
      {panel(PANELS.partitions)}
      {panel(PANELS.members)}
    </>
  )
}

function TopicPage({ cluster, topic, before, onPlace }) {
  const name = cluster.cluster
  const topicIn = c => c?.topics.find(t => t.topic === topic.topic) ?? null
  const clusterIn = named(kafkaAt, 'cluster', name)
  const card = rowCard(topic, w => topicIn(clusterIn(w)))
  const then = topicIn(before.rows.find(c => c.cluster === name))
  const panel = p => <KafkaPanel panel={p} cluster={name} topic={topic.topic} onPlace={onPlace} />
  return (
    <>
      {panel(PANELS.lag)}
      {panel(PANELS.consumed)}
      <div className="infra-card-grid">
        <InfraCard title="Messages In per Minute" valueTitle={beforeText(then?.msgsIn, fmtRpm2, before.period)} fmt={fmtPlainTick} tipFmt={fmtRpm2} {...card(t => ({ value: fmtRpm2(t.msgsIn) || undefined, series: one(t.topic, t.series.msgsIn) }))} />
        <InfraCard title="Partitions" valueTitle={beforeText(then?.partitions, fmtCount, before.period)} allowDecimals={false} fmt={fmtCount} {...card(t => ({ value: fmtCount(t.partitions) || undefined, series: one(t.topic, t.series.partitions) }))} />
      </div>
    </>
  )
}

/**
 * Kafka, wherever the address points.
 *
 *   place       { source: 'kafka', section, section2 } off the address: the
 *               cluster, then the topic in it
 *   onPlace     goes to another place in Kafka or Nginx, as a step of history
 *   timeRange   the app's range, for the words a comparison is named with
 *   reveal      the scroll-reveal state the strip takes its class from
 *
 * The window, the drag and the syncId come from InfraTime, as for every view
 * here. No router hooks: the page's tests render it without a Router.
 */
export default function KafkaView({ place, onPlace, timeRange, reveal }) {
  const { win } = useContext(InfraTime)
  const clusters = kafkaAt(win)
  // Memoised because previousWindow makes a new window each time it is asked,
  // and a new window is a new build of everything in it.
  const before = useMemo(
    () => ({ rows: kafkaAt(previousWindow(win)), period: previousPeriodText(timeRange) }),
    [win, timeRange],
  )
  const section = place?.section
  const section2 = place?.section2

  if (!section) {
    return (
      <>
        <FleetCards rows={clusters} rowsAt={kafkaAt} nameKey="cluster" noun="clusters" metrics={CLUSTER_METRICS} before={before} />
        <FleetTable
          rows={clusters}
          columns={CLUSTER_COLUMNS}
          fields={KAFKA_FIELDS}
          noun="clusters"
          defaultSort="lag"
          before={before}
          placeOf={clusterPlace}
          onPlace={onPlace}
        />
      </>
    )
  }

  const cluster = clusters.find(c => c.cluster === section)
  if (!cluster) {
    return (
      <PlaceNotFound
        title="Cluster not found"
        description={`No Kafka cluster called “${section}” reported in this time range.`}
        back={{ label: 'Back to Kafka', place: ALL_CLUSTERS }}
        onPlace={onPlace}
      />
    )
  }
  const topic = section2 ? cluster.topics.find(t => t.topic === section2) : null

  // The strip is drawn above both pages, so the select a reader has just used
  // is still there, with the focus, when the page under it changes. The pages
  // are keyed on where they are, so a legend search or an isolated layer does
  // not follow the reader to another topic.
  return (
    <>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label="Cluster"
          value={cluster.cluster}
          options={clusters.map(c => c.cluster)}
          onSelect={c => onPlace(placeOf(c))}
        />
        <FilterSelect
          className="is-endpoint"
          label="Topic"
          value={topic?.topic ?? ''}
          options={cluster.topics.map(t => t.topic)}
          placeholder="ALL"
          clearLabel="ALL"
          onSelect={t => onPlace(placeOf(cluster.cluster, t || null))}
        />
      </div>
      {!section2 ? (
        <ClusterPage key={section} cluster={cluster} before={before} onPlace={onPlace} />
      ) : topic ? (
        <TopicPage key={`${section}/${section2}`} cluster={cluster} topic={topic} before={before} onPlace={onPlace} />
      ) : (
        <PlaceNotFound
          title="Topic not found"
          description={`${cluster.cluster} has no topic called “${section2}” in this time range.`}
          back={{ label: `Back to ${cluster.cluster}`, place: placeOf(cluster.cluster) }}
          onPlace={onPlace}
        />
      )}
    </>
  )
}
