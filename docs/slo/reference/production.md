# SLOs: what production does

Production CubeAPM's service level objectives, studied on `playground.cubeapm.com` on 28 December 2026 (account 1, admin role, env `UNSET`) and in its unpacked JavaScript bundle. Nothing was saved: "Done", "Save" and "Test" were never pressed.

There are **two places, and they are two unrelated systems**:

| | The SLO page | The service page's section |
|---|---|---|
| Where | `/slo`, sidebar "SLO" | `/apm?service=…&tab=detail&endpoint=…`, "Service Level Objectives" |
| Answers | "On which days, weeks or months did a service miss its budget?" | "How much of this endpoint's 4-week budget is gone?" |
| Shows | A table: one row per service or endpoint, one column per period | Two line charts, burn % |
| Configured in | The page's own cog, "Settings": defaults by global, env, service, endpoint | The section's cog, "Configure SLOs": one endpoint at a time |
| Stored in | `/api/slo/api/v1/slo-configs` | `/api/alerts/api/v1/slos` |
| Data from | `/api/slo/api/v1/slo_data`, daily counts | `cube_apm_slo_*:increase4w` metrics |
| Objectives | Downtime, Error, Latency | Error, Latency |
| Alerts | None | Fast burn and slow burn |

Neither reads the other's budgets, and neither links to the other (S1).

How to read this file:
- Defects are numbered S1–S33 so the design can cite them.
- *(code)* means read in the bundle and not reached on screen. *(inferred)* means neither seen nor read.
- The table is empty at the default range because the daily data stops at 2026-11-16 (S2). It was observed with real data in two ways: "Last 12 weeks" and "Last 12 months", which reach back far enough; and "Last 7 days" with the browser's own clock set to 17 November.

## 1. Screens

### 1.1 The SLO page (`/slo`)

One header row and one table. No time picker, refresh, auto-refresh, tabs, search or summary.

**Header row, left to right**

| Control | Options | Default | Notes |
|---|---|---|---|
| Title | `SLO` | | |
| `Type` select, 120 px | `Downtime`, `Error`, `Latency` | `Latency` | Placeholder "Select type" |
| `Service` select, 250 px, searchable | `ALL`, then services alphabetically | `ALL` | Placeholder "Select service". Hidden when Type is Downtime |
| `Last` + count select, 64 px | 1 to 40 | 7 | Right-aligned |
| Period select, 128 px | `days`, `weeks`, `months` | `days` | |
| Cloud-download icon button | | | Exports CSV. No label, title or aria-label |
| Cog icon button | | | Opens "Settings". No label, title or aria-label |
| Env select, 160 px | the envs | | Only when there is more than one env, or the URL's env is unknown (then outlined red) |

**The columns (periods).** Newest first, headed `YYYY-MM-DD`:

| Period | First column | Going back |
|---|---|---|
| days | yesterday (today is never shown) | one day at a time |
| weeks | the Sunday of the week containing yesterday | Sundays |
| months | the 1st of the month containing yesterday | 1sts |

A week or month is headed by its first date only (`2026-11-15`, `2026-11-01`), with nothing to say it is a week or a month, or that it is incomplete.

**The table**

| Column | Content |
|---|---|
| `Service`, or `Endpoint` once a service is chosen (Error and Latency) | The name. Sticky left. With `ALL`, a service name is a plain-looking button that selects that service; its text is centred, because table headers centre by default, while the column head and endpoint names are left-aligned |
| `Budget` | On a faint blue ground, sticky with the name. `5%`, the sign tiny (8 px). For Latency a second grey line, `over 300 ms`. `-` when unset or mixed |
| One per period | Up to three right-aligned lines, below |

**A period cell**

| Line | Error | Latency | Downtime |
|---|---|---|---|
| 1 | `0.05%`, share of requests that failed | `4.55%`, share of requests over the threshold | `0.24%`, share of minutes down |
| 2, 10 px grey | | `over 300 ms`, or `-` if the threshold changed inside the period | |
| 3, 10 px grey | `Requests: 1.48M` | `Requests: 1.48M` | `Downtime: 107m` |
| No data | `-` | `-` | `-` |

