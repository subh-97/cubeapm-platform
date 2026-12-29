import { perWindow } from '@/components/infra/infraTime'
import { GROUP_LAG_INFO } from '@/components/infra/infraStack'
import { fmtBytes, fmtCount, fmtPct1, fmtPctTick, fmtPlainTick, fmtRpm2 } from '@/components/charts/chartDefaults'
import { QUEUE_BROKER_FIELDS, QUEUE_CLUSTER_FIELDS } from '@/utils/tableQuery'
import { amazonMqForWindow, mskForWindow, rabbitForWindow } from '@/data/messageQueues'

// RabbitMQ, Amazon MQ and Amazon MSK as QueueSystemView draws them, one entry
// each, by the Infrastructure list's id (docs/infra/DESIGN-queues.md). The titles
// and the columns are production's. The order is Kafka's page's here: lag
// first, then what arrives and what is read, which say why, then the machines
// and the counts.
//
// An entry is
//   cluster, item         what one of its clusters and one of its queues are
//                         called
//   rowsAt                w → its clusters (data/messageQueues), built once a window
//   fields                what the table is searched by
//   metrics, columns      the fleet's cards and its table (FleetCards, FleetTable)
//   clusterPage, itemPage the sections of a cluster's and a queue's page
//
// A section is either `stack`, one breakdown (StackPanel) of a reading by the
// cluster's `items` or its `groups`, or `cards`, a row or more of single charts.
// A card draws the reading of the page's own subject, or with `by` a line for
// each of its brokers or groups.

const COUNT = { fmt: fmtCount, tipFmt: fmtCount, allowDecimals: false }
const RATE = { fmt: fmtPlainTick, tipFmt: fmtRpm2 }
const BYTES = { fmt: fmtBytes }
// Thousands always to one decimal. An axis is as wide as the labels of its top
// and its quarters, and "10.5K" is cut short on one sized for "12K" and "9K".
const TRAFFIC = { fmt: v => (Math.abs(v) >= 1000 && Math.abs(v) < 1e6 ? `${(v / 1000).toFixed(1)}K` : fmtBytes(v)) }
const PERCENT = { fmt: fmtPctTick, tipFmt: fmtPct1 }
const SECONDS = { fmt: v => (v == null ? '' : `${fmtPlainTick(v)} s`), tipFmt: v => (v == null ? '' : `${v.toFixed(2)} s`) }
const WHOLE = { fmt: fmtCount, tick: fmtCount, whole: true }

const QUEUE_LAG_INFO = 'Messages in the queue that no consumer has acknowledged yet. A line that stays level belongs to a queue whose consumers are keeping up, however high it sits. A line that only climbs belongs to one that is falling behind.'
const DROPPED_INFO = 'Messages that left the queue without being acknowledged: they expired, or ran out of retries.'

const fleetMetrics = itemsTitle => [
  { title: itemsTitle, dataKey: 'itemCount', seriesOf: c => c.series.itemCount, ...COUNT },
  { title: 'Messages In per Minute', dataKey: 'msgsIn', seriesOf: c => c.series.msgsIn, ...RATE },
  { title: 'Total Lag', dataKey: 'lag', seriesOf: c => c.series.lag, ...RATE },
]
const nameColumn = label => ({ key: 'name', label, align: 'left', mono: true })
const MESSAGES_COLUMNS = [
  { key: 'msgsIn', label: 'Messages In / min', fmt: fmtRpm2 },
  { key: 'lag', label: 'Total Lag', fmt: fmtRpm2 },
]

const byItem = (title, reading, more) => ({ stack: { title, by: 'items', reading, ...more } })
const QUEUE_LAG = byItem('Queue Lag', 'lag', { info: QUEUE_LAG_INFO })
const MESSAGES_IN = byItem('Messages In per Minute', 'msgsIn')
const ACKNOWLEDGED = byItem('Messages Acknowledged per Minute', 'acked')
const CONSUMERS = byItem('Consumers', 'consumers', WHOLE)

const LAG_CARD = { title: 'Queue Lag', reading: 'lag', info: QUEUE_LAG_INFO, span: 'full', ...RATE }
const IN_CARD = { title: 'Messages In per Minute', reading: 'msgsIn', ...RATE }
const ACKNOWLEDGED_CARD = { title: 'Messages Acknowledged per Minute', reading: 'acked', ...RATE }
const CONSUMERS_CARD = { title: 'Consumers', reading: 'consumers', ...COUNT }

// A time is not a quantity: two groups' waits do not add up to a third. So these
// are lines with a legend, where the lag they come from is a stack with a Total.
const LAG_TIME = {
  cards: [{
    title: 'Consumer Group Lag (time estimate)', reading: 'lagTime', by: 'groups', span: 'full', ...SECONDS,
    info: 'How long a group needs to read what is waiting, at the rate it is reading now.',
  }],
}
const GROUP_LAG = { stack: { title: 'Consumer Group Lag', by: 'groups', reading: 'lag', info: GROUP_LAG_INFO } }

