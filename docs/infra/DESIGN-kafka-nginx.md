# Infrastructure: Kafka and Nginx

Design for the two Infra sources that hold live data in production and are greyed out here. They follow the existing Infra pattern (`docs/decisions/infra-charts.md`), so this document records only what is new. Production was read on the playground on 2026-12-28. Labels such as F1, R12 and I1 are the critiques' and rulings' own; they say where a decision came from.

## 1. The section in one paragraph

A reader comes to **Kafka** to ask, in this order: is any consumer group falling behind; if so, on which topic; and is the cause more messages arriving or fewer being read. A reader comes to **Nginx** to ask: is traffic reaching the front door as usual; is any host taking a different share from the others; and is Nginx turning connections away. In this demo the answer to all of them is "no, it is steady". Neither source is on the path of the payment-service incident (Redis pool exhaustion), so, like MySQL, they are the two places a reader checks and rules out.

## 2. Decisions

**D1. The names and the shape of the data are production's.**
Production: one cluster `my-kafka-cluster` with 1 broker, topics `test-topic` and `test-topic-2` (1 partition each), and one group reading each. Nginx runs on `ip-10-0-130-150`, `ip-10-0-142-133` and `ip-10-0-143-40`.
We do: the same, so a pasted production link opens the same thing. The three Nginx hosts are already hosts in this demo.
Why the dull names stay: this page is the only place in the demo that shows Kafka. Traces, the service pages, the Home graph and Profiles show no producer and no consumer; Profiles draws no Kafka frame at all, and a test there holds it to that (R4). A name such as `payments.authorized` would promise a link that does not exist (question 1).

**D2. Both sources stay level through the incident.**
Production: they are not related to it. We do: Kafka's lag is as low during the incident as before it (3.59 then 3.33 for one group, 4.87 then 4.76 for the other), and Nginx's profiles have `peak: 1`. Nginx `stub_status` reports no response codes and no latency, so the page never says which service it fronts: `services.js` already gives those services their own request rates, and a claim here would contradict them.
Cost: no drama on these pages. That is the honest reading.

**D3. Lag comes first on the cluster page.**
Production: Brokers and Topics (two flat lines) open the page, and Consumer Group Lag is the fourth row down. We do: Consumer Group Lag, Messages In, Messages Consumed, then the inventory (Brokers, Topics, Partitions, Members). The three charts that answer the question sit together.
Cost: the order differs from production's. Every chart production has is still there, under its own title.

**D4. The breakdowns use the Latency Drilldown frame, and lag is stacked.**
Production: lag and members are lines; the rest are stacks with a searchable legend, whose legend rows carry an icon-only link titled "topic". Lag's legend prints `group=…, topic=…`, wrapped, under an empty "Common:" line.
We do: all five breakdowns in `DrilldownPlot`, stacked, with a dashed Total. For lag the Total is the fleet table's own figure, so the two pages can be checked against each other. Labels read `kafka-producer-consumer-group · test-topic`. In each legend row the name is a button that isolates its layer, by pointer or keyboard (R12), and the button beside it says "Open test-topic".
Why: one legend works the same way five times, and it is the one the service page and the Host page use.
Cost: with two groups stacked, the upper one does not start from zero. Pressing its name, or typing it in the legend search, draws it alone.

**D5. A sawtooth is explained.**
Production: lag swings 0, 10, 20, 0 and averages 8.26 with nothing to say whether that is bad. We do: an ⓘ on lag and one on members (copy in 3.2). No threshold and no status colour, because production has neither for lag and a made-up one would be an invented capability.

**D6. Dropped connections are per minute.**
Production: "Connections Dropped per Minute" plots `rate(accepted - handled)` without `* 60`, so it shows drops per second. It goes unnoticed because the value is 0. We do: per minute, as titled. It is 0 here too.

**D7. An unknown name gets a sentence.**
Production: `section=nope` draws empty axes and says nothing. We do: an `EmptyState` naming what was asked for, with a way back. The name stays in the address as pasted.

**D8. The address is production's query, on this app's path.**
Production: `/infra?tab=kafka&section=…&section2=…&time=24h`. We do: `/infrastructure?tab=…` with the same section keys, and `/infra` is corrected in place. A `time`, a preset or an `<iso>~<iso>` pair, sets the app's range once, on arrival, and is then dropped from the address, as on Browser, Alerts and Errors (R15), so the reader sees the period the sender saw. Section 4. Only Kafka and Nginx read `tab`; the older sources keep their place in `App` as they do today.

**D9. The largest figure is on top.**
Production: tables sort by name. We do: Kafka by Total Lag, Nginx by Requests / min, both descending.

