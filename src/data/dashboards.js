// The dashboards a viewer finds on arrival (docs/decisions/dashboards.md).
//
// Production's list on the playground is empty (its list call fails, study
// D1), and an empty list is the blank screen CLAUDE.md rule 5 forbids, so the
// demo opens on three dashboards. They are written in production's saved
// shape (study §19) less its group (this build has none), with one addition:
// a threshold or mapping names a severity rather than a hex (rule 1).
//
// Every query runs through Explore's engine over the same mock stores the rest
// of the app reads, so payment-service's incident is on these dashboards where
// it is on the service page, and the time range moves them all together.

import { buildQuickQuery, buildLogsqlQuery, emptyPair } from '@/utils/explore/builders'

export const DASHBOARDS_SEED_VERSION = 1

const pair = (label, ...values) => ({ label, operator: '=', values })
const SVC = pair('service', '{{service}}')

function quick(calculate, { title = '', labelPairs = [emptyPair()], groupBy = [], value = '90', ...rest } = {}) {
  const model = { type: 'quick', calculate, value, labelPairs, groupBy }
  return {
    title,
    unit: /^latency_/.test(calculate) ? 'time' : 'number',
    datasource: 'prometheus',
    query: buildQuickQuery(model),
    model,
    ...rest,
  }
}

function code(query, { title = '', unit = 'number', ...rest } = {}) {
  return { title, unit, datasource: 'prometheus', query, model: null, ...rest }
}

function logs(streamPairs, labelPairs, { title = '' } = {}) {
  const model = { type: 'builder', streamPairs, labelPairs, pipes: [] }
  return { title, unit: 'number', datasource: 'vlogs', query: buildLogsqlQuery(model), model }
}

const BASE = { legend: { pos: 'right', label: [], formula: 'avg' }, stack: false, showSearch: false, defaultSortCol: 0 }
const cfg = (queries, extra = {}) => ({ ...BASE, queries, ...extra })
const at = (x, y, w, h) => ({ x, y, w, h })

const ERR_STEPS = { steps: [{ value: 1, status: 'warning' }, { value: 3, status: 'critical' }] }
// Latency reads in seconds here (the engine's unit); 150 ms and 300 ms are the
// badge's own scale (status.js THRESHOLDS).
const P90_STEPS = { steps: [{ value: 0.15, status: 'warning' }, { value: 0.3, status: 'critical' }] }

const SERVICE_VARIABLE = {
  name: 'service',
  label: 'service',
  datasource: 'prometheus',
  source: 'metric_label',
  multi: false,
  options: [],
  initialValue: { items: ['payment-service'], exclude: false },
}

function paymentsDashboard() {
  return {
    id: 101,
    title: 'Payments pipeline monitor',
    config: {},
    permissions: [],
    variables: [SERVICE_VARIABLE],
    panels: [
      { id: 1001, type: 'scorecard', title: 'Error rate', layout: at(0, 0, 3, 4), config: cfg([
        quick('error_percentage', { labelPairs: [SVC], thresholds: ERR_STEPS }),
        quick('rpm', { title: 'RPM', labelPairs: [SVC] }),
      ]) },
      { id: 1002, type: 'scorecard', title: 'p90 latency', layout: at(3, 0, 3, 4), config: cfg([
        quick('latency_percentile', { labelPairs: [SVC], thresholds: P90_STEPS }),
      ]) },
      { id: 1003, type: 'scorecard', title: 'Throughput', layout: at(6, 0, 3, 4), config: cfg([
        quick('rpm', { labelPairs: [SVC] }),
      ]) },
      { id: 1004, type: 'scorecard', title: 'Avg latency', layout: at(9, 0, 3, 4), config: cfg([
        quick('latency_average', { labelPairs: [SVC], thresholds: P90_STEPS }),
      ]) },
      { id: 1005, type: 'linechart', title: 'Latency · {{service}}', layout: at(0, 4, 8, 8), config: cfg([
        quick('latency_percentile', { title: 'p90', labelPairs: [SVC] }),
        quick('latency_average', { title: 'avg', labelPairs: [SVC] }),
      ]) },
      { id: 1006, type: 'markdown', title: 'On-call notes', layout: at(8, 4, 4, 8), config: { ...BASE, queries: [], markdown: {
        fontSize: 13,
        text: [
          '## Payments on-call',
          '**Owner:** payments team · `#pay-oncall`',
          '',
          '- p90 over **300 ms** or error rate over **3%** pages on-call.',
          '- Check `redis.0` first: pool exhaustion is the usual cause.',
          '- Runbook: [Payments incident runbook](https://example.com/runbooks/payments)',
        ].join('\n'),
      } } },
      { id: 1007, type: 'bar_horizontal', title: 'Throughput by service', layout: at(0, 12, 6, 8), config: cfg([
        quick('rpm', { groupBy: ['service'] }),
      ]) },
      { id: 1008, type: 'treemap', title: 'Traffic share', layout: at(6, 12, 6, 8), config: cfg([
        quick('rpm', { groupBy: ['service'] }),
      ]) },
      { id: 1009, type: 'table', title: 'Services', layout: at(0, 20, 8, 8), config: cfg([
        quick('rpm', { title: 'RPM', groupBy: ['service'] }),
        quick('error_percentage', { title: 'Error %', groupBy: ['service'], thresholds: ERR_STEPS }),
        quick('latency_percentile', { title: 'p90', groupBy: ['service'], thresholds: P90_STEPS }),
      ], { showSearch: true, defaultSortCol: 2 }) },
      { id: 1010, type: 'pie', title: 'Errors by HTTP code · {{service}}', layout: at(8, 20, 4, 8), config: cfg([
        code('sum(rate(cube_apm_calls_total{service="{{service}}", span_kind=~"server|consumer", status_code="ERROR"} default 0)) by (http_code) * 60'),
      ]) },
      { id: 1011, type: 'logs', title: 'Payment errors', layout: at(0, 28, 12, 9), config: {
        ...BASE,
        queries: [logs([pair('service', 'payment')], [pair('log.level', 'error')])],
        logs: { showFieldsSelector: false, showAllFields: false, fields: ['log.exception.type', 'http.status', 'duration_ms'], showMenu: true, showText: true, showStream: false, loadOnScroll: true },
      } },
    ],
  }
}