export const QUEUE_SYSTEMS = {
  rabbit: {
    cluster: 'cluster',
    item: 'queue',
    rowsAt: perWindow(rabbitForWindow),
    fields: QUEUE_CLUSTER_FIELDS,
    metrics: fleetMetrics('Queues'),
    columns: [
      nameColumn('Cluster'),
      { key: 'nodes', label: 'Nodes', fmt: fmtCount },
      { key: 'itemCount', label: 'Queues', fmt: fmtCount },
      { key: 'consumers', label: 'Consumers', fmt: fmtCount },
      ...MESSAGES_COLUMNS,
    ],
    clusterPage: [
      QUEUE_LAG,
      MESSAGES_IN,
      ACKNOWLEDGED,
      byItem('Messages Dropped per Minute', 'dropped', { info: DROPPED_INFO }),
      { cards: [{ title: 'Nodes', reading: 'nodes', ...COUNT }, { title: 'Queues', reading: 'itemCount', ...COUNT }] },
      CONSUMERS,
    ],
    itemPage: [
      { cards: [
        LAG_CARD,
        IN_CARD,
        ACKNOWLEDGED_CARD,
        { title: 'Messages Dropped per Minute', reading: 'dropped', info: DROPPED_INFO, ...RATE },
        CONSUMERS_CARD,
      ] },
    ],
  },

  'aws-amazonmq': {
    cluster: 'broker',
    item: 'queue',
    rowsAt: perWindow(amazonMqForWindow),
    fields: QUEUE_BROKER_FIELDS,
    metrics: fleetMetrics('Queues'),
    columns: [
      nameColumn('Broker'),
      { key: 'nodes', label: 'Nodes', fmt: fmtCount },
      { key: 'connections', label: 'Connections', fmt: fmtCount },
      { key: 'itemCount', label: 'Queues', fmt: fmtCount },
      { key: 'consumers', label: 'Consumers', fmt: fmtCount },
      ...MESSAGES_COLUMNS,
    ],
    clusterPage: [
      QUEUE_LAG,
      // Ours, as Connections below is: production's broker has what was read and
      // not what arrived, so its lag cannot be explained there.
      MESSAGES_IN,
      ACKNOWLEDGED,
      { cards: [
        { title: 'CPU Used %', reading: 'cpu', span: 'third', ...PERCENT },
        { title: 'Memory Used (bytes)', reading: 'memory', span: 'third', ...BYTES },
        { title: 'Disk Free (bytes)', reading: 'diskFree', span: 'third', ...BYTES },
      ] },
      { cards: [
        { title: 'Queues', reading: 'itemCount', ...COUNT },
        { title: 'Connections', reading: 'connections', ...COUNT },
      ] },
      CONSUMERS,
    ],
    // Production's has the lag alone; the other three are ours.
    itemPage: [{ cards: [{ ...LAG_CARD, span: 'half' }, IN_CARD, ACKNOWLEDGED_CARD, CONSUMERS_CARD] }],
  },

  'aws-msk': {
    cluster: 'cluster',
    item: 'topic',
    rowsAt: perWindow(mskForWindow),
    fields: QUEUE_CLUSTER_FIELDS,
    metrics: fleetMetrics('Topics'),
    columns: [
      nameColumn('Cluster'),
      { key: 'nodes', label: 'Brokers', fmt: fmtCount },
      { key: 'itemCount', label: 'Topics', fmt: fmtCount },
      { key: 'groupCount', label: 'Consumer Groups', fmt: fmtCount },
      ...MESSAGES_COLUMNS,
      { key: 'disk', label: 'Disk Used (%)', fmt: fmtPct1, bar: true },
    ],
    clusterPage: [
      GROUP_LAG,
      LAG_TIME,
      MESSAGES_IN,
      { cards: [
        { title: 'Network In (bytes/s)', reading: 'netIn', by: 'brokers', area: true, ...TRAFFIC },
        { title: 'Network Out (bytes/s)', reading: 'netOut', by: 'brokers', area: true, ...TRAFFIC },
      ] },
      { cards: [
        { title: 'CPU Used (%)', reading: 'cpu', by: 'brokers', span: 'third', ...PERCENT },
        { title: 'Memory Used (%)', reading: 'memory', by: 'brokers', span: 'third', ...PERCENT },
        { title: 'Disk Used (%)', reading: 'disk', by: 'brokers', span: 'third', ...PERCENT },
      ] },
      { cards: [
        { title: 'Partitions', reading: 'partitions', span: 'third', ...COUNT },
        { title: 'Under-replicated Partitions', reading: 'underReplicated', span: 'third', info: 'Partitions with a copy that is behind the others. Above 0, a broker is slow or away.', ...COUNT },
        { title: 'Offline Partitions', reading: 'offline', span: 'third', info: 'Partitions with no broker to serve them. Above 0, their messages cannot be written or read.', ...COUNT },
        { title: 'Active Controllers', reading: 'controllers', span: 'third', info: 'The broker that manages the cluster. There is always exactly one while the cluster is well.', ...COUNT },
        { title: 'Brokers', reading: 'nodes', span: 'third', ...COUNT },
        { title: 'Topics', reading: 'itemCount', span: 'third', ...COUNT },
      ] },
    ],
    itemPage: [
      GROUP_LAG,
      LAG_TIME,
      { cards: [
        { title: 'Messages In per Minute', reading: 'msgsIn', span: 'third', ...RATE },
        { title: 'Network In (bytes/s)', reading: 'netIn', span: 'third', ...TRAFFIC },
        { title: 'Network Out (bytes/s)', reading: 'netOut', span: 'third', ...TRAFFIC },
      ] },
    ],
  },
}