- **Colour.** Line 1 is red when its value is strictly above the budget; otherwise it is plain text. There is no amber, no green and no background tint.
- **Number format.** At most 2 decimals, trailing zeros dropped (`5%`, `3.8%`, `4.55%`). Below 0.005 it takes 4 decimals (`0.0029%`); below that it reads `<.0001%`. Counts take K, M, G. Latency thresholds take ms or s (`100 ms`, `2 s`).
- **Sort, fixed.** Rows with at least one red cell in view first, then the rest; alphabetical inside each group. Headers do not sort.
- **Row click.** None. Only a service name does anything. Hovering a row tints it. Cells, endpoint names and dates are not links, and nothing has a tooltip.
- **Length.** 10 rows, then a centred red line: `Showing 10 out of 14 results. Show All` *(code; the most seen was 9 rows)*.
- **Width.** Columns are at least 112 px, so 12 periods scroll sideways inside the card; name and Budget stay put. On a 1440 px screen about 10 periods fit.

**As seen, Latency · payment-service · last 7 days** (clock at 17 November)

| Endpoint | Budget | 11-16 | 11-15 | 11-14 | 11-13 | 11-12 | 11-11 | 11-10 |
|---|---|---|---|---|---|---|---|---|
| POST /v1/payments | 5% over 300 ms | 4.55 | 4.64 | 4.62 | **5.09** | 4.37 | **5.02** | 4.54 |
| POST /v1/payments/cod-settle | 5% over 300 ms | **100** | **100** | **100** | **100** | **100** | **100** | **100** |
| GET /v1/payments | 5% over 300 ms | 4.08 | 4.02 | 4.16 | 4.24 | 3.73 | 3.54 | 4.76 |
| GET /v1/payments/&lt;id&gt; | 5% over 300 ms | 1.07 | 0.95 | 0.83 | 1.54 | 0.99 | 0.58 | 1.35 |
| GET /v1/payments/by-order/&lt;id&gt; | 5% over 300 ms | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| PATCH /v1/payments/&lt;id&gt; | 5% over 300 ms | 3.04 | 2.83 | 2.87 | 3.54 | 2.97 | 3.02 | 3.04 |

Bold is red on screen. Requests a day: about 1.48M, 480, 637K, 1.17M, 11.52K and 584K.

**As seen, Downtime · last 12 months.** One row, `cubeapm`, budget 0.1%: November 0% (0m), October **0.24%** (107m), September 0.01% (5m), August 0% (0m), July 0.09% (42m), June 0%, May 0.01% (5m), April 0%, March 0.05% (23m), February 0%, January 0.01% (4m).

### 1.2 The "Settings" drawer (the cog)

A right drawer, 736 px wide, titled `Settings`, with a close cross and no footer. It opens with a spinner while configs load.

Intro, 12 px: `SLO configurations are considered from most specific to least specific (endpoint → service → env → global). Setting a value to 0 effectively unsets it. Setting a value to negative means "remove from SLO calculations".`

Four blocks, each with the same four number fields and its own `Save`:

| Block | Picker | Placeholder |
|---|---|---|
| `Global Default SLO` | none | |
| `Default SLO for Env` | envs; starts on the page's env | `Select env` |
| `Default SLO for Service` | services in the env | `Select service` |
| `SLO for Endpoint` | endpoints of the service chosen in the block above | `Select endpoint` |

| Field (10 px label above) | Step | Suffix |
|---|---|---|
| `Downtime Budget %` | 0.01 | |
| `Error Budget %` | 0.01 | |
| `Slow Threshold` | 1, whole numbers | `ms` |
| `Slow Budget %` | 0.01 | |

- **Picker options** show the name, then the level's own values under it in grey: `Downtime Budget: 0.1%`, `Error Budget: 1%`, `Slow Threshold: 300ms`, `Slow Budget: 5%`. Zero values are left out. A level with no config shows only its name. The pickers search by name.
- **Services and endpoints offered** are those with data in the last hour.
- **Changing env** clears service and endpoint; changing service clears endpoint.
- **Fields are blank** when that level has nothing. The value it inherits is not shown.
- **Save** is disabled until a value differs from the stored one (blank and 0 count as equal), when the block's picker is empty, or for a viewer. There is no validation: no minimum, no maximum, no message.
- **On save** *(code)*: toast `Updated SLO config`, the drawer stays open, and the table behind it does not reload. On failure: `Failed to update SLO config: <error>`.
- **Closing** with unsaved edits asks nothing. The blocks reset from stored values when the drawer opens again.