**D10. An Nginx host links to the same machine's Host page.**
Production: no link. We do: a labelled "Open host metrics" button in the strip. It joins two pages that already exist here.

**D11. The two views are lazy** (changed 28 December 2026; they were first built into the main bundle).
Brief G8 asks for lazy pages, and PostgreSQL's view beside them on this page is one. `InfraView` keeps its bar and its scroller and waits for the body alone, in PostgreSQL's empty busy state. It takes 13 KB (minified) off the main bundle. `InfraView.test.js` renders each once before its other tests, since a lazy child draws only its fallback until its code has come.

**D12. A figure says what it was before.**
Production: "Total Lag 8.33" with nothing to compare it to. We do: every figure in a fleet table and beside a card's title has a hover text with the same figure one window earlier, "8.67 in the previous hour" (CLAUDE.md rule 6). No extra column and no arrow: both sources are level, and a column of small changes would read as news. The five breakdowns have no such text; their ⋮ Compare draws the earlier window whole.
Cost: hover reaches a pointer only. At Last 1 hour, Compare's "1 hour ago" shows the same earlier figure from the keyboard.

Chart and column titles keep Title Case ("Messages In per Minute"): they are production's strings and match MySQL and Redis beside them. All other copy is sentence case, and a button that goes somewhere starts with "Open" or "Back to". These pages write no date or duration themselves; the axes and tooltips are the shared charts', which put the month first.

## 3. Screens

Every screen has the Infra source list on the left, `PageBar` on top, and the range picker in it. The bar's order is `PageBar`'s; the sketch does not change it. There is no loading state: the data is computed on render. A figure with no reading prints nothing.

### 3.1 Kafka, all clusters: `/infrastructure?tab=kafka`

```
CubeAPM / Infrastructure / Kafka                                    [refresh] [Last 1 hour v] [gear]
+--------------------------+ +--------------------------+ +--------------------------+
| Topics  2          [⤢][⋮]| | Messages In per          | | Total Lag  8.33    [⤢][⋮]|
|                          | | Minute  15.00      [⤢][⋮]| |                          |
|  ----------------------  | |  ‾‾\/‾‾‾\/‾‾‾\/‾‾        | |  _/\_/|_/\__/\_/|_/\     |
+--------------------------+ +--------------------------+ +--------------------------+
+------------------------------------------------------------------------------------+
| Summary                                                                        [⋮] |
| [ Search cluster ( eg. cluster:abc )                                             ] |
| Cluster              Brokers   Topics   Consumer Groups   Messages In / min   Total Lag v |
| my-kafka-cluster           1        2                 2               15.00        8.33   |
+------------------------------------------------------------------------------------+
   hover on 8.33: "8.67 in the previous hour"
```

- Cards: `span="third"`, one line per cluster, no legend; the tooltip names the cluster. The figure beside the title is the window's mean and is shown while there is one cluster.
- Hover text on a card's figure and on every number in the table (D12): the figure in the same format, then `in ` and `previousPeriodText(timeRange)`: "2 in the previous hour", "15.01 in the previous 24 hours", "7.53 in the same stretch of yesterday". Left out when the earlier window has no figure.
- Search: a bare word or `cluster:abc`. While searching: "1 of 1 clusters" under the field, matches highlighted. No match: `No data matches “q”.`
- Click the row or the cluster's name: opens 3.2 (push). The name is a real link.
- ⋮ on a chart: Compare works, and the other items say why they cannot (section 11). ⤢ expands. Dragging a chart sets the range.

### 3.2 Kafka, one cluster: `?tab=kafka&section=my-kafka-cluster`

```
CubeAPM / Infrastructure / Kafka / my-kafka-cluster                 [refresh] [Last 1 hour v] [gear]
[ Cluster: my-kafka-cluster      v ] [ Topic: ALL                 v ]            <- sticky strip
+------------------------------------------------------------------------------------+
| Consumer Group Lag (i)                                                      [⤢][⋮] |
|  30 |    ,-,                            | [ Search groups…                        ] |
|  20 | - - - - -/\- - -                  | # kafka-producer-consumer-group ·         |
|  10 | /\_/\__/  \_/\_                   |   test-topic                   3.50  [↗]  |
|   0 +-------------------                | # kafka-producer-consumer-group-2 ·       |
|      13:00   13:10   13:20              |   test-topic-2                 4.83  [↗]  |
|                                         | - - Total                      8.33       |
+------------------------------------------------------------------------------------+
| Messages In per Minute      legend: test-topic 7.50, test-topic-2 7.50, Total 15.00 |
| Messages Consumed per Minute  legend: the two groups 7.50 and 7.50, Total 15.00     |
+-----------------------------------------+ +----------------------------------------+
| Brokers  1                       [⤢][⋮] | | Topics  2                       [⤢][⋮] |
+-----------------------------------------+ +----------------------------------------+
| Partitions                  legend: test-topic 1, test-topic-2 1, Total 2           |
| Consumer Group Members (i)  legend: the two groups 0.10 and 0.02, Total 0.12        |
```

