# Query Insights: what AWS, GCP and Datadog do

Studied for [../DESIGN.md](../DESIGN.md). It lists only what bears on our decisions. Defects we must not copy are numbered C1–C7.

**Sources**
- AWS and GCP come from the comparison doc "PostgreSQL Query Insights: AWS, GCP and CubeAPM" (2 December 2026). The run was on Aurora PostgreSQL 17.9 (Database Insights Advanced) and on Cloud SQL PostgreSQL 17 (Enhanced Query Insights).
- Datadog comes from 18 full-resolution screenshots of Database Monitoring on a test Postgres (`cube_java_pg_datadog`, 3 December 2026), kept outside the repo at `~/Downloads/datadog-query-insight/`.

## AWS CloudWatch Database Insights

- **Database load.** Average active sessions (AAS) sampled every second. It is sliced by wait event, with a dashed **Max vCPUs** line and a `Bar | Line` switch.
- **Top SQL.** Each row's load is drawn as a bar stacked by wait event.
  - Selecting a statement scopes the chart (`Scope to: db.sql_tokenized …`).
  - Under the table: `SQL text | Plans | SQL metrics`. Plans can be compared two at a time; there are 39 per-statement metric charts.
- **Lock analysis.**
  - Pick a 5-minute window, then a snapshot inside it.
  - An expandable lock tree shows Session id, PID, blocked count and last query.
  - Blocking periods are shaded red on the load chart.
- **Top applications, hosts, users, session types, databases.** The same load, split by each.
- **Database telemetry.** 18 OS and engine charts from Enhanced Monitoring.
- **Slow SQL.** Patterns parsed from the Postgres log.
- **OS processes.**
- **Calling services.** Needs AWS Application Signals; it was empty in the run.

## GCP Cloud SQL Query Insights

- **Database load.** Execution time per second, measured exactly in-engine rather than sampled, and sliced by wait event type.
- **Top dimensions by database load.** One table, switched by tabs: Queries, Wait event types, Wait events, Databases, Users, Client addresses. The `% load by wait event types` column is a stacked bar.
- **Wait events.** Exact counts and totals.
- **Query detail.**
  - SQL with Copy.
  - KPIs: Avg execution time, Times called, Avg rows returned.
  - Recommended indexes.
  - A scatter of plan samples; the selected sample's plan is drawn as a graph with `Highest latency`, `Highest cost` and `Highest row count` badges.
  - Latency percentiles (p50, p95, p99).
  - Load by wait type, and top users and client addresses.
  - End to end: the sampled plan as a Cloud Trace span tree.
- **Active queries.**
  - Summary blocks: total connections by state, connections in wait by type, active transactions by duration (< 10 min / 10 min–1 h / > 1 h).
  - The 50 longest-running transactions, with a `Terminate connection` button and auto-refresh.
- **System insights.** Instance metrics, every minute.

## Datadog Database Monitoring

### Instance frame
- **Top bar:**
  - `← All Databases`
  - `PostgreSQL Instance | Primary`
  - tag chips (`postgres_version:v16.8.0`, `env:dbm-demo`, `+11`)
  - `Setup Issues (0)`
  - `View Related ▾`
- **Title:** the instance name, with star and copy.
- **Time picker:** shows its time zone (`UTC+05:30`), with step back, pause/live, step forward, zoom out and refresh.
- **Tabs:** `Summary · Metrics · Queries · Active Connections · Agent Health`.

### Queries tab
Sub-tabs: `Queries · Blocking Queries ● · Query Samples`. The dot means there was blocking in the range.

**Queries.** `Showing 1–25 of 66`, a filter count, search and a raw-query toggle.

| Column group | Columns |
|---|---|
| — | `QUERY STATEMENT` (highlighted, truncated; hover shows `MORE`), `FINDINGS`, `COUNT`, `TOTAL DURATION`, `AVG DURATION` |
| `CURRENTLY RUNNING` | `TOTAL`, `MAX DURATION` |
| `ACTIVE CONNECTIONS (LOAD)` | `AVG` (the default sort), `WAIT EVENTS` (a stacked bar; hover shows `Active Connections breakdown by Wait Events`, e.g. `100.0% relation (0.01)`) |

Every numeric cell carries a bar scaled to its column. Each row has a ⋮ menu.

**Query Samples.** Facets, `48 samples found`, and columns `DATE`, `STATEMENT`, `DATABASE`, `DURATION`, `USER`, `WAIT EVENT GROUP` (a coloured tick, then `Idle` or `Lock`), `PROPAGATION MODE`.

**Blocking Queries.** `Blocking Overview | Blocking Samples`.

*Blocking Overview* is grouped by statement over the range: `Showing 1–1 of 1 root blocking query, grouped over 1h`. It has a `Blocking | Waiting` switch, search, and `Collapse All` / `Expand All`.

| View | Columns |
|---|---|
| Blocking | `ROOT BLOCKING QUERY`, `TABLES` (chips), `MAX BLOCK TIME` (the default sort), `MAX WAIT TIME`, `OCCURRENCES`, `LAST ACTIVE` (`39 minutes ago`) |
| Waiting | `WAITING QUERY`, `TABLES`, `WAIT EVENTS` (chips), then the same four figures |