### 1.3 The CSV

The download button writes the table in the browser; no request is made. With no rows, the button does nothing at all.

- **File name:** `cubeapm_slo_<type>_<oldest>_<newest>_<yyyyMMdd_HHmmss>.csv`, for example `cubeapm_slo_latency_2026-10-11_2026-12-27_20261228_132843.csv`. The env goes after `slo_` unless it is `UNSET`.
- **Columns:** `Service` or `Endpoint`, `Budget`, `Threshold,` (only for Latency, with a service, in days), `Is_SLO_Breach` (`YES` / `NO`), then one per period, newest first.
- **Cells** hold the displayed text (`4.55%`), empty when there is no data. Request counts and downtime minutes are not exported.
- **All rows** are exported, not only the 10 shown.
- **Order:** by the number of breached periods, *fewest* first, so the breaches are at the bottom.

```
"Endpoint","Budget","Threshold,","Is_SLO_Breach","2026-11-16","2026-11-15",…
"GET /v1/payments","5%","300 ms,","NO","4.08%","4.02%",…
"POST /v1/payments","5%","300 ms,","YES","4.55%","4.64%",…
"POST /v1/payments/cod-settle","5%","300 ms,","YES","100%","100%",…
```

### 1.4 "Service Level Objectives" on the service page

On `/apm`, tab `Detail`, with an endpoint selected. Without one the tab shows only the "Select Endpoint" radio list. Order down the tab: endpoint picker, Latency Drilldown and Hits per request, RPM / Error % / Apdex, Slow Requests, Requests with Errors, **Service Level Objectives**, Infrastructure Correlation. The section sits below five other blocks and needs scrolling to.

**Heading row:** `Service Level Objectives`, and at the far right a small cog button, tooltip `Configure SLOs` (admins only).

**Body, by state**

| State | Shows |
|---|---|
| Nothing configured, or both objectives off | One 98 px box with a cog button `Configure` (admins), or the text `Not configured` (everyone else) |
| Error objective on | Chart `Error Budget Burn %`; at its right, `Budget 0.05%` |
| Latency objective on | Chart `Latency Budget Burn %`; at its right, `Budget 5% Threshold 0.2s` |
| Only one on | That chart, and the `Configure` box in the other's place |

**The charts.** Half width each, 240 px high.
- One green line named after the endpoint, with a legend beneath, although there is never more than one series.
- A thin red line at 100, unlabelled. The y axis always reaches at least 100 and has no unit.
- They follow the page's time range (step 60 s at one hour, 900 s at 7 days), but each point is always the last 4 weeks' burn at that moment.
- Tooltip: `2026-12-28 13:05:00`, `32 minutes ago`, `GET /v1/orders 98.62`. No `%`. The crosshair is shared with the other charts.
- No title inside the card, so no Expand and no ⋮ menu: no Compare, no Create Alert.
- The Host and Version filters are ignored.

### 1.5 The "Service Level Objectives" drawer

A right drawer, 736 px, titled `Service Level Objectives`, with a primary `Done` top right. The endpoint being configured is not named anywhere in it.

1. Intro: `SLOs enable you to set error rate and latency targets for your APIs and measure performance against those targets. You can also configure alerts to get notified when the targets are at risk.`
2. Info banner, light blue even in dark mode: `It can take upto 5 minutes for results to start appearing after configuring SLOs` (sic).
3. **`Error Rate Objective`** + switch. Help: `Specify how much error rate is acceptable. For example, if your API should respond successfully more than 99.5% times, then your error budget is 0.5%.` Field `Budget`, suffix `%`.
4. **`Latency Objective`** + switch. Help: `Specify how much slow response rate is acceptable. For example, if your API should respond within 0.2s more than 99.5% times, then your slow response budget is 0.5% at the threshold of 0.2s.` Fields `Budget`, suffix `%`, and `Threshold`, suffix `s`.
5. **`Alerts`** + switch. Help: `A set of multi window multi burn rate alerts will be configured to notify you when the objectives are at risk. (learn more about multi window multi burn rate alerts ↗)`, linking to `https://sre.google/workbook/alerting-on-slos/` in a new tab. When on:
   - `Receivers for Fast Burn alerts`: `Specify where to deliver critical alerts (when budget is being consumed fast).`
   - `Receivers for Slow Burn alerts`: `Specify where to deliver non-critical alerts (when budget is being consumed slowly, but will still lead to a breach of the objective).`
   - Each has a `Receivers` label, a list of receiver cards that starts with one blank Webhook card, and `Add Receiver`. The cards are the Alerts module's ([alerts reference](../../alerts/reference/production.md), section 7): `Receiver Type`, that type's fields, `Send notifications for resolved alerts` (on), `Test`, `Delete`. A receiver group cannot be chosen.