| Panel | Layers | Legend search | Open button |
|---|---|---|---|
| Consumer Group Lag | `group · topic` | groups | the topic |
| Messages In per Minute | topic | topics | the topic |
| Messages Consumed per Minute | group | groups | the group's topic |
| Partitions | topic | topics | the topic |
| Consumer Group Members | group | groups | the group's topic |

- ⓘ Lag: "Messages written to the topic that the group has not read yet. A line that comes back down, or stays level, belongs to a group that is keeping up. A line that only climbs belongs to one that is falling behind." (It does not say "returns to 0": from Last 6 hours up a bucket averages several minutes, and a healthy line sits near 3 or 5 instead.)
- ⓘ Members: "Consumers connected to the group, sampled once a minute. A consumer that connects, reads and leaves between two samples is not counted, so a group can read messages while this shows 0."
- Legend row: the name is a button (`aria-pressed`) that isolates the layer and, pressed again, restores the rest. `[↗]` is a second button beside it that opens the topic (push), `title` "Open test-topic".
- Cluster select: another cluster, dropping the topic (push). Topic select: `ALL` first; choosing one opens 3.3 (push). The strip is drawn above both pages, so the select a reader has just used keeps the focus.

### 3.3 Kafka, one topic: `&section2=test-topic`

```
CubeAPM / Infrastructure / Kafka / my-kafka-cluster / test-topic    [refresh] [Last 1 hour v] [gear]
[ Cluster: my-kafka-cluster      v ] [ Topic: test-topic          v ]
| Consumer Group Lag (i)          legend: kafka-producer-consumer-group 3.50          |
| Messages Consumed per Minute    legend: kafka-producer-consumer-group 7.50          |
+-----------------------------------------+ +----------------------------------------+
| Messages In per Minute  7.50     [⤢][⋮] | | Partitions  1                   [⤢][⋮] |
+-----------------------------------------+ +----------------------------------------+
```

Lag's label is the group alone: the topic is the page. There is no open button, and no Total while there is one group. `ALL`, or the cluster's crumb, returns to 3.2 (push).

### 3.4 Nginx, all hosts: `/infrastructure?tab=nginx`

```
CubeAPM / Infrastructure / Nginx                                    [refresh] [Last 1 hour v] [gear]
| Requests per Minute [⤢][⋮] | | Connections per Minute [⤢][⋮] | | Connections Dropped per Minute [⤢][⋮] |
| Summary                                                                        [⋮] |
| [ Search host ( eg. host:abc )                                                   ] |
| Host              Requests / min v   Connections   Connections / min   Connections Dropped / min |
| ip-10-0-130-150             208.70         62.80              181.90                        0.00 |
| ip-10-0-143-40              207.50         66.30              184.20                        0.00 |
| ip-10-0-142-133             206.20         64.10              182.30                        0.00 |
```

- Cards: a line per host, no legend, busiest first; a host keeps its colour on all three. No figure beside the title, since three hosts have three.
- Every number in the table has the hover text of 3.1.
- Search count noun "hosts". No match: `No data matches “q”.` Row or name opens 3.5 (push).

### 3.5 Nginx, one host: `?tab=nginx&section=ip-10-0-142-133`

```
CubeAPM / Infrastructure / Nginx / ip-10-0-142-133                  [refresh] [Last 1 hour v] [gear]
[ Host: ip-10-0-142-133          v ]                                 [ Open host metrics ]
+-----------------------------------------+ +----------------------------------------+
| Requests per Minute  206.20      [⤢][⋮] | | Connections  64.10              [⤢][⋮] |
|                                         | |  stacked: waiting, writing, reading    |
+-----------------------------------------+ +----------------------------------------+
| Connections per Minute  182.30                                              [⤢][⋮] |
|  lines: accepted, dropped                                                          |
```

- "Open host metrics": opens Infrastructure › Host on the same machine (`onOpenLink({ view: 'infra', source: 'host', resource: host })`). `title` "CPU, memory and disk of ip-10-0-142-133".
- Host select: another host (push).

### 3.6 Unknown names

An `EmptyState` in a `.panel`, with an `hbtn` link, as the Alerts pages do it. The last crumb is the name as pasted. No strip for an unknown cluster or host; for an unknown topic the strip stays, with the Topic select on `ALL`.

