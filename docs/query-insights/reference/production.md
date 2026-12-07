# Query Insights: what production does

Production CubeAPM's PostgreSQL Query Insights, as captured for the comparison doc "PostgreSQL Query Insights: AWS, GCP and CubeAPM". The benchmark ran on 2 December 2026 in the Mumbai regions, on an Aurora PostgreSQL 17.9 `db.t4g.medium`, monitored through the OpenTelemetry Collector's `postgresql` receiver (10 s scrapes, query samples and top queries).

The screenshots are 800 px wide, so small figures were read from zoomed crops. Treat exact numbers as approximate; the layout and wording are reliable.

Defects are numbered R1–R21 so the design can cite them. [../DESIGN.md](../DESIGN.md) says what we do about each one.

## The workload

| `application_name` | What it does | What it should surface |
|---|---|---|
| `oltp` | pgbench at 20 transactions per second: primary-key reads, an update, an insert | Many calls under a millisecond |
| `customer-orders` | Lookup by `customer_id` on 2 million rows with no index, every 2 s | Top query by CPU, Seq Scan plan |
| `reports` | Join and group-by with `work_mem = 1MB`, every 30 s | Temp-file spills, statements over 1 s |
| `lock-holder`, `transfer`, `audit`, `payout` | A row-lock pile-up every 60 s, two levels deep | Lock waits and a blocking tree |

Against AWS on the same database and hour, CubeAPM matched on:
- lock load (about 1.03 vs 1.00 AAS);
- the missing-index query: about 130 ms, about 23 calls/min, load about 0.05;
- the shape of the lock tree.

It read CPU and IO load 2–3× too high (0.26 and 0.20 vs 0.10 and 0.10).

## The frame

Place: `Infrastructure / Postgresql / <host> / insights`. The Infra source rail lists every integration, with Postgresql selected.

| Element | Production |
|---|---|
| Breadcrumb | `CubeAPM / Infrastructure / Postgresql / aurora-pg-insights / insights / <slug>`. Slugs: `dimensions`, `locks`, `top-queries/<query id>`. The URL path is the state |
| Page bar | settings gear, `Last 1 hour`, refresh, auto-refresh `Off` |
| Host row | `← Host [aurora-pg-insights ▾]` |
| View toggle | `Metrics \| Query Insights`, a segmented control at the far right of the host row |
| Slice | `Slice by [Wait type ▾]`, right-aligned on its own row above the chart; drives the chart and the Waits & Dimensions tab |
| Load chart | `DB Load (average active sessions) ⓘ`, with Expand and ⋮; a stacked area across about 70% of the width, and a legend on the right with Search |
| Sub-tabs | Pills under the chart: `Top Queries · Waits & Dimensions · Locks · Active Queries` |

**The load chart in the run.**
- Legend values: Lock 1.02, CPU 0.51, IO 0.3, Client 0.17, IPC 0.17.
- Colours: Lock orange, CPU light blue, IO yellow, Client purple, IPC red.
- Data starts at 16:01, when the collector started.

## Top Queries

- **Head.** `Top Queries ⓘ` with a ⋮ menu. The search placeholder reads `Search by query, database or query_id (e.g. query:abc AND database:value)`.
- **Columns**, each with an ⓘ:
  - `QUERY`
  - `DATABASE`
  - `QUERY ID`
  - `% OF LOAD` (figure over a bar)
  - `TOTAL TIME`
  - `CALLS`
  - `AVG LATENCY`
  - `ROWS / CALL`
  - `BLOCKS HIT / CALL`
  - `BLOCKS READ / CALL`
  - `TEMP BLOCKS WRITTEN`
- **Order.** Alphabetical by query text. The first rows are `ALTER ROLE cubeapm_monitor …`, `ALTER ROLE rdsadmin …`, `BEGIN`, `COMMIT` and `CREATE EXTENSION IF NOT EXISTS pg_stat_statements`.
- **Formatting.** Durations change unit from row to row (µs, ms), and tiny loads read `<.0001`.
- **Interaction.** A row opens Query detail.

## Waits & Dimensions

- **Head.** `Load by Wait type ⓘ`; the title follows the slice.
- **Search** placeholder: `Search by wait_type (e.g. wait_type:abc)`.
- **Columns:** `WAIT TYPE`, `AVG ACTIVE SESSIONS`, `% OF LOAD`.
- **Rows** are alphabetical:

  | Wait type | Avg active sessions | % of load |
  |---|---|---|
  | Client | 0.0028 | 0.32 |
  | CPU | 0.15 | 17.52 |
  | IO | 0.12 | 13.38 |
  | IPC | 0.01 | 0.64 |
  | Lock | 0.59 | 68.15 |

## Locks

- **Snapshot picker:** `Snapshot [12/2/2026, 4:35:23 PM · 3 blocked ▾]`.
- **Hint:** `Snapshots with blocked sessions, most blocked first. Taken once per collector interval.`
- **The tree** indents children with a `└` glyph and cannot be folded. Its columns:
  - `PID`
  - `BLOCKED SESSIONS`
  - `STATE`
  - `WAIT`
  - `LOCK MODE`
  - `LOCKED TABLE`
  - `WAITING (S)`
  - `QUERY AGE`
  - `TRANSACTION START`
  - `QUERY`