- Expanding a root lists the statements it blocked (`Waiting query: UPDATE users …`), then a link: `→ View samples for this root blocking query`.
- Expanding a waiter shows its root blocker.

*Blocking Samples* opens with that statement as the search: `Showing 1–5 of 5 root blocking query samples and their respective chains over 1h`.
- **Columns:** `PID`, `ROOT BLOCKING QUERY`, `CALLING SERVICE`, `WAIT EVENT`, `START TIME`, `WAITERS`, then under `BLOCKING DURATION`: `MAX` and `TOTAL`.
- **An expanded sample** shows a chain graph: the `ROOT BLOCKER` node with a pink halo, and an arrow from each waiter with a wait bar (`4.0s`).
- **Beside the graph**, a detail panel:
  - `PID 35`, `ROOT BLOCKER`, `PART OF TRANSACTION`
  - the SQL
  - Tables, Start Time, Block Duration, Wait Event, Waiters, Client IP, Application, Instance, User, Calling Service

### Active Connections tab
- **Load chart.** The title is two dropdowns, `[Average Load ▾] by [Wait Event ▾]`, then `Explore Load Patterns` and `Explain This Graph`. Stacked bars in `Sessions`, with the legend below.
- **`Query Duration`.** A `P90 | P95 | P99 | Max` switch, with peaks labelled (`11s`, `14.12s`).
- **Snapshot list.** Introduced by `These snapshots of pg_stat_activity were taken every 10 seconds.`, with a `Show only snapshots with blocking activity` switch and filters for Databases, Users and Calling Services.
  - **Columns:** `SNAPSHOT TIME` (`Dec 3, 11:05:56 pm`, then `48 minutes ago` underneath), `CONNECTIONS`, `WAIT EVENT GROUPS` (a stacked bar), `USERS`, `SERVICES`; under `BLOCKING IMPACT`: `# WAITERS` and `WAIT DURATION`; under `QUERY DURATION`: `AVERAGE` and `MAX`.
  - An empty snapshot is one muted row: `0 connections detected for 1 snapshot`.

### Query detail
- **SQL.** Highlighted; table names are chips (`⊞ pg_sleep`). A `Format Query` toggle, Copy and AI.
- **Query Health / Vitals.** Five checks, each with a mark: `Performance Regression`, `Lock Contention`, `Transaction Idling`, `Slow Query`, `Row Volume`. Then `Investigate Vitals` and `Optimize with Bits` (AI).
- **Tabs:** `Performance Metrics · Explain Plans 1 · Samples · Hosts 1 · Users 1 · Blocking Activity · Upstream · Source Code`.

**Explain Plans.**
- `Explain Analyze Plans | Explain Plans`.
- A plan table: `PLAN OPERATIONS` (`Aggregate → Nested Loop → Function Scan`), `LAST SEEN`, `QUERY SAMPLES`, `AVG COST`.
- Under it: `Map View | List View | Formatted JSON`, a summary (`Plan Cost: 11.6 | Nodes: 4 | Max Depth: 3`) and `Export Plan`.

| View | What it shows |
|---|---|
| Map | Node cards with their cost share (`6.0% (0.7) cost`); edges labelled with rows, and thicker for more rows; zoom controls; a `Plan Overview` table of node type, count and total cost |
| List | A tree table: `ROWS` (bar), `NODE COST` (% and bar), `NODES` (± fold). The costliest node gets a red `HIGH COST` badge and a red bar, on a blue → amber → red scale |
| Formatted JSON | Highlighted EXPLAIN JSON with Copy |

**Samples.** A duration-over-time scatter (`Color by Blocking Status`, `Size by Total Blocking Impact`) over the samples table.

**Upstream.** `Calling Services | Traces | Deployments | Round Trip Overhead`.
- **Calling Services** rows expand from service to endpoints:

  | Column group | Columns |
  |---|---|
  | — | `SERVICE`, `APM CORRELATION` (`MIXED · 100% SAMPLED`), `LAST DEPLOY` |
  | `SERVICE PERFORMANCE` | `REQUESTS`, `ERROR RATE`, `P95 LATENCY` |
  | `SAMPLED CONNECTIONS` | `QUERY EXECUTIONS`, `UNIQUE QUERIES` |

  The instance page carries the same table as a collapsible section.
- **Traces:** `21 traces found`; columns `SERVICE`, `RESOURCE`, `DURATION`, `METHOD`, `STATUS CODE`.

## Defects not to copy

| # | Where | Defect |
|---|---|---|
| C1 | Datadog load chart, samples, snapshot bars | Wait events in red and green (relation red, CPU green, Lock red): status hues as series colours |
| C2 | Datadog plan list | Node cost on a blue → amber → red scale, with a red `HIGH COST` badge: severity colours for a quantity |
| C3 | Datadog calling services | Endpoint p95 `24.0ns` under a service at `24.0s`: one unit formatter missing |
| C4 | Datadog samples | Identical rows repeated (three at `23:05:56.478`) |
| C5 | Datadog blocking detail | Application `_DD_overwritten_by_tracer` leaks an internal value |
| C6 | Datadog toolbars | Icon-only controls (live, export, full screen, zoom) |
| C7 | AWS, Datadog | Two levels of tabs and switches on one page (Datadog: tabs → sub-tabs → `Blocking Overview \| Samples` → `Blocking \| Waiting`) |