| Asked for | Title | Description | Link |
|---|---|---|---|
| cluster | Cluster not found | No Kafka cluster called “nope” reported in this time range. | Back to Kafka |
| topic | Topic not found | my-kafka-cluster has no topic called “nope” in this time range. | Back to my-kafka-cluster |
| Nginx host | Host not found | No Nginx host called “nope” reported in this time range. | Back to Nginx |

## 4. URL

| Address | Shows |
|---|---|
| `/infrastructure?tab=kafka` | 3.1 |
| `/infrastructure?tab=kafka&section=<cluster>` | 3.2 |
| `/infrastructure?tab=kafka&section=<cluster>&section2=<topic>` | 3.3 |
| `/infrastructure?tab=nginx` | 3.4 |
| `/infrastructure?tab=nginx&section=<host>` | 3.5 |

- `/infra` is read as `/infrastructure`. For these two tabs the app owns the whole query: it is rewritten (replace) in the order above, dropping `time`, `account`, `env`, `refresh`, empty sections and `section3` to `section5`. `section2` without `section`, or on Nginx, is dropped.
- `time` is read before it is dropped. When it is one of the app's presets (`TIME_PRESETS`: `5m` to `7d`, `today`, `todayf`) or two instants, `<iso>~<iso>`, it becomes the app's range; any other value is ignored and the range stays as it was. It is never written, so a link copied from here opens on the reader's own range, as Browser's and Alerts' do.
- `/infra` with any other `tab` becomes plain `/infrastructure` and opens the source last chosen, instead of falling to Home as today.
- Every drill-in, select, crumb and link is a push. Search, sort and legend state are not in the URL, as on every Infra table.
- Infrastructure in the sidebar, pressed while Kafka or Nginx is open, goes to `/infrastructure` and the source last chosen, as it does from PostgreSQL (I1).
- Route shape: `{ view: 'infra', infra: { source: 'kafka' | 'nginx', section: string | null, section2: string | null } }`. A fourth key, `time`, is there only when the address names a range the app can take, as a trace's `datasource` is there only on a mobile trace. `parseRoute('/infrastructure')` stays exactly `{ view: 'infra' }`.

## 5. Data: `src/data/kafkaNginx.js`

```
kafkaForWindow(win) -> [{ cluster, brokers, topicCount, groupCount, msgsIn, lag,
    series: { brokers, topics, msgsIn, lag },
    topics: [{ topic, partitions, msgsIn, series: { partitions, msgsIn } }],
    groups: [{ group, topic, lag, consumed, members, series: { lag, consumed, members } }] }]
nginxForWindow(win) -> [{ host, requests, connections, accepted, dropped,
    series: { requests, waiting, writing, reading, accepted, dropped } }]
```

A series is `windowSeries`' row shape, `{ m, t, label, exactTime, value }`, rounded to 2 decimals, `null` in a future bucket. A figure is the mean over `win.pastBuckets` weighted by `durMin`, or `null` when there are none. Both are exact functions of the window, so a card's `forWindow` works, and so does the earlier figure of D12: `kafkaForWindow(previousWindow(win))`, with `previousWindow` from `data/errors.js`, the window every other page's comparison uses.

**Kafka is modelled minute by minute**, with `k` = minutes before now (0, -1, -2 …), so Last 1 hour reads the same at every load. Lag has to follow from what was written and read; three independent noisy lines would not add up.

```
skips({every, seed}, k) = floor(noiseAt(seed, floor(k / every)) * every) === mod(k, every)
                          one seeded minute in each block of `every`
in(k)       = skips(PRODUCER, k) ? 0 : 10            the same for both topics, as in production
lag(g, k)   = sum of in(j) for j = k, k-1, … while skips(g, j)
out(g, k)   = skips(g, k) ? 0 : in(k) + lag(g, k-1)
members(g,k)= !skips(g, k) && noiseAt(g.seed + 1000, k) < 0.08 ? 1 : 0
```

| | every | seed |
|---|---|---|
| PRODUCER | 4 | 4101 |
| `kafka-producer-consumer-group` (test-topic) | 3 | 4120 |
| `kafka-producer-consumer-group-2` (test-topic-2) | 2 | 4124 |

`mod` is the positive remainder. A bucket averages the minutes it covers, each weighted by the part inside the bucket: with `now = floor(win.nowSec / 60)`, it spans `k` from `t/60 - now` to that plus `durMin`. Brokers 1, topics 2 and partitions 1 are flat. Two identities always hold: `lag(k) = lag(k-1) + in(k) - out(k)`, and the cluster's lag is the sum of its groups'.