| PID | Blocked | State | Wait | Lock mode | Table | Waiting (s) | Query age | Transaction start |
|---|---|---|---|---|---|---|---|---|
| 5691 | 3 | idle in transaction | Client: ClientRead | — | — | — | 2.2 ms | 2026-12-02T11:05:03Z |
| └ 5698 | 2 | active | Lock: Transactionid | ShareLock | — | 18 | 17.75 s | 2026-12-02T11:05:05Z |
| &nbsp;&nbsp;└ 5699 | 0 | active | Lock: Transactionid | ShareLock | — | 17 | 16.7 s | 2026-12-02T11:05:06Z |
| &nbsp;&nbsp;└ 5700 | 0 | active | Lock: Tuple | ExclusiveLock | accounts | 17 | 16.71 s | 2026-12-02T11:05:06Z |

## Active Queries

- **Context line:** `Snapshot at 12/2/2026, 4:36:53 PM: sessions that are not idle, longest running first (top 50).`
- **Columns:**
  - `PID`
  - `STATE`
  - `QUERY AGE`
  - `TRANSACTION START`
  - `WAIT`
  - `BLOCKED BY`
  - `DATABASE`
  - `USER`
  - `APPLICATION`
  - `CLIENT`
  - `QUERY`
- **In the run:** one row, `879 · active · 4.95 ms · IO: XactSync · appdb · postgres · oltp · UPDATE orders SET status = ? WHERE id = ?`.

## Query detail (`…/top-queries/<query id>`)

**Header.** `← Query 6866536492582542706 · database appdb`, then the normalised SQL on one mono line, token-spaced (`count ( * )`).

**Charts.** Six, two columns, each with Expand and ⋮:
- `Load (avg active executions)`
- `Calls per Minute`
- `Avg Latency`
- `Rows per Call`
- `Shared Blocks per Call`: `hit_per_call` and `read_per_call` lines, with the legend below
- `Sessions Running It, by Wait Type`: stacked bars with a side legend (CPU 0.5, IPC 0.17). One bar spans 16:00–16:20

The single-series charts are green lines.

**`Execution Plan (estimated)`.** A centred heading over a nested list. Each node shows:
- a bold name, then `cost` and `rows`;
- a grey mono line of every attribute, for example `Strategy: Plain · Partial Mode: Finalize · Parallel Aware: false · Async Capable: false · Startup Cost: 35540.28 · Plan Width: 40`.

The run's plan: `Aggregate → Gather → Aggregate → Seq Scan on orders`, with `Filter: ( customer_id = ? )`.

**`Recent Samples`.** A centred heading over the Logs query builder, pre-filled with:
- `env::"UNSET"`
- `host.name::"aurora-pg-insights"`
- `event_name::"db.server.query_sample"`
- `postgresql.query_id::"…"`

It has `Search` and `Search in Logs` buttons.
- **Columns:** `Time`, `PID`, `State`, `Wait Type`, `Wait Event`, `Age (ms)`, `Blocked By`, `Query`.
- **Values:** the wait columns are blank for on-CPU samples, and `Blocked By` reads `{}`.

## Defects

| # | Where | Defect |
|---|---|---|
| R1 | Top Queries | Sorted alphabetically: the statements causing load are buried (the redesign's finding #1) |
| R2 | Top Queries | The collector's and the provider's statements fill the top (`cubeapm_monitor`, `rdsadmin`, `CREATE EXTENSION pg_stat_statements`) |
| R3 | Top Queries | A 19-digit query id wraps onto three lines in its own column |
| R4 | Load chart, Query detail | IPC is drawn red and single-series charts green: status hues as series colours |
| R5 | Load chart vs Waits | The legend reads Lock 1.02 where the table reads 0.59 for the same range; the legend seems to average only buckets that have data |
| R6 | Waits & Dimensions | Alphabetical |
| R7 | Locks, Active | Local time (`4:35:23 PM`) beside UTC ISO (`2026-12-02T11:05:03Z`) |
| R8 | Locks | `Waiting (s)` is a bare integer, while `Query age` reads `17.75 s` |
| R9 | Locks | The root holder, idle in transaction, shows query age `2.2 ms`; how long its transaction has been open, which is what explains the pile-up, is missing |
| R10 | Locks | The chosen snapshot is not marked on the load chart, and blocking periods are not visible |
| R11 | Locks | `Blocked sessions` counts the whole subtree (5691 shows 3 with one direct child) without saying so |
| R12 | Locks, Query detail | SQL breaks mid-token (`bala nce`, `COMMI T`) |
| R13 | Active Queries | Only the latest snapshot, and no summary of connections |
| R14 | Query detail | SQL is one unformatted, token-spaced line with no Copy |
| R15 | Query detail | No headline figures, and no comparison with the previous period |
| R16 | Query detail | `Sessions Running It` draws one 20-minute bar where the other charts are minute by minute |
| R17 | Query detail | Every plan attribute is dumped on one line, and nothing points at the expensive node |
| R18 | Query detail | Samples go through the raw Logs builder with `env::"UNSET"`; waits are blank for CPU, `{}` for nobody blocking, and Age is in ms when the rest of the page uses s |
| R19 | Breadcrumb | URL slugs (`insights`, `dimensions`, `top-queries`) and a 19-digit id shown as crumbs |
| R20 | Frame | Two layers of navigation for five views (a toggle at top right, then pills under the chart); `Slice by` sits apart from the chart it changes |
| R21 | Load chart | No capacity reference, so load above what the host can run doesn't stand out |
| R22 | Data | CPU and IO load read 2–3× AWS's on the same database. The steady ratio points to the collector counting its own sampling session, or the admin sessions, as active |