Fields start empty and are disabled until their switch is on. Their values survive switching off.

**When `Done` is enabled**

| Field | Accepted | Refused |
|---|---|---|
| Budgets | 0 to 100: `0`, `0.5`, `.5`, `100` | blank, `100.1`, `-1`, `1e1`, more than 6 decimals |
| Threshold | 0 or more: `0`, `0.25`, `0.12345`, `250` | blank, `-0.1` |
| Alerts on | at least one objective on, and every receiver card in both lists complete, with at least one card in each | a blank webhook; an empty list |

The only sign of a problem is that `Done` is greyed: no red field, no message. With all three switches off, `Done` is **enabled**.

**On Done** *(code)*: the SLO is created or updated, the drawer closes and the charts appear. No toast. On failure the drawer stays open with `Failed to save slo: <error>`.

**Closing** asks nothing. The edits stay in the drawer until another endpoint is chosen, so reopening shows unsaved values as if they were the configuration.

**PagerDuty** *(code)*: connecting opens a new tab. The form is kept in `sessionStorage` under `cube_slo_state` and restored when PagerDuty returns with `?config=`.

There is no way to delete an SLO, and no list of the endpoints that have one.

## 2. URL dialect

**`/slo`**

| Parameter | Values | Default | Notes |
|---|---|---|---|
| `tab` | `latency`, `error`, `downtime` | `latency` | This is Type. An unknown value is sent to the API, which answers 400 |
| `service` | a service name | none (`ALL`) | Choosing `ALL` writes `service=`. Setting it removes `endpoint`, `host`, `sv` and `category` |
| `env` | an env | `UNSET` | Remembered in `localStorage` as `env` |
| `account` | a number | 1 | Remembered in `localStorage` as `account` |
| `time`, `refresh` | | | Ignored |

- **Not in the URL and not remembered:** the count, the period, "Show All" and the drawer. A reload returns to 7 days.
- **Carried in:** the sidebar link keeps the current parameters, so leaving a service page opens `/slo?account=1&service=order-service&time=6h`, already filtered to that service.

**The service page's section:** `/apm?service=<name>&tab=detail&endpoint=<name>` plus `time`, `host`, `sv`, `env`. Nothing addresses the section or its drawer.

## 3. Data

### 3.1 Calls

| Call | Used by | Notes |
|---|---|---|
| `GET /api/slo/api/v1/slo_data?type=&env=&service=&since=YYYY-MM-DD` | The table | Everything from `since` on, by endpoint and day. No upper bound. About 550 KB for 12 months |
| `GET /api/slo/api/v1/slo-configs` | Settings | On each opening |
| `POST` / `PATCH /api/slo/api/v1/slo-configs` | Settings, Save *(code)* | All four values; unset ones as 0. No delete |
| `GET /api/alerts/api/v1/slos` | The service page | Once, at app start |
| `POST` / `PUT /api/alerts/api/v1/slos` | The drawer, Done *(code)* | No delete |
| `POST /api/metrics/api/v1/query_range` | The burn charts | Section 3.4 |
| `POST /api/metrics/api/v1/label/{env,service,root_name}/values` | The pickers | Last hour; from `cube_apm_ingested_bytes_total` and `cube_apm_calls_total` |

### 3.2 The daily record (`slo_data`)

```json
{ "service": "payment-service",
  "endpoint": "POST /v1/payments",
  "budgetPercent": 5,
  "data": {
    "2026-11-12": { "total": 1483209, "count": 64801, "threshold": 0.3 },
    "2026-11-13": { "total": 1482748, "count": 75518, "threshold": 0.3 } } }
```

| Field | Error | Latency | Downtime |
|---|---|---|---|
| `total` | all requests that day | requests that did **not** fail | 1440, the minutes in a day |
| `count` | failed requests | those slower than the threshold | minutes down |
| `threshold` | 0 | seconds, **as it was that day** | 0 |
| `budgetPercent` | today's budget | today's budget | 0.1 |
| `endpoint` | root name | root name | empty |