**Nginx** uses the profiles MySQL and Host use: `pinToReference({ baseline: v, peak: 1, noise: 0.35, seed, diurnal: true }, windowMean, v)`.

| Host | requests | connections | accepted | seed |
|---|---|---|---|---|
| ip-10-0-130-150 | 208.7 | 62.8 | 181.9 | 4210 |
| ip-10-0-142-133 | 206.2 | 64.1 | 182.3 | 4220 |
| ip-10-0-143-40 | 207.5 | 66.3 | 184.2 | 4230 |

Seeds are `seed`, `+1`, `+2` in column order. `writing` is `{ baseline: 1.3, peak: 1, noise: 0.4, seed: seed + 3 }` pinned to 1.3, with `Math.max(1, …)` on each row (the status request itself is always one; not a profile `floor`, which `pinToReference` would refuse to pin); `reading` is 0; `waiting` is connections minus writing, bucket by bucket; `dropped` is 0.

### Expected figures

Computed by running this model against the real `timeWindow.js` and `previousWindow`, on 2026-12-28 at 15:10 local time (09:40 UTC), the clock the regression harness freezes.

| Kafka | in, per topic | In | lag, group / group-2 | Total Lag | consumed, each | Consumed | members |
|---|---|---|---|---|---|---|---|
| **Last 1 hour** | **7.50** | **15.00** | **3.50 / 4.83** | **8.33** | **7.50 / 7.50** | **15.00** | **0.10 / 0.02** |
| **the previous hour** | **7.50** | **15.00** | **3.17 / 5.50** | **8.67** | **7.50 / 7.67** | **15.17** | **0.05 / 0.02** |
| **1 hour, a day ago** | **7.50** | **15.00** | **2.67 / 5.33** | **8.00** | **7.67 / 7.33** | **15.00** | **0.03 / 0.02** |
| 6 hours | 7.50 | 15.00 | 3.08 / 4.78 | 7.86 | 7.50 / 7.53 | 15.03 | 0.04 / 0.04 |
| 24 hours | 7.50 | 14.99 | 2.84 / 4.80 | 7.64 | 7.50 / 7.50 | 14.99 | 0.05 / 0.04 |
| 7 days | 7.50 | 15.00 | 2.79 / 4.75 | 7.54 | 7.50 / 7.50 | 15.00 | 0.05 / 0.04 |

The rows in bold hold at every load time (each was the same at 87 across a day) and may be asserted. The others move by a few hundredths with the time of the load, because their buckets sit on the clock. Below 1 hour the window holds so few messages that a figure can move by whole ones: do not assert those. At Last 1 hour each group's lag peaks at 20. Production reads 14.43 in and 8.26 lag.

| Nginx: requests / connections / per min | 130-150 | 142-133 | 143-40 |
|---|---|---|---|
| **Last 1 hour** | **208.70 / 62.80 / 181.90** | **206.20 / 64.10 / 182.30** | **207.50 / 66.30 / 184.20** |
| requests, lowest to highest minute | 173 to 248 | 170 to 247 | 176 to 245 |
| the previous hour | 203.06 / 59.59 / 173.89 | 202.06 / 63.26 / 173.84 | 202.28 / 65.04 / 185.76 |
| 24 hours | 156.50 / 46.43 / 137.36 | 159.45 / 46.98 / 134.74 | 151.70 / 49.93 / 140.35 |

Last 1 hour is exact at every load. Every other Nginx row depends on the time of day the app is opened, because the profile is pinned to the current hour and then follows the day's curve, as every diurnal series in this app does. Opened in the afternoon, 24 hours reads about a quarter lower, as in production (208 to 156); opened at 03:40 it reads about 326, because the pinned hour is the quietest of the day. Tests must not assert Nginx figures beyond Last 1 hour.

## 6. Component ledger