function overviewDashboard() {
  return {
    id: 102,
    title: 'Service health overview',
    config: {},
    permissions: [],
    variables: [],
    panels: [
      { id: 2001, type: 'scorecard', title: 'Total throughput', layout: at(0, 0, 4, 4), config: cfg([
        quick('rpm'),
      ]) },
      { id: 2002, type: 'scorecard', title: 'Fleet error rate', layout: at(4, 0, 4, 4), config: cfg([
        quick('error_percentage', { thresholds: ERR_STEPS }),
      ]) },
      { id: 2003, type: 'scorecard', title: 'Fleet p90', layout: at(8, 0, 4, 4), config: cfg([
        quick('latency_percentile', { thresholds: P90_STEPS }),
      ]) },
      { id: 2004, type: 'linechart', title: 'Throughput by service', layout: at(0, 4, 6, 8), config: cfg([
        quick('rpm', { groupBy: ['service'] }),
      ], { stack: true }) },
      { id: 2005, type: 'linechart', title: 'p90 latency by service', layout: at(6, 4, 6, 8), config: cfg([
        quick('latency_percentile', { groupBy: ['service'] }),
      ]) },
      { id: 2006, type: 'table', title: 'Every service', layout: at(0, 12, 12, 9), config: cfg([
        quick('rpm', { title: 'RPM', groupBy: ['service'] }),
        quick('error_percentage', { title: 'Error %', groupBy: ['service'], thresholds: ERR_STEPS }),
        quick('latency_percentile', { title: 'p90', groupBy: ['service'], thresholds: P90_STEPS }),
        quick('latency_average', { title: 'Avg', groupBy: ['service'] }),
      ], { showSearch: true, defaultSortCol: 2 }) },
    ],
  }
}

function checkoutDashboard() {
  return {
    id: 103,
    title: 'Checkout flow',
    config: {},
    permissions: [],
    variables: [],
    panels: [
      { id: 3001, type: 'linechart', title: 'Error rate along checkout', layout: at(0, 0, 8, 8), config: cfg([
        quick('error_percentage', { title: 'order', labelPairs: [pair('service', 'order-service')] }),
        quick('error_percentage', { title: 'payment', labelPairs: [pair('service', 'payment-service')] }),
        quick('error_percentage', { title: 'shipment', labelPairs: [pair('service', 'shipment-service')] }),
      ]) },
      { id: 3002, type: 'markdown', title: 'About this dashboard', layout: at(8, 0, 4, 8), config: { ...BASE, queries: [], markdown: {
        fontSize: 13,
        text: 'Checkout is **order → payment → shipment**.\n\nA spike in payment errors shows up in order a minute later, because order waits on payment.',
      } } },
      { id: 3003, type: 'bar_horizontal', title: 'Endpoints by throughput', layout: at(0, 8, 6, 8), config: cfg([
        quick('rpm', { groupBy: ['root_name'], labelPairs: [pair('service', 'order-service')] }),
      ]) },
      { id: 3004, type: 'logs', title: 'Order warnings and errors', layout: at(6, 8, 6, 8), config: {
        ...BASE,
        queries: [logs([pair('service', 'order')], [{ label: 'log.level', operator: '=~', values: ['warn', 'error'] }])],
        logs: { showFieldsSelector: false, showAllFields: false, fields: ['log.level'], showMenu: true, showText: true, showStream: false, loadOnScroll: true },
      } },
    ],
  }
}

/** The seed, rebuilt on every load (the store keeps only the viewer's edits). */
export const dashboardsSeed = () => [paymentsDashboard(), overviewDashboard(), checkoutDashboard()]