Latency's `total` was checked against Error's `total - count` for all 320 days of notify-service `POST /v1/order`: equal every day.

The data covers 1 January to 16 November 2026 (320 days): 47 endpoints in 9 services, and one downtime row.

**Magnitudes to model on** (15 September to 16 November). Requests are per endpoint per day, leaving out one-off test calls; the percentages are the range of the whole service's daily figure.

| Service | Requests a day | Error % (budget) | Latency % (budget, threshold) |
|---|---|---|---|
| analytics-service | 4.8K to 4.6M | 0 (0.2) | 0.03 to 0.04 (1, 100 ms) |
| ledger-service | 1.48M | 0 (0.05) | 0 (1, 100 ms) |
| notify-service | 480 to 4.6M | 0.04 to 0.05 (0.5) | 0.0029 to 0.0078 (5, 250 ms) |
| order-service | 480 to 1.8M | 0.05 (0.5) | 3.0 to 4.7, middle 3.7 (5, 250 ms) |
| payment-service | 480 to 1.5M | 0.14 to 0.15 (1) | 2.8 to 4.1, middle 3.5 (5, 300 ms) |
| search-service | 480 to 2.0M | 0.05 (0.1) | 3.1 to 5.1, middle 3.7 (5, 250 ms) |
| shipment-service | 480 to 1.6M | 0.05 (2) | 0.01 (10, 500 ms) |
| demo-nodejs-service | 2 to 58K | 0 to 0.2 (0.5) | 0 to 0.14 (5, 100 ms) |

- **Shapes worth copying.** An endpoint near its budget crosses it on some days (POST /v1/payments: 4.4 to 5.1 against 5). Batch endpoints with 480 requests a day are always 100% slow. One-day error spikes: demo-nodejs-service `GET /v1` on 6 January, 797 of 16,825 (4.74%); notify-service `POST /v1/payment` on 14 September, 20,665 of 3.87M (0.53% against 0.5).
- **Downtime** is 0 on 311 of 320 days. The nine others: 3, 4, 5, 5, 7, 11, 16, 31 and 104 minutes; 104 on 9 October, or 7.2% of that day.

### 3.3 The page's sums

For each row and period, over the endpoints and days inside it:

```
percent = 100 × Σ count / Σ total          pooled, so a busy day weighs more
breach  = budget > 0 and percent > budget
```

- A service's row pools its endpoints. If their budgets differ, the service's budget becomes 0: it shows `-` and can never be red *(code)*.
- A period's threshold shows only if it is the same throughout; otherwise `-`.
- A row's Budget shows `over …` only if the threshold is the same in every period in view.
- There is no error budget *remaining*, no burn and no window: each column is judged alone.

**Configs behind it** (percent; threshold in ms; env `UNSET`)

| id | Level | Downtime | Error | Threshold | Slow |
|---|---|---|---|---|---|
| 8 | global | 0 | 0.5 | 250 | 5 |
| 1 | payment-service | 0.1 | 1 | 300 | 5 |
| 2 | order-service | 0.1 | 0.5 | 250 | 5 |
| 3 | search-service | 0.05 | 0.1 | 250 | 5 |
| 4 | shipment-service | 0.5 | 2 | 500 | 10 |
| 5 | notify-service | 0.1 | 0.5 | 250 | 5 |
| 6 | analytics-service | 0.05 | 0.2 | 100 | 1 |
| 7 | ledger-service | 0.01 | 0.05 | 100 | 1 |

Record: `{id, env, service, endpoint, downtimeBudgetPercent, errorBudgetPercent, slowThresholdMs, slowBudgetPercent}`; empty strings mean "all". No env or endpoint level is set. demo-nodejs-service, which inherits the global level, still shows 100 ms and not 250; the global config is probably newer than the last day of data *(inferred)*.

### 3.4 Burn (the service page)

```
error burn %   = 100 × (errors in 4 weeks / requests in 4 weeks)            / (error budget / 100)
latency burn % = 100 × (slow in 4 weeks / successful requests in 4 weeks)   / (slow budget / 100)
```

As sent:

```
((sum by (env,service,root_name) (cube_apm_slo_calls:increase4w{env=`UNSET`,service=`order-service`,root_name=`GET /v1/orders`,status_code="ERROR"}) default 0)
 / sum by (env,service,root_name) (cube_apm_slo_calls:increase4w{…same, any status})) * 10_000 / 0.05

((sum by (env,service,root_name) (cube_apm_slo_slow:increase4w{threshold="0.2000",…}) default 0)
 / sum by (env,service,root_name) (cube_apm_slo_calls:increase4w{…,status_code!="ERROR"})) * 10_000 / 5
```

- `…:increase4w` are precomputed rolling 28-day counts. They exist only for endpoints with an objective on. Only these two metric names exist under `cube_apm_slo`; no shorter window is recorded. They were available from 28 November, about a month back.
- `threshold` is matched as text with 4 decimals.
- **Worked example, order-service `GET /v1/orders`, budget 0.05%.** 15,415 errors in 31,254,501 requests is 0.0493%, so 98.6% of the budget is burnt. The budget is 15,627 errors; 212 are left. Production shows only the 98.6.

**The ten stored SLOs, and their burn on the day**

| id | Service, endpoint | Error budget | Slow budget, threshold | Error burn | Latency burn shown |
|---|---|---|---|---|---|
| 1 | order-service `GET /v1/orders` | 0.05 | 5, 0.2 s | 98.6 | 0, or about 150 (S3) |
| 2 | payment-service `PATCH /v1/payments/<id>` | 0.1 | 5, 0.2 s | 47.6 | 0 |
| 3 | payment-service `GET /v1/payments` | 0.1 | 1, 0.1 s | 47.8 | 0 |
| 5 | shipment-service `GET /v1/shipments` | 95 | 95, 2 s | 0.05 | 0 |
| 7 | notify-service `POST /v1/order` | 1 | 2, 0.5 s | 5.0 | 0 |
| 8 | demo-nodejs-service `GET /v1` | 10 | off | 0.007 | |
| 9 | shipment-service `POST /v1/shipments/<id>/webhook` | 9 | off | 0.56 | |
| 4, 6, 10 | notify-service `POST /v1/payment`, analytics-service `POST /v1/order`, search-service `GET /v1/search/fame` | off | off | | |

Over 7 days the error burn moves slowly, as a 28-day sum must: order-service went from 97.2 to 98.6.

Record: `{id, env, service, endpoint, errorEnabled, errorBudget, slowEnabled, slowBudget, slowThreshold, alertsEnabled, fastBurnReceiver, slowBurnReceiver}`. Budgets are percent, `slowThreshold` is seconds, and false booleans are omitted. A receiver is `{email_configs:[…], slack_configs:[…], pagerduty_configs:[…], googlechat_configs:[…], webhook_configs:[…]}`, plus the Alerts module's other types when saved.

### 3.5 Burn-rate alerts

The bundle sends only `alertsEnabled` and the two receivers. The windows and factors are chosen on the server and shown nowhere, and none of the ten SLOs has alerts on, so no such alert, its name, labels or message could be observed.

The page linked from the drawer recommends the following for a 30-day window. That CubeAPM uses these exact values is *(inferred)*:

| Alert | Long window | Short window | Burn rate | Budget spent |
|---|---|---|---|---|
| Page (fast) | 1 h | 5 min | 14.4 | 2% |
| Page (fast) | 6 h | 30 min | 6 | 5% |
| Ticket (slow) | 1 day | 2 h | 3 | 10% |
| Ticket (slow) | 3 days | 6 h | 1 | 10% |

An alert fires when **both** windows burn faster than the rate, where burn rate = failure share in the window / budget share. At a steady burn rate of 1 the budget lasts exactly the window.

## 4. Journeys

**J1. "Did we meet our targets last week?"** Service owner or manager, for a review.
1. Sidebar SLO. The page opens on Latency, all services, 7 days. On the day of the study it said "No data".
2. Red cells and the rows on top are the misses. Change Type to Error and read again, then to Downtime. The three are never seen together.

**J2. "Which endpoint broke the budget?"** The service's engineer.
1. J1, then click the service's name. The rows become its endpoints, breached ones first.
2. Read across for the day it started. **The trail ends here:** no link to the service page, Traces, Logs or Errors.
3. By hand: Services › the service › Detail › the endpoint › the time picker, set to that day.