| On screen | Piece | Props that matter |
|---|---|---|
| Fleet cards, half cards | `InfraCard` over `CardChart` | `span`, `value`, `valueTitle` (new, below), `area`, `legend={false}` on fleets, `forWindow` |
| Fleet lines, order | `fleetLines`, `busiestFirst` | from `components/infra/infraTime.js` |
| Breakdown plots | `DrilldownPlot` | `layers`, `layerSeries`, `total`, `searchNoun`, `onOpenLayer`, `openLayerTitle` |
| ⤢ and ⋮ on a breakdown | `ChartActions` | `view={{ win, comparable: true, render }}`, as in `PgLoadPanel.jsx` |
| Table, its ⋮, search, count | `SortableTable`, `CardMenu kind="table"`, `TableQuerySearch`, `SearchCount` | as `HostTable` in `InfraView.jsx`; `defaultSort` `lag` and `requests` |
| Strip and selects | `.endpoint-strip.is-sticky` + `FilterSelect className="is-endpoint"` | Topic: `placeholder="ALL"`, `clearLabel="ALL"` |
| ⓘ | `InfoTip` | `label="About consumer group lag"` |
| Unknown name | `EmptyState` | `title`, `description`, `action` |
| Earlier figure's words | `previousPeriodText` (`utils/errorsPage.js`) | the app's `timeRange` |
| **NEW** `KafkaPanel`, local to `KafkaView.jsx` | about 50 lines: `.panel` + `.panel-head is-divided` + title, ⓘ, `ChartActions`, `DrilldownPlot` | New because `DrilldownPlot` is a bare plot whose frame each page supplies; the two existing frames are tied to host processes and PostgreSQL slices |

One shared component gains a prop. `CardChart` takes `valueTitle`, the hover text of the figure beside the title: `<span className="cval" title={valueTitle}>`. Left out, the attribute is not drawn and every current card is the same markup. It is the card's own prop and not part of what `forWindow` returns, so a Compare's earlier chart does not claim a "previous" of its own.

Notes for the builder:

- **Colour**: `infraColor(i)`, `i` being the topic's or host's place in the data. A group takes its topic's colour, so test-topic is one colour on all five panels. A single line uses `one()` and its brand blue. Connections: waiting, writing, reading = `infraColor(0, 1, 2)`; accepted, dropped = `infraColor(0, 1)`.
- **Future buckets**: `DrilldownPlot` draws a missing value as 0. Pass it only the rows whose value is not null, or on Today the stack falls to the axis at now.
- **Formats** (`chartDefaults.js`): rates, lag, connections and members `fmtRpm2`; brokers, topics, partitions and groups `fmtCount`; axes `fmtPlainTick`, with `allowDecimals={false}` for counts and Nginx.
- **`render(w)` returns the `DrilldownPlot` element itself**, not a wrapper, so a test can read its `layers` and `layerSeries`.
- **One panel, one place**: key each `KafkaPanel` on its cluster and topic, so a legend search or an isolated layer does not follow the reader to another topic.
- **Earlier figures**: `useMemo(() => kafkaAt(previousWindow(win)), [win])`, and Nginx's twin; `previousWindow` returns a new object each time, so it must not be called in a render. Rows are matched by name.
- **No router hooks** in the views: `InfraView.test.js` renders without a Router. Navigation comes in as `onPlace`.
- **Links**: `placeLink(place, onPlace)` gives an `<a>` its `href` (`infraUrl(place)`) and its click: on a plain click `preventDefault` and `onPlace(place)`; always `stopPropagation`, so the row's handler does not run as well; modified clicks are left to the browser. The crumbs use it too, which makes them Tab stops.

## 7. Files

### Foundation, already landed

One integrator lands these before this section starts. They are closed: the builder reads them and asks the integrator for a change. Check each against the tree first; if one is missing or differs, report it rather than edit it.

| File | What to rely on | From |
|---|---|---|
| `src/utils/route.js`, `route.test.js` | Everything in section 4. `parseRoute` reads `/infra` and `/infrastructure` with `tab=kafka` or `tab=nginx` into `route.infra` before the exact-path lookup that already answers `/infrastructure`, with `time` when it is a preset or two instants; bare `/infra` is `{ view: 'infra' }`. `infraUrl({ source, section, section2 })`, which never writes `time`. `routeUrl` and `canonicalUrl` own the query for `route.infra` and for the path `/infra` | F1, R15 |
| `src/App.jsx` | `infraRoute` and `activeInfraSource`, so Kafka or Nginx is lit in the source list. `InfraView` gets `place={infraRoute}` and `onPlace={p => go(infraUrl(p))}`, with a blank resource in its `key` and `resource` and `selectedHost` as `null` (`InfraView` draws a selected host before it looks at the source, so a host left open would cover Kafka on Back). `MainRegion`'s `page` is the whole address on these two sources, so the keyboard is not dropped when a table link goes away. The source list, the last infra branch of `openLink` and the sidebar's Infrastructure all go through `go(routeUrl({ view: 'infra' }))` when leaving. `openLink({ view: 'infra', source: 'kafka' \| 'nginx', resource, topic })` opens a cluster, topic or host; no page sends it yet | F2, I1 |
| `src/data/observability.js` | `INFRA_SOURCES`: kafka `enabled: true, count: 1`; nginx `enabled: true, count: 3` | F7 |
| `src/utils/tableQuery.js` | `KAFKA_FIELDS = [{ name: 'cluster', key: 'cluster' }]`, `NGINX_FIELDS = [{ name: 'host', key: 'host' }]` | F7 |
| `src/components/infra/infraTime.js`, `InfraCard.jsx` | Moved out of `InfraView.jsx` with their comments: `InfraTime`, `perWindow`, `named`, `rowCard`, `windowCard`, `one`, `metricLabels`, `busiestFirst`, `fleetLines`; and `InfraCard`. `InfraView.jsx` imports them and accepts `place` and `onPlace` | F11 |
| `src/components/charts/DrilldownPlot.jsx` | A legend row's name is `<button type="button" aria-pressed>` with today's look, and the open button stays a separate button beside it. The service page, the Host page and Query Insights get the same keyboard | R12 |
| `src/index.css` | After `.infra-back`: `.infra-row-link` (no underline; brand colour and underline on hover) and `.infra-strip-end { margin-left: auto; }` | F11 |

### This section's builder

New:

| File | Holds | Size |
|---|---|---|
| `src/data/kafkaNginx.js` | section 5 | 150 lines |
| `src/data/kafkaNginx.test.js` | section 9 | 120 |
| `src/components/infra/infraPlace.js` | `placeLink(place, onPlace)`; `beforeText(value, fmt, period)`, the hover text of D12 or `undefined` | 30 |
| `src/components/infra/KafkaView.jsx` | 3.1 to 3.3, `KafkaPanel` | 290 |
| `src/components/infra/NginxView.jsx` | 3.4, 3.5 | 150 |

Edited. No other section's design touches these three files, so they are this builder's although two of them are shared:

| File | Edit |
|---|---|
| `src/pages/InfraView.jsx` | Two branches beside `mysql` and `redis`, passing `place`, `onPlace`, `timeRange`, `onOpenLink` and `reveal={stripReveal}` (if the foundation left stubs there, replace them). `syncId` gains `place?.section` and `place?.section2`; `hasStrip` is true when `place?.section`. Crumbs: a branch for `place?.section`, linking the source and, on a topic, the cluster, through `placeLink`. The link's range: a `useLayoutEffect` on `place?.time` that calls `setTimeRange(rangeOfTime(place.time))`. It runs before the first paint and before `App`'s effect corrects the address, which takes `time` out, so it is applied once |
| `src/pages/InfraView.test.js` | section 9 |
| `src/components/charts/CardChart.jsx` | `valueTitle`, section 6 |

### The integrator, at the end

- `docs/decisions/infra-charts.md`, two rows for its table: "Kafka and Nginx lists: one line per cluster or host, three cards in one row with no legends" by `CardChart` (`InfraCard`, `legend={false}`), Runtime tab's chart card; "A Kafka cluster's and topic's breakdowns (lag, messages in and consumed, partitions, members)" by `.panel` + `DrilldownPlot` (`KafkaPanel`), Detail tab's Latency Drilldown. Its optional-props list gains `valueTitle`.
- `CLAUDE.md`, routing: `/infrastructure?tab=kafka` and `?tab=nginx` (with `section`, `section2`) and a pointer to this document.

Not touched by anyone for this section: `Sidebar.jsx`, `status.js`, `alerts/store.js`, `alerts.js`, `alertsEngine.js`, `metricsStore.js`, `ServiceOverview.jsx`, `TraceDetail.jsx`, `TracesView.jsx`, `components/alerts/**`.

## 8. Journeys

| # | Steps | Accept when |
|---|---|---|
| J1 Is a group falling behind? | Infrastructure › Kafka › my-kafka-cluster | Lag is the first panel; its Total reads 8.33, as Total Lag did in the table; the line returns to 0 |
| J2 Is 8.33 normal? | On the Kafka list, hover Total Lag in the card, then in the table | Both say "8.67 in the previous hour"; ⋮ › Compare, 1 hour ago, reads 8.67 as well |
| J3 Which topic? | On the lag panel press [↗] on `… · test-topic-2` | Address gains `section2=test-topic-2`; lag 4.83, in 7.50, consumed 7.50; Back returns to the cluster |
| J4 More arriving, or fewer read? | On the cluster, hover Messages In | The crosshair shows on every chart at that minute; In and Consumed both total 15.00 |
| J5 Is Nginx turning connections away? | Infrastructure › Nginx | Dropped is a flat 0 and the column reads 0.00; hosts are ordered 208.70, 207.50, 206.20 |
| J6 One Nginx host, then its machine | Open ip-10-0-142-133, press Open host metrics | The Host page opens on ip-10-0-142-133, Host is lit in the source list, and the address is `/infrastructure`; Back returns to the Nginx host, not to the Host page |
| J7 A production link | Open `/infra?tab=kafka&section=my-kafka-cluster&section2=test-topic&section3=&account=1&time=24h` | The topic opens at Last 24 hours; the address is corrected to `/infrastructure?tab=kafka&section=my-kafka-cluster&section2=test-topic` with no extra Back step; choosing Last 1 hour afterwards stays chosen |
| J8 A wrong name | `?tab=kafka&section=nope` | "Cluster not found", and Back to Kafka works |
| J9 Compare | ⋮ › Compare on Total Lag, 1 day ago | The earlier chart reads 8.00 beside 8.33 |
| J10 Back to the other sources | With a topic open, press Infrastructure in the sidebar | `/infrastructure` opens on the source last chosen (Host at first) |
| J11 Keyboard | On the Kafka list, Tab to the cluster's name, Enter; Tab to a group's name in the lag legend, Enter, Enter; Tab once more, Enter | The cluster opens and the next Tab is inside the page; the group is drawn alone, then with the others; its topic opens |