**J3. "Give me the quarter's report."** Manager.
1. Last `3`, `months`. Repeat for each Type.
2. The cloud button. Three files, breaches last, without request counts.

**J4. Set the company's default targets.** Admin or editor.
1. The cog. Type the four values under "Global Default SLO", then Save.
2. For a stricter service: pick it under "Default SLO for Service", type, Save.
3. For one endpoint: pick the service in the block above, then the endpoint, type, Save.
4. Close, and reload to see the table under the new budgets.

**J5. Put an SLO on one endpoint.** Admin.
1. Services › a service › Detail › the endpoint › scroll to "Service Level Objectives" › Configure.
2. Error Rate Objective on, `0.5`. Latency Objective on, `5` and `0.25`. Done.
3. Two charts within 5 minutes. Repeat for every endpoint: there is no bulk or copy.

**J6. Be warned before the budget runs out.** Admin.
1. J5, and Alerts on. Fill in the fast-burn receiver and the slow-burn receiver. `Test` each. Done.
2. Nothing afterwards says which alerts exist, where they are, or whether one is firing. *(inferred: they are not in Alerts, whose list held only the users' own rules)*

**J7. "How much budget is left?"** On-call, deciding whether to ship.
1. Services › the service › Detail › the endpoint › scroll. Read the line against 100.
2. Subtract from 100 by hand. Nothing says when it will run out.

**J8. "Why is it burning?"** On-call.
1. J7, then scroll up the same tab: Requests with Errors for the error budget, Slow Requests for the latency budget. Both follow the time picker, not the 4 weeks.
2. A request opens its trace; "View in Traces" opens the list.

**Links in and out**

| From | To | Exists? |
|---|---|---|
| Sidebar | `/slo`, keeping `service` and `env` | Yes; the only way in |
| `/slo` | the service page, Traces, Logs, Errors, Alerts, Explore | No |
| Service page section | `/slo` | No |
| Section or charts | an alert, or Create Alert | No |
| Home, Alerts, Dashboards | `/slo` | No |
| MTraces, Mobile, Browser | | No SLOs there at all |

## 5. States

| State | SLO page | Service page section |
|---|---|---|
| Loading | A large spinner over the whole window, blocking it; the old rows stay behind | The charts' own spinners |
| Empty | Illustration and `No data`, whatever the reason: no traffic, nothing configured, or a stopped job | `Configure` or `Not configured` |
| Partial | `-` in each missing cell. An unfinished week or month looks like a whole one | A missing latency series is drawn as 0 (S3) |
| Load error | Toast `Failed to fetch slo data: AxiosError: Request failed with status code 400`; the table keeps its old rows, or says "No data" | At app start: toast `Failed to load SLOs: <error>`; the section then reads as not configured *(code)* |
| Settings load error *(code)* | Toast `Failed to fetch slo configs: <error>`; the drawer spins for ever | |
| No env in the URL and `UNSET` has no data *(code)* | A "Select Environment" radio list with Search | The same *(inferred)* |
| Unknown service or env in the URL | `No data`; an unknown env's picker turns red | |

**Permissions**

| Role | SLO page and CSV | Settings | Configure SLOs on the service page |
|---|---|---|---|
| viewer | Yes | Opens, all fields and Save disabled, no reason given *(code)* | No cog; "Not configured" *(code)* |
| editor | Yes | **Can save** *(code)* | **Cannot** *(code)* |
| admin | Yes | Can save | Can save |

## 6. Defects and UX problems

**Wrong or misleading answers**

- **S1. Two SLO systems that disagree.** On `/slo`, order-service `GET /v1/orders` has a 0.5% error budget and a 5% latency budget at 250 ms, and passes both (0.05% and 4.19%). On the service page the same endpoint has 0.05%, and 5% at 200 ms: 98.6% of the error budget is burnt and latency is at 150%. `POST /v1/orders` breaches on `/slo` while the service page says "Configure". Neither place mentions the other.
- **S2. Six weeks without data, and no word about it.** The daily data stops at 16 November. The default view, and every "days" setting up to the maximum of 40, shows "No data" on 28 December, though services are taking traffic. The live burn data continues. Weeks and months show `-` for the missing ones.
- **S3. The latency burn chart shows 0% when it has no data.** The query says `default 0`. For order-service `GET /v1/orders` the line jumps between 0 and about 150 for days at a time; the true figure is about 150, a breach. At the time of the study only one `cube_apm_slo_slow` series existed (shipment-service, 2 s), so four of the five latency charts drew a healthy, flat, false 0. Payment-service `GET /v1/payments`, with a 100 ms threshold, was one of them.
- **S4. History is re-judged by today's budget, but not by today's threshold.** Each day keeps its own threshold, while the budget is a single current number. payment-service `POST /v1/payments` fell from 38.88% on 12 September to 1.48% on the 13th because the threshold went from 100 to 300 ms. The page shows this as an improvement.
- **S5. A mixed service loses its verdict.** Give one endpoint its own budget and the whole service's budget becomes `-` and can never be red *(code)*.
- **S6. Four requests outrank 267 million.** cubedemo-web, with 4 requests in the whole year, is the top row at 100%. There is no minimum volume and no weight.
- **S7. Unfinished periods look finished.** The newest week or month covers only the days up to yesterday, with no mark.
- **S8. Downtime is not about your services.** The only row is `cubeapm`, though seven services have a downtime budget set. What is measured is not explained.

**Entering targets**

- **S9. Typing `0.05` in Settings gives `5`.** The field rewrites itself on each key: `0`, `.` and `0` stay `0`, and the last `5` becomes `5`, a budget 100 times too loose. `0.5` and `1.25` work. Pasting and the arrow keys work.
- **S10. The documented opt-out cannot be typed.** The intro says to use a negative value, but typing `-1` gives `1`. Pasting works.
- **S11. No validation in Settings.** Any number is accepted, 250% included, with no message.
- **S12. Two meanings hidden in numbers.** 0 means "unset" and negative means "leave out", explained only in the intro. A blank field does not show the value it inherits or from where.
- **S13. Different units for one thing.** Threshold is `ms` in Settings and `s` in the drawer. "Slow Budget" in one is "Latency Objective, Budget" in the other.
- **S14. `Done` greys out in silence.** No field turns red and nothing says what is missing.
- **S15. `Done` works with everything off.** It stores an empty SLO. Three of the ten stored SLOs are like that, and none can be deleted.
- **S16. A budget of 0 is allowed.** The burn is then a division by zero *(inferred: an empty or infinite chart)*. A budget of 95% is allowed too, and is in use.
- **S17. Unsaved edits are lost or, worse, kept.** Settings drops them without asking. The other drawer keeps them after closing and shows them as if saved.
- **S18. The drawer does not name its endpoint.**
- **S19. Nothing refreshes after Save.** The table keeps the old budgets until something else reloads it *(code)*.

**Reading the answer**

- **S20. No remaining budget.** The one number an SLO exists for, what is left and how long it will last, is on neither screen.
- **S21. Burn is easy to misread.** "98.62" has no unit, the red line has no label, and a one-hour range draws a flat line because each point is a 4-week sum. The 4 weeks are not mentioned anywhere.
- **S22. One type at a time.** Three selections and three tables to learn whether one service is healthy.
- **S23. No summary.** No count of SLOs met, at risk or breached.
- **S24. All or nothing.** 4.99% against 5% looks like 0%. Nothing marks "at risk".
- **S25. Breached rows are alphabetical among themselves.** 100% and 5.02% are not told apart, nor is a breach yesterday from one a month ago. The CSV has the reverse order: breaches last.
- **S26. Dead ends.** No cell, date or endpoint leads to a chart, trace or log.
- **S27. Unlabelled icons.** The download and cog buttons have no text, tooltip or accessible name. A service name can be clicked but looks like plain text.
- **S28. The view cannot be shared.** Count and period are not in the URL.
- **S29. Hidden carry-over.** Coming from a service page, the SLO page is already filtered to that service.
- **S30. CSV faults.** A stray comma in the `Threshold,` heading and in its values (`300 ms,`); text instead of numbers; no counts; no response at all when the table is empty.

**Alerts and access**

- **S31. Burn alerts are a black box.** Their windows, factors and state are shown nowhere, and nothing connects them with the Alerts page. No SLO in the demo uses them.
- **S32. Receivers are typed in again for each endpoint, twice.** Receiver groups cannot be used here, although Alerts has them.
- **S33. The two cogs have different rules.** An editor can change every service's targets on `/slo`, but not one endpoint's on the service page *(code)*.