## 9. Tests

Foundation's, in `route.test.js`: the five addresses and J7 both ways; `parse(url(x))` is a fixed point; `section2` without `section` and on Nginx; `tab=constructor`; `time` kept on `route.infra` for a preset or two instants, absent for any other value and never written by `infraUrl`; `/infra?tab=mysql` gives `/infrastructure`; the existing `/infrastructure` assertions unchanged.

This section's:

- `kafkaNginx.test.js`: the Last 1 hour figures exactly (Kafka's at several `nowMs`, Nginx's on `REFERENCE_WINDOW`, which is what they are pinned to); Kafka's previous hour 15.00 in and 8.67 lag, equal to `shiftWindow(win, 3600)`'s; the lag identity and `lag <= 20` over 30 days; cluster lag equals its groups' sum in every bucket; waiting + writing + reading equals connections; writing at least 1; 5m, 24h, 7d and today finite with `null` only in future buckets; a window wholly in the future gives `null` figures; the same window gives the same rows; a `shiftWindow` copy is dated by its own buckets.
- `InfraView.test.js`: `page()` passes `place`. Shapes `{ cards, legendCharts, panels }`: kafka 3, 0, 0; cluster 2, 0, 5; topic 2, 0, 2; nginx 3, 0, 0; host 3, 0, 0. The `panel` branches assume a host's CPU: for Kafka, assert that `render(w)` has the page's layer keys and colours in order, dated by `w`'s past buckets. The Kafka list says "8.67 in the previous hour" on the card and in the table, and no card of any other source carries a title on its figure. Legend names are buttons with `aria-pressed`, and an open button is not inside one. The three unknown-name states, each with its link's `href`. No status hue (already covers every source).

No test claims that other pages are unchanged byte for byte: the data is built from the clock at load, so two runs never match (T1). That is proved outside the repo, below.

## 10. Checks before handing over

- **Nothing else moved** (R11). Checked outside the repo, with a script that compares two builds page by page at the same frozen clock: one from before this section and one from after, over the `infra`, `pg` and service pages. Identical is the pass. Against a build older than the foundation, the only differences allowed on `infra` and `pg` are the Kafka and Nginx rows of the source list, no longer greyed and with their counts, and the sidebar items the other sections switch on. MySQL, Redis and Kubernetes have no address, so the harness cannot open them: look at one of each in both builds.
- **In the running app**: J1 to J11, with no error in the console.
- **900px wide, and both themes**: nothing overflows sideways on the cluster page, legend included; the strip slides away and back; the group and host colours are readable in light.
- **Ranges**: 5 minutes, 7 days, Today (the stack stops at now), and a range dragged on a chart.

## 11. Differences from production, and questions

Differences: lag first (D3); lag and members stacked (D4); dropped per minute, not per second (D6); words for an unknown name (D7); a link's `time` is applied and then leaves the address (D8); sorted by size (D9); a link to the Host page (D10); the earlier figure on hover (D12); Create Alert and Explore in ⋮ answer "Kafka metrics are not in Explore yet, so this chart cannot be opened or alerted on.", and the same for Nginx, because none is in this app's metrics store.

Known gap, unchanged by this work: the other Infra sources still have no address of their own.

Questions for the user:

1. **Should Kafka also carry a real topic, such as `payments.authorized`, produced by payment-service?** Recommended and built: no. Production's Home graph has a node of that name, but its Kafka page has no such topic, so there is nothing to copy. To be true everywhere here it would need producer and consumer spans in Traces, a node on the Home graph, rows on two service pages and consumer threads in Profiles. It is a good follow-up if Kafka is part of the demo script.
