# Query Insights: design direction

This is the design for PostgreSQL Query Insights. Two companion files go with it:
- [PLAN.md](PLAN.md): the phases.
- [reference/production.md](reference/production.md): what production does, with defects R1–R22. [reference/competitors.md](reference/competitors.md) covers AWS, GCP and Datadog, with defects not to copy C1–C7.

**Status: being built** (from 2026-12-07). O1–O8 were decided by taking each recommendation, on the user's instruction to proceed. The decisions are under "Decisions taken to build", and the questions stay open for the user under "Questions still open", at the end. This file binds the way `docs/alerts/DESIGN.md` does: where it and the reference disagree, this file wins; where it is silent, follow the reference.

**Method.** Every decision below records four things:
- what production does;
- what we considered;
- what we chose;
- what it costs.

The choice always starts from a piece of this demo that already does the job. A new piece appears only when nothing here can be bent to fit, and the component ledger at the end counts every one.

Figures in the sketches come from the benchmark run and are illustrative.

---

## The method in one paragraph

An engineer opens a database because something is slow, and the page has to answer five questions, in this order:
1. Which instance?
2. Is it saturated, and on what?
3. Which statements, sessions or locks cause it?
4. Why is that statement slow?
5. Who pays for it?

Production answers most of them, but spreads them over two levels of navigation (R20). Its numbers sometimes disagree with each other (R5). It sorts so that the cause sinks (R1, R6).

Our demo already answers the same five questions for a *service*:
- the services list;
- the service page with its KPI row;
- the RED and DB tabs, where you pick a row and the charts follow it;
- the Detail tab, with its endpoint strip, latency drilldown, Slow Requests and Infrastructure Correlation;
- the trace drawer.

So the database page is built as the service page turned to face the database. The same frames go in the same places, and only the data changes. That one decision is what keeps this module close to the demo; the decisions below apply it screen by screen.

---

## What stays exactly as production has it

- **Every view and every column of data production shows** is still reachable, though some move (D3, D4).
- **Production's words for things:**
  - `Top Queries`, `Locks`, `Active Queries`, `Query` and `Metrics`;
  - `DB Load (average active sessions)`;
  - `% of load`;
  - the slice options;
  - the lock and session column names, apart from where R7–R11 change a column's content.
- **The data sources:** `pg_stat_statements` deltas for statements, `pg_stat_activity` snapshots every 10 s for load, locks and sessions, and EXPLAIN for plans. Samples are Logs records (`event_name = db.server.query_sample`).
- **The snapshot picker's ordering:** most blocked first, with the hint `Taken once per collector interval`.
- **The path dialect,** pending O1.

## Rules that apply throughout

- **Status colours never mark a series or a quantity** (CLAUDE.md rule 2). Wait types take `WAIT_COLORS` (D13), and plan cost is a neutral bar (C2).
- **Every severity goes through `status.js`.** The new resolvers this module needs are listed in D13 and need sign-off (O4), because `status.js` is load-bearing.
- **Lists sort by what matters, never alphabetically** (rule 3): load, block time, severity.
- **Comparison context on every headline figure** (rule 6): KPI cards carry Δ vs the previous window (D2).
- **One time format** (`formatLocal`) and **one duration formatter** everywhere (R7, R8, C3).
- **SQL is never broken mid-token** (R12). Cells clamp to two lines with an ellipsis, and the full text is in the `title` and in Query detail.
- **Every icon control has a visible label or `title`** (rule 4, C6).

## Vocabulary: one word per idea

| Idea | Word | Not |
|---|---|---|
| A normalised statement from `pg_stat_statements` | **query** (production's word) | statement, operation, SQL |
| Average active sessions | **load**, unit **AAS** | DB time, active connections |
| One query's average active executions | **load**, unit **AAE** | |
| A `pg_stat_activity` reading | **snapshot** | sample (that word is the Logs record) |
| A row in a snapshot | **session** | connection, backend |
| A Logs record of one query's session | **sample** | |
| A session holding a lock others wait for | **blocker**; at the top of a chain, **root blocker** | holder |
| A blocker and everyone waiting behind it in one snapshot | **blocking chain** | tree, pile-up |

---

## D1. One instance page, one row of tabs

**Production.** Getting to Locks takes three steps:
1. a host dropdown;
2. a `Metrics | Query Insights` toggle at the far right;
3. pill sub-tabs under the load chart.

A query opens as a drill-in that replaces the page. That makes two navigation layers for five views (R20).

**Considered.**
- Keep production's nesting: a toggle, then `TabBar` pills.
- Datadog's split: top tabs, then sub-tabs, then view switches (C7).
- Flatten everything into the service page's frame.

**Chosen.** The service page's frame:

```
CubeAPM / Infrastructure / PostgreSQL / aurora-pg-insights          [⟳] [Last 1 hour ▾] [⚙]
┌ Instance: aurora-pg-insights ▾ ┐                                  Database ALL ▾  User ALL ▾
 Top Queries · Query Detail · Locks 3 · Active Queries · Metrics            ← ViewTabs
 ┌ KPI ┐ ┌ KPI ┐ ┌ KPI ┐ ┌ KPI ┐                                             ← every tab
 …the tab's body
```

- **The instance strip** is the Host strip of `HostDetail` and the service page's Service strip: `FilterSelect` with `is-endpoint`, sliding away on scroll through `useScrollReveal`.
- **Database and User filters** sit on the strip's right, where the service page has Host and Version. Production's search already accepts `database:`, and GCP and Datadog both filter by user. (Removed on review; see "As built".)
- **One `ViewTabs` row** carries production's five views:
  - `Top Queries` (the default)
  - `Query Detail`
  - `Locks`, with a `count` of the root blocking queries in the range (Datadog's dot, using a prop `ViewTabs` already has)
  - `Active Queries`
  - `Metrics`
- **Waits & Dimensions** is not a tab: it becomes the load panel's legend (D3).
- **`Query Detail` is a tab with a picker,** as the service page's `Detail` is a tab with an Endpoint strip. It is not a page that replaces the others.

**Cost.**
- Production's order (Metrics first) changes. Metrics is now last, because the Query Insights views are why this page exists.
- The load panel is drawn on four tabs instead of once above them. It is the same component with the same window, so it reads as the same chart.
- Moving between tabs keeps the selected query, slice and snapshot (in the URL, D12).

## D2. The KPI row: the service page's cards, with Δ

**Production.** No headline figures anywhere (R15).

**Chosen.** `KpiCards`, moved out of `ServiceOverview.jsx` into `components/shared/` unchanged, plus an optional `change` line under the figure: `↑ 2.1× vs previous hour`, computed over `shiftWindow`.
- The service page passes no `change`, so it looks exactly as it does today.
- Each card's status comes from a resolver (D13).

| Tab | Cards |
|---|---|
| Top Queries, Locks, Active Queries | `DB load` (AAS, with the unit `of 2 vCPUs`) · `Calls / s` · `Avg query latency` · `Peak blocked sessions` |
| Query Detail | the query's `Load` (AAE) · `Calls / min` · `Avg latency` · `Rows / call` |
| Metrics | `Connections` (of `max_connections`) · `Transactions / s` · `Cache hit %` · `Replication lag` |

**Cost.** One new optional prop on a shared card. Rule 6 asks for it, and the service page could adopt it later.

## D3. The load panel is the Detail tab's drilldown; Waits & Dimensions is its legend

**Production.** A stacked area with a searchable legend, a `Slice by` row floating above it (R20), and a separate Waits & Dimensions tab. That tab lists the same layers with the same two numbers (AAS, % of load), sorted alphabetically (R6). Even so, its AAS disagrees with the legend's (R5).

**Considered.**
- Keep the tab.
- Datadog's two-dropdown title.
- Fold the tab into the legend.

**Chosen.** The service Detail tab's **Latency Drilldown frame** (`.panel` + `.drill2`: a stacked area on the left, a legend on the right with search, value and click-to-isolate, and a dashed Total line), extracted as `DrilldownPanel`:

```
┌ DB load by [Wait type ▾] ⓘ ───────────────────────────────────── ⤢ ⋮ ┐
│  ▁▂▆█▇▆▅ stacked AAS  ─ ─ ─ vCPUs (2)  ─ ─ total     │ 🔍 Search wait types │
│                                                      │ ■ Lock   1.00  67%   │
│                                                      │ ■ CPU    0.10   7%   │
│                                                      │ ■ IO     0.10   7%   │
│                                                      │ ─ Total  1.49        │
└──────────────────────────────────────────────────────┴──────────────────────┘
```

- **Slice.** A `TitleDropdown` in the title, as the DB tab's `All Database Calls ▾`. Options: Wait type, Wait event, Query, Database, User, Application, Client.
- **Legend rows** carry production's two Waits numbers: the window's average AAS and % of load. One aggregation everywhere fixes R5. Rows are sorted by load (R6).
- **Click a row** to isolate that layer; click again to clear. That was the Waits tab's only interaction beyond reading.
- **vCPU ceiling** (R21): a dashed line in `RESOURCE_COLORS.limit` with `LIMIT_DASH`, as Infra's resource charts draw their limits.
- **Per-tab overlays:**
  - Locks shades blocking intervals (`shadedIntervals`) and opens with Lock isolated.
  - Locks and Active Queries mark the chosen snapshot (`nowLine`) and pick a snapshot on click (D7, D8).
- **Corner:** `ChartActions` with Expand and Compare, as on every chart card.

**Cost.**
- The Waits table's sortable columns are gone. The legend sorts by load and searches, which covers every Waits interaction production has.
- Slicing by Query or Client can produce many layers. The legend scrolls (`is-scroll`) and the series budget caps what is drawn, as the DB tab does.
- **Extraction:** `LatencyDrilldown` and `LatencyDrilldownPlot` move out of `ServiceOverview.jsx` with the service-specific parts (upstream links, the p90 view) passed in. The service Detail tab must look the same afterwards (P1 checks this).

## D4. Top Queries is the DB tab's split

**Production.** An 11-column table, sorted alphabetically (R1), led by system queries (R2), with a wrapping 19-digit id column (R3). A row opens a separate page.

**Considered.**
- Production's table, re-sorted.
- Datadog's table with column groups and in-cell bars.
- The service DB tab's split: pick a row in the list, and the three charts beside it follow.

**Chosen.** The DB tab's split (`SplitEndpointList` + `.split-charts` with three `SplitChartCard`s + `EndpointBreakdownRows`), because it answers more questions than any table:

```
┌ Application queries ▾       Clear · Open in Query Detail → ⋮ ┐ ┌ Load (AAE) ────── ⤢ ⋮ ┐
│ 🔍 query:… database:… query_id:…                              │ │ one line per query     │
│ QUERY                         % LOAD  CALLS/MIN  AVG  ROWS   │ │ (series budget)         │
│ appdb UPDATE accounts SET …   ▇▇ 34%     60     5.9 s   1     │ ├ Calls / min ──────────┤
│ appdb UPDATE accounts SET …   ▇▇ 33%     60     5.6 s   1     │ ├ Avg latency ──────────┤
│ appdb SELECT count(*), sum… ▇  4%      23     133 ms  1     │ │ legend / Called by     │
└───────────────────────────────────────────────────────────────┘ └────────────────────────┘
┌ Calling services ─────────────────────────────────────────────────────────────────────── ┐
```

- **List columns:** `Query` · `% of load` (the cell bar the DB tab draws for `Time %`) · `Calls / min` · `Avg` · `Rows / call`. Default sort: `% of load`, descending (R1).
- **The row's chip,** which says `MYSQL` or `REDIS` on the DB tab, carries the database name (`appdb`), so production's Database column costs no width.
- **Title dropdown:** `Application queries ▾ | All queries | System queries` (R2). It is the DB tab's kind filter in the same place, and system queries are hidden by default.
- **Search** takes production's syntax (`query:… AND database:…`, plus `query_id:`) through `TableQuerySearch`, which Infra's Summary already uses. `SearchCount` sits under it. The id is searchable and, in the table that replaced this list on review, a column on one line (R3; see "As built").
- **Nothing selected:** each chart draws one line per query under the series budget, with the legend under the cards, exactly as on the DB tab.
- **A query selected:**
  - each chart shows that query's area;
  - the legend gives way to **Called by**: `EndpointBreakdownRows` listing the service endpoints that run it, with % of load, RPM, Avg and Error %. This is the DB tab's callers block, turned around;
  - the list head shows `Clear` and `Open in Query Detail →`.
- **Calling services** sits under the split (D10).

**Cost.**
- Production's per-call I/O columns (`Total time`, `Blocks hit / read per call`, `Temp blocks written`) leave the list. They are diagnosis rather than ranking, so they live in Query Detail's KPI row, its charts and its findings ("spills to temp files", D11).
- A reader who wants to rank every query by temp blocks can't do it here. O6 asks whether a full-table view is needed.
- **Extensions:** `SplitEndpointList` takes `columns`, a `search` slot and a row chip; `EndpointBreakdownRows` takes `columns`. Both, with `SplitChartCard`, move out of `ServiceOverview.jsx` so Infra can import them. The DB tab must look the same afterwards (P1).

## D5. Query Detail is the service Detail tab's shape

**Production.** One page: a header with one-line SQL (R14), six charts with green lines (R4), one of them bucketed wrongly (R16), a plan dump (R17), and samples through the raw Logs builder (R18).

**Considered.**
- Production's page as it is.
- Datadog's eight tabs inside the query: Metrics, Plans, Samples, Hosts, Users, Blocking, Upstream, Source.
- The service page's Detail tab, which answers "why is this endpoint slow, and who suffers" with an Endpoint strip, KPIs, the Latency Drilldown, two half charts, Slow Requests and Infrastructure Correlation.

**Chosen.** The Detail tab's sequence, one scrolling page, with each panel answering the next question down:

| # | Panel | Built from | Answers |
|---|---|---|---|
| 1 | `Query: [SELECT count(*), sum(amount) FROM orders… ▾]` strip | `FilterSelect` `is-endpoint`, as the Detail tab's Endpoint strip; options sorted by load; opens on the top query when none is chosen | which query |
| 2 | SQL panel: highlighted and formatted SQL with Copy, and a meta line `appdb · Query ID 6866536492582542706 [copy] · 2 plans` | `GeneratedQuery` with a new `tokenizeSql` / `formatSql` (R14) | what it is |
| 3 | Findings (only when any) | the Home nudge, D11 | what is wrong with it |
| 4 | KPI row with Δ | D2 | how much, compared to before |
| 5 | `Load by [Wait type ▾]` | `DrilldownPanel` (D3), sliced by Wait type, Wait event, User, Application or Client | where its time goes, and who runs it (production's `Sessions Running It`, Datadog's Hosts and Users tabs, GCP's top users) |
| 6 | `Calls / min` · `Avg latency` · `Rows / call` · `Shared blocks / call` | `InfraCard`s, two per row as the Detail tab's RPM and Error %; brand blue for single series; hit and read in `RESOURCE_COLORS` (R4, R16) | how it behaves over time |
| 7 | Execution plan | D6 | why it costs what it does |
| 8 | Samples | `SortableTable` with production's columns, fixed: `Time`, `PID`, `State`, `Wait` (`CPU` when none), `Running for`, `Blocked by` (`—`), `Application`, `User`. A row opens the session drawer (D9); the panel head has `Search in Logs` with production's filter, minus `env::"UNSET"` (R18) | what the server saw |
| 9 | Slow executions | `SlowRequestsPanel` and `RequestTraceSplit`, as on the Detail tab: a histogram or heatmap of the client spans that ran this query, a list, and the trace preview | which requests suffered (CubeAPM's own link, Datadog's Upstream › Traces) |
| 10 | Called by | the Calling services table (D10), filtered to this query | who runs it |

**Cost.**
- A long page, as the Detail tab is. Panels stay in this fixed order so readers learn where things are.
- Datadog's Source Code and Deployments views aren't taken: we have no data for them.
- Panel 9 needs client spans linked to the query (backend item 8). On mock data it reuses the Slow Requests model (`requestLatency.js`).

## D6. The plan is a tree table

**Production.** A nested list of every node with all its attributes on one grey line, and nothing marking the expensive node (R17).

**Considered.**
- GCP's graph.
- Datadog's Map view (a node graph).
- Datadog's List view (a tree table with row and cost bars).

**Chosen.** The List view, built from `SortableTable` with a tree extension (rows carry children and fold; depth guides borrow the trace Waterfall's `.tw-guide`).

```
┌ Execution plan (estimated) ⓘ   [Tree | JSON]   Plan [1 of 2 · Aggregate → Gather → … · 16:35 ▾]  Copy ┐
│ NODE                                            ROWS (EST.)    COST     SELF COST              │
│ ▾ Aggregate · Finalize                                    1   35,540   ▏ 0%                    │
│   ▾ Gather · 2 workers                                    2   35,540   ▏ 0%                    │
│     ▾ Aggregate · Partial                                 1   34,540   ▎ 3%                    │
│         Seq Scan on orders  Highest cost                 17   34,540   ███████████ 97%         │
│         Filter: customer_id = ?                                                                │
│         ⓘ Sequential scan with a filter: an index on orders(customer_id) may help (heuristic) │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Columns:** `Node` (the name, the relation as a code chip, one key detail), `Rows (est.)`, `Cost`, `Self cost` (a share bar, `CellBar`).
- **The costliest node** gets a neutral `Highest cost` chip (C2) and opens selected.
- **A node's chevron** opens its other attributes as key/value rows.
- **`JSON`** shows the EXPLAIN JSON in the JSON view `LogRecordDrawer` already renders (extracted), with Copy.
- **More than one plan:** a plan picker (`FilterSelect`) in the head. It replaces Datadog's plan table, because one line per plan (operations path, last seen) is all that table says.

**Cost.**
- The Map view isn't built. Plans of 4–10 nodes read better as a tree, and a graph layout would add a dependency. Revisit if real plans run to dozens of nodes.
- The tree extension to `SortableTable` is the one structural change in this module. It also serves Locks (D7) and nothing else needs a new table.

## D7. Locks: by query first, then the snapshot

**Production.** A snapshot dropdown and one snapshot's lock tree, which answers "who was blocking at 4:35:23?". The tree has mixed time zones (R7), unitless waits (R8), a misleading age on the holder (R9) and an unexplained count (R11). The snapshot isn't marked on the chart (R10).

**Considered.**
- Production as it is.
- Datadog's four levels: Overview / Samples, then Blocking / Waiting, a chain graph and a detail panel (C7).

**Chosen.** One panel with one switch, and the chart as the way in:

```
 KPI row (D2)
 DB load by [Wait type ▾]   Lock isolated · blocking shaded · ▏marker at the chosen snapshot
 ⚠ UPDATE accounts SET balance = balance - ? … held a transaction open while idle and blocked 3 sessions,
   58 times in the last hour, up to 18 s.                                              View snapshot →
┌ Blocking   [By query | By snapshot] ─────────────────────────────────────────── Expand all ⋮ ┐
```

- **Findings nudge** (D11): the worst root blocker in the range, with `View snapshot →`.
- **`By query`** (the default; Datadog's Blocking Overview) is the tree `SortableTable`.
  - Root blocking queries, each folding open to the queries it blocked.
  - Columns: `Query`, `Tables`, `Max block time` (the default sort), `Max wait`, `Occurrences`, `Last seen` (`39 min ago`).
  - A root's last child row reads `View its snapshots →`, which switches to `By snapshot` limited to that root.
  - A query cell opens Query Detail.
  - Datadog's `Blocking | Waiting` switch isn't taken. The waiting side of a query lives on its own page (Query Detail's samples show `Blocked by`).
- **`By snapshot`** is production's view, with its defects fixed.
  - The production picker (`FilterSelect`: `4:35:23 PM · 3 blocked`, most blocked first), with ‹ › to step through snapshots in time.
  - Clicking a shaded interval on the load chart picks that interval's worst snapshot.
  - Production's tree in the tree `SortableTable`: `PID`, `Blocking` (`1 direct · 3 total`, R11), `State`, `Wait`, `Lock mode`, `Locked table`, `Waiting` (with a unit, R8), `Transaction age` and `Idle for` (R9), `Application`, `Query`. Times are local (R7).
  - The root row carries a `Root blocker` chip.
  - A row opens the session drawer (D9).
- **Empty:** `No blocking in this range`, with *Lock waits shorter than the 10 s collector interval may not be caught.*

**Cost.**
- The tab lands on the grouped view rather than production's snapshot. During an incident the first question is "what keeps blocking"; a snapshot is the evidence. Production's view is one click away, and the chart reaches it directly.
- Datadog's chain graph isn't taken: four boxes say less than four tree rows with ten columns.
- **New interaction:** picking a moment by clicking the chart, through `useTimeFocus`. A click below the drag slop does nothing today; it gains an `onPick(ms)`. Drag-to-zoom is unchanged.

## D8. Active Queries: the chart is the index of snapshots

**Production.** Only the latest snapshot (R13), with a context line.

**Considered.**
- GCP's summary blocks.
- Datadog's snapshot list: one row per 10 s snapshot, 360 an hour, with the empty ones collapsed.

**Chosen.** The load chart *is* the timeline of snapshots, so it is the way to pick one:
- **Picking a moment:**
  - Click a moment on the chart to pick the nearest snapshot.
  - The chart marks it.
  - ‹ › step through snapshots.
  - The same picker as Locks lists every snapshot, with a `Only with blocking` switch (Datadog's).
- **Context line** (production's line, made into GCP's summary without new cards):

  > At **4:36:53 PM**: 12 connections · 3 active · 1 idle in transaction · 8 idle. Waiting: Lock 3.

- **The table** is production's columns in `SortableTable`: `PID`, `State`, `Query age`, `Transaction age`, `Wait`, `Blocked by`, `Database`, `User`, `Application`, `Client`, `Query`. Longest running first, top 50.
  - A row opens the session drawer (D9).
  - A `Blocked by` PID opens Locks › By snapshot at this moment.
- **The KPI row stays range-wide**, as on every tab, so the cards never change meaning from tab to tab.

**Cost.**
- Datadog's list isn't built. Scanning 360 rows for a spike is what the chart already does better.
- The "transactions older than one hour" count (GCP) is a KPI on Metrics, not here.

## D9. A session is a record: the trace drawer

**Production.** Every session field is a column, so the tables run to eleven columns and SQL wraps (R12).

**Chosen.** A session row opens `LogRecordDrawer`, the 560 px drawer Logs and Traces use.
- **Its record** is the session's fields: `pid`, `state`, `wait_event_type`, `wait_event`, `query`, `query_id`, `backend_start`, `xact_start`, `query_start`, `state_change`, `blocking_pids`, `datname`, `usename`, `application_name`, `client_addr`.
- **Overview** shows the key fields as cards; JSON is the raw record.
- **Newer / Older** step through the table's rows.
- **`badge`** carries `Root blocker` or the state.
- **Links:** `Open in Query Detail`, plus `Open trace` when the session carried a `traceparent`.

**Cost.** None new: this is the drawer's existing contract with a different record. Tables keep their columns, and the drawer is where a long query and the rest of the fields are read.

## D10. Calling services: the DB tab, turned around

**Production.** Planned, not built. Datadog has it as a tab and as a section.

**Chosen.** A `SortableTable` panel at the bottom of Top Queries, and filtered to one query as Query Detail's last panel. It sits where the service Detail tab has Infrastructure Correlation, which is that page's "what else is involved".

| Column | Content |
|---|---|
| Service | name, with its status dot via `worstStatus` |
| Endpoints | how many of its endpoints run queries here |
| Query executions | count |
| % of load | its share of this database's load |
| p90 latency | `statusForLatency` |
| Error % | `statusForErrorRate` |

- **Sort:** severity first, then load (rule 3).
- **A row** opens the service page's DB tab.
- **The data** is the services' database calls the DB tab already models (`dbEndpointsForWindow`, `dbEndpointCallers`). Today those are MySQL and Redis only. Linking needs PostgreSQL calls added to some services (O3); until then the panel lists the workload's `application_name`s, unlinked.

**Cost.** No new component. Calling services isn't a tab, because it's a fact about the load (who causes it), not a separate task.

## D11. Findings, not vitals

**Production.** None.

**Considered.** Datadog's five Vitals cards, each with a pass or fail tick.

**Chosen.** The Home page's nudge (`home-nudge` in `HomeAlerts.jsx`: an icon tinted by status, a bold line, facts, an action), extracted as a shared `Nudge`. It shows **only what fails**, one line per finding:

| Finding | When (proposal, O4) | Line |
|---|---|---|
| Lock contention | Lock is over 25% of the query's load | `68% of its time is spent waiting on locks` · `Open Locks →` |
| Idle in transaction | it runs in transactions left idle for over 5 s | `Held a transaction open while idle, up to 18 s` |
| Regression | avg latency at least 2× the previous window | `Avg latency ↑ 4.4× vs previous hour` |
| Slow | avg latency of 1 s or more | `1.26 s on average` |
| Row volume | rows read per row returned of 1000 or more | `Reads ~117k rows for each row it returns` · `See plan →` |
| Spills | temp blocks written > 0 | `Spills to temp files: raise work_mem or add an index` |

Locks used the same nudge for its worst root blocker (D7) until review removed it (2026-12-22).

**Cost.** Five green ticks on a healthy query aren't shown. The Home nudge's principle applies: say nothing while nothing is wrong.

## D12. The URL

**Production.** The path is the state: `…/postgresql/<host>/insights/<slug>`, with slugs `dimensions`, `locks` and `top-queries/<query id>`. The Metrics slug and the Active Queries slug weren't captured.

**Infra here** keeps source and host in App state, so no Infra URL can be shared today.

**Chosen (O1).** Production's path dialect, under the app's `/infrastructure`:

| Path | Opens |
|---|---|
| `/infrastructure/postgresql` | the fleet (D14) |
| `/infrastructure/postgresql/<host>/insights` | Top Queries |
| `…/insights/top-queries/<query id>` | Query Detail |
| `…/insights/locks` | Locks |
| `…/insights/dimensions` | Top Queries; kept so production's links still land |
| `…/insights/<active slug>` | Active Queries, once production's slug is known |
| `…/metrics` | Metrics |

Query keys for the rest: `?slice=wait_type`, `?view=by-query` (By snapshot is the default since 2026-12-24), `?snap=<ms>`, `?db=`, `?user=`.

**Cost.** Infra gains its first URL state, for this source only. Other sources stay as they are.

## D13. Colours and severity

- **`WAIT_COLORS`** (`utils/chartPalette.js`): fixed per wait type, so CPU is one colour on every chart. It is drawn from the `infraColor` family, with no status hues (R4, C1). Unknown names go through `colorForName`.
- **Already-existing debt.** The service Detail tab's drilldown layers use `#EF4444` and `#34D399` (`latencyDrilldown` in `data/services.js`), which breaks rule 2. Extracting `DrilldownPanel` doesn't touch them. It's a separate fix.
- **New resolvers in `status.js`** (O4). Proposed thresholds:

  | Resolver | Warning | Critical |
  |---|---|---|
  | `statusForDbLoad(loadPerVcpu)` | ≥ 0.7 | ≥ 1.0 |
  | `statusForBlocked(peakBlocked)` | ≥ 1 | ≥ 3 |
  | `statusForIdleTxn(seconds)` | ≥ 5 | ≥ 30 |

  The findings in D11 use these resolvers and the existing `statusForLatency`.

## D14. The fleet page

**Production.** Not captured; the host dropdown suggests a list.

**Chosen.** The MySQL page exactly:
- three `InfraCard`s, one line per instance in `infraColor`: `DB load (AAS)`, `Calls / s`, `Connections`;
- a `Summary` `SortableTable`: `Instance`, `Engine`, `vCPUs`, `DB load`, `Load / vCPU` (status), `Connections`, `Calls / s`, `Peak blocked`;
- sorted by severity (rule 3);
- a row opens the instance on Top Queries.

The source turns on in `INFRA_SOURCES`.

## D15. Data

`src/data/postgres.js` follows `docs/decisions/time-range-windowing.md` and the MySQL and Redis modules.
- **Load per wait type** is pinned with `pinToReference` so Last 1 hour reproduces the AWS figures (Lock 1.00, CPU 0.10, IO 0.10), not production's overcount (R22).
- **Queries** come from the workload (reference/production.md), plus the PostgreSQL calls O3 adds to the services' DB tab. The mock stays off the shared incident profile, as MySQL does. Each has a wait split and one or two static plans; system queries are flagged.
- **Snapshots** every 10 s, with a lock pile-up every 60 s shaped as production's tree.
- **Samples and slow executions** come from `sampleCount`, `noiseAt` and the `requestLatency.js` model.
- Reads go through `perWindow`, so Compare works.

## D16. States

| State | Where | Shows |
|---|---|---|
| Loading | every panel | the existing skeletons (`LatencyDrilldownSkeleton`, table rows) |
| No `pg_stat_statements` | Top Queries, Query Detail | `EmptyState`: *pg_stat_statements is not enabled on this host*, with its two setup steps |
| No query samples | load panel, Locks, Active Queries | `EmptyState`: *The collector is not sending query samples*, with `query_sample_collection.enabled: true` |
| Nothing in range | anywhere | `No data in this range`, with a link to widen to 6 h |
| Only system queries | Top Queries | *All 14 queries are system queries*, with a switch to show them |
| No linked services | Calling services, Slow executions | *No traced service called this database in this range* |

## D17. Keyboard and accessibility

- Everything inherits what the reused pieces already do: `ViewTabs` arrows, `SortableTable` headers, `FilterSelect`, the drawer's Esc and Newer/Older, and the histogram's keyboard cursor.
- **New:**
  - the tree extension follows the WAI-ARIA tree grid (← → fold, ↑ ↓ move);
  - the chart pick has a keyboard path: ‹ › on the picker, and a focused chart takes ← → as one-snapshot steps.
- Changes of snapshot and selection are announced politely, as the Slow Requests charts do.

---

## The component ledger

| Kind | Piece | Where it comes from | Used by |
|---|---|---|---|
| As is | `PageBar`, breadcrumbs, `ViewTabs` (with `count`), `FilterSelect`, `TitleDropdown`, `SortableTable`, `CellBar`, `SearchCount`, `TableQuerySearch`, `ChartActions`, `InfraCard` / `CardChart`, `SlowRequestsPanel`, `RequestTraceSplit`, `LogRecordDrawer`, `EmptyState`, `InfoTip`, `copyText` | the demo | every tab |
| Extract (move, no behaviour change) | `KpiCards` | `ServiceOverview.jsx` | D2 |
| Extract | `DrilldownPanel` | `LatencyDrilldown` / `LatencyDrilldownPlot` | D3, D5 |
| Extract | `SplitEndpointList`, `SplitChartCard`, `EndpointBreakdownRows` | `ServiceOverview.jsx` | D4 |
| Extract | `Nudge` | `HomeAlerts.jsx` (`home-nudge`) | D7, D11 |
| Extract | JSON view | `LogRecordDrawer` | D6 |
| Extend | `KpiCards`: optional `change` | | D2 |
| Extend | `DrilldownPanel`: `titleControl`, `ceiling`, `intervals`, `marker`, `onPick` | | D3, D7, D8 |
| Extend | `SplitEndpointList` / `EndpointBreakdownRows`: `columns`, search slot, row chip | | D4 |
| Extend | `SortableTable`: tree rows (children, fold, depth guides) | Waterfall's `.tw-guide` | D6, D7 |
| Extend | `useTimeFocus`: `onPick(ms)` on a click below the drag slop | | D7, D8 |
| New | `tokenizeSql`, `formatSql` (`utils/sql/`) for `GeneratedQuery` | | D5 |
| New | `WAIT_COLORS` | `chartPalette.js` | D3 |
| New | three resolvers in `status.js` (O4) | | D2, D11, D14 |
| New | `data/postgres.js` | | all |

**Considered and dropped, and why:**

| Dropped | Why |
|---|---|
| A Waits & Dimensions tab | Same numbers as the legend (D3) |
| `TreeTable`, `ExpandableTable` | `SortableTable` with tree rows covers both |
| `StackedCellBar`, a wait-mix bar in each Top Queries row | The selected query's charts and Query Detail's wait drilldown show the mix. A list of bars in many colours competes with the load chart above it |
| `SampleScatter` | The Slow Requests histogram and heatmap already plot durations and filter by drag |
| Datadog's snapshot list | The chart is the index (D8) |
| Datadog's vitals cards | Failures only, in the existing nudge (D11) |
| Plan Map view | D6 |
| A Calling services tab | A panel where Infrastructure Correlation sits (D10) |
| `Average / Max` load dropdown | Production shows average only, and Max adds a second meaning to the same chart |
| A `Blocking \| Waiting` switch | One switch per panel (C7); the waiting side is on the query's own page |
| AI buttons, Source code, Deployments | No data, out of scope |

## Where we deviate, in one place

From production:

| # | Deviation | Justified by |
|---|---|---|
| 1 | One tab row instead of a toggle plus pills (D1) | R20; the service page's model |
| 2 | Waits & Dimensions becomes the legend (D3) | R5, R6; the same data shown twice |
| 3 | Top Queries list shows five columns; I/O moves to Query Detail (D4) | ranking vs diagnosis; O6 |
| 4 | Query Detail is a tab with a picker (D1, D5) | the service Detail tab's model |
| 5 | Locks opens grouped by query (D7) | the incident question comes first |
| 6 | Active Queries can show any snapshot (D8) | R13 |
| 7 | Session fields in a drawer (D9) | R12 |
| 8 | KPIs, findings, calling services and slow executions added (D2, D10, D11, D5) | rule 6; the APM link |

From the demo:
- **The optional Δ line on `KpiCards`** (D2). Rule 6 calls for it.
- **Tree rows in `SortableTable`** (D6, D7). The only table structure the demo lacks.
- **Click-to-pick on a time chart** (D7, D8). The demo has drag-to-zoom and drag-to-filter, but no pick.
- **PostgreSQL calls on the service DB tab**, with a `PostgreSQL` option in its filter (O3). This is the one change to an existing screen's content; it is what lets the database and the services point at each other.

Everything else is a demo piece in a demo place.

---

## As built (2026-12-07): where the build differs from the decisions above

Each item is a decision's detail that changed once built. The reason follows each one.

- **D2.** The instance's scorecards (DB load, Calls / s, Avg query latency, Peak blocked sessions) were removed from Top Queries, Locks and Active Queries at the user's request on review (2026-12-07). The load panel now leads each of those tabs. Query Detail's and Metrics' own scorecards stay, and the fleet's Summary still carries the instance figures.
- **D4, D10 (review, 2026-12-07).** Top Queries is the load panel over production's table, at the user's request.
  - The table is `SortableTable` in a panel like Home's services and Infra's Summary.
  - It has production's first seven columns, in its order and with an ⓘ each: Query, Database, Query ID, % of load, Total time, Calls (over the range), Avg latency.
  - Production's last four columns (rows, blocks hit and read per call, temp blocks written) are left out. The split's charts, legend and Called by, and the Calling services panel, were removed.
  - Kept from the design: rows ranked by % of load (R1), system queries hidden behind the title's scope (R2), and the query id on one line (R3).
  - A row opens the query in Query Detail, which keeps its charts, callers and Called by panel. The service DB tab's PostgreSQL rows still link there.
- **D4, search (review, 2026-12-07).** The search is `TableQuerySearch`, the platform's table search (Home, Infra's Summary, Dashboards), with production's placeholder and dialect (`query:… AND database:…`, plus `query_id:` and `user:`), and matches highlighted.
  - Inside the split list it had drawn as a box inside a box, because that list's search row styles any input put there. For a moment it was replaced by the list's plain search. In the table's stacked panel head it draws as it does on Home.
- **D5, charts (review, 2026-12-07).** Query Detail's charts are production's six, in its order and its words, each with an ⓘ, at the user's request:
  1. Load (avg active executions)
  2. Calls per Minute
  3. Avg Latency
  4. Rows per Call
  5. Shared Blocks per Call, with the legend `hit_per_call` / `read_per_call`
  6. Sessions Running It, by Wait Type

  The sixth is the load drilldown frame as a half-width card, with production's legend beside the plot (search, each wait type's figure). It is stacked over the window's own buckets rather than production's 20-minute bars (R16). Single series are brand blue, not production's green (R4).

  The separate "Load by [Wait type ▾]" panel that preceded the grid was removed: the sixth chart is the same split. Slicing a query's load by wait event, user, application or client went with it. `CardChart` gained an optional `info` (the ⓘ after a title), and `DrilldownPlot` an optional `height`. The shared `valueAxisProps` now sizes an axis by the widest of its likely ticks, not its top alone. A top of `1` over ticks of `0.75` had clipped them to `.75` (Rows per Call); an axis widens only where a label had been cut.
- **D5, per-call scorecards (review, 2026-12-17).** Production's last four Top Queries columns, left out of the table on review, are four scorecards on Query Detail between the SQL and the load panel, at the user's request: Rows / call, Blocks hit / call, Blocks read / call (each an average per call), and Temp blocks written (over the range).
  - They are `KpiCardRow`, as Metrics' scorecards are, all neutral: none of the four has a threshold in `status.js`.
  - Each is compared with the previous period (`changeText`). A per-call figure is compared only when the query also ran then, and reads "—" when it did not run in this range.
  - A card whose figure held shows no line under it (2026-12-18, the user's call): the mock's per-call figures are fixed per query, so "No change vs previous period" sat under every card. A line appears only when the figure moved, or is new.
  - The figure is rounded (`fmtNum`, so 24,890 reads 25K); the card's tooltip gives it exact, with what it counts.
  - Rows per Call and Shared Blocks per Call are also charted below, over time; the cards give their averages for the range.
- **D5, load panel back (review, 2026-12-08).** The query's own "Load by [Wait type ▾]" panel is back between the SQL and the six charts, at the user's request. It splits the query's load (AAE) by wait type, wait event, user, application or client, with no vCPU line. It overlaps the first chart (the same total) and the sixth (the same wait-type split), and is kept for its slices and its larger plot.
- **D5, one query header (review, 2026-12-08).** The sticky Query strip over Query Detail was removed at the user's request, because it repeated the SQL the panel under it shows. Its picker moved into that panel's head as **Switch query ▾**, beside Copy.
  - It is the same `FilterSelect` (searchable, the application queries ranked by load), drawn as Copy's small bordered button through a new `display` prop that shows a fixed action in place of the value.
  - `GeneratedQuery` gained an `actions` slot for it.
  - What was lost: the query's name no longer rides along while the page scrolls. Switching scrolls the page back to the top, where the SQL is.
- **D1, tab order and default (review, 2026-12-18).** Metrics is the first tab again, and the tab an instance opens on, as production has it, at the user's request: `Metrics · Top Queries · Query Detail · Locks · Active Queries`. This reverses O8.
  - An instance's bare path (`…/<instance>`, and a fleet row) opens `…/metrics`. `…/insights` and its `dimensions` slug still open Top Queries; every other URL is as it was.
  - The breadcrumb names the tab after the instance on every tab but Metrics, the instance's own page now.
- **D8, columns (review, 2026-12-18; 2026-12-21).** Active Queries' table leads with the user's seven columns, in the user's order: `PID`, `Query`, `State`, `Blocked by`, `Database`, `User`, `Application`.
  - Production's other four, `Query age`, `Transaction age`, `Wait` and `Client`, left the table on 2026-12-18 and came back after the seven on 2026-12-21, at the user's request, in production's order. All eleven of production's columns are shown again.
  - Rows are longest running first. The idle-in-transaction warning (R9) is drawn in `Transaction age` again.
- **D7, one view (review, 2026-12-21).** Locks' panel is **Blocking Samples**, production's By snapshot alone, at the user's request. The `By query` view (Datadog's Blocking Overview) and the `By query | By snapshot` switch were removed.
  - The rows of By query were statements grouped over the range, not samples. Each snapshot's tree is a sample, as Datadog's Blocking Samples are.
  - Its columns lead with `PID`, then `Query` (moved from last), then production's others in its order: `Blocking`, `State`, `Wait`, `Lock mode`, `Locked table`, `Waiting`, `Transaction age`, `Application`.
  - `View its snapshots →` went with By query, and so did the `?view=` key: a link that carries it opens the same samples, and moving to a snapshot drops it.
  - The range-wide grouping (`pgBlockingForWindow`) still feeds the Locks tab's count and Query Detail's Blocking section, which shows it for one query.
- **D7, By query back (review, 2026-12-24).** The `By query` view is back at the user's request, as the second half of a switch in Blocking Samples' head: `By snapshot | By query`. It is the table the entry above removed: root blocking queries over the range, each folding open to the queries it held up, with `Tables`, `Max block time`, `Max wait`, `Occurrences`, `Last seen`, and Expand all and Collapse all.
  - The panel keeps the title Blocking Samples for both: By query groups the same samples by the query at their root, and `Occurrences` counts them.
  - `By snapshot` is the default now, where D7 had By query, so Locks still opens as it did. By query is `?view=by-query`; a `?view=by-snapshot` link opens the default. Picking a moment on the chart opens By snapshot, and the chart's snapshot marker is drawn only there.
  - `View its snapshots →` is back too, and is again the control that sets `?root=`. Query Detail's `Open in Locks` opens By query, the grouping its Blocking section narrows.
- **D7, D11, no nudge (review, 2026-12-22).** The worst root blocker's nudge over Blocking Samples was removed at the user's request. Locks is the load chart, then Blocking Samples.
  - What it said is still on the page: the chart's shading and its info line give where blocking happened and the most sessions blocked at once, and the picker opens on the most blocked snapshot, whose tree names the root blocker and how long its transaction has been open.
  - What was lost: the range-wide line (how many times this root blocked, its last time) and the `View snapshot` shortcut. That shortcut was then the only control that set `?root=`; By query's `View its snapshots →` sets it again (2026-12-24).
  - `Nudge` stays shared; Home's alerts use it.
- **D7, D8, snapshot picker (review, 2026-12-21).** The snapshot pickers on Locks › By snapshot and Active Queries are the Instance picker's field, at the user's request: `FilterSelect` with `is-endpoint`, outlined, reading `Snapshot: 15:07:20 · 3 blocked ▾`, the ‹ › buttons squared to its 30 px.
  - They had drawn as the bare filter pill, grey and label-less on Locks, which read as a disabled bar. Locks' separate "Snapshot" caption went, the label being inside the field now.
  - The field is one class, `pg-field`, which the Instance picker now draws through as well; only the widths differ.
- **D1, filters (review, 2026-12-07).** The instance strip's Database and User filters were removed at the user's request; the strip holds the Instance picker alone.
  - Neither filter is production's, and they applied unevenly across the tabs (Locks' grouping and Metrics ignored them).
  - The load chart's Database and User slices still show load by database and by role, and Top Queries' search still takes `database:` and `user:`.
- **D5, Blocking (review, 2026-12-07).** Query Detail has a small **Blocking** section under the plan, at the user's request. It is Locks' By query grouping narrowed to this one query, in a single `SortableTable`:
  - "Blocking" rows are the queries it held up; "Blocked by" rows are the root blockers that held it up.
  - Each row shows max wait, occurrences and last seen, and a row opens the other query.
  - The head links to Locks.
  - A query that never took part in a lock wait shows one muted line instead of an empty state, so the section stays small.
  - Opening another query (from a row, the picker or a link) scrolls the page back to the top. Kept at the old scroll, a click far down read as the table reshuffling, not as a new query.
- **D5, Samples (review, 2026-12-08).** Query Detail's Samples list is capped at about eight rows (8½, so the cut row says there is more), at the user's request. Its rows scroll inside the panel, under the panel head and the column header, which stay put.
  - The list draws its table rules cell by cell, because under `border-collapse` a stuck header's rules scroll away from it.
  - When the session drawer's ‹ › moves to a sample out of sight, the list scrolls to it; the page does not move.
- **D5, D11 (review, 2026-12-07).** Query Detail no longer shows the findings note or its four scorecards (Load, Calls / min, Avg latency, Rows / call), at the user's request. It reads as production's page: the query, the six charts, the plan, samples, slow executions and Called by.
  - The plan's own Seq Scan hint remains.
  - Locks kept its nudge about the worst blocker, until it too was removed (2026-12-22).
  - `KpiCardRow` was then used only by Metrics, and the query's comparison with the previous period went with the scorecards. The per-call scorecards brought both back (2026-12-17, below).
- **D4, hidden count (review, 2026-12-07).** The "N system queries hidden" line under the search was removed at the user's request. The title's scope (`Application queries ▾`) says which queries are listed, and `System queries` lists the rest.
- **D3, Total (review, 2026-12-07).** The load panel draws no dashed Total line and no Total row in its legend, at the user's request. In this panel the total is only the stack's own top (load adds up), so it repeated what the layers already draw. The service Detail tab's drilldown keeps its Total, which there is the caller's measured latency, not a sum.
- **D3.** Lock shading is drawn on the Locks tab only. On Top Queries a stretch shaded in a severity tint over the whole chart competed with the wait layers. Locks also opens with the Lock layer isolated.
- **D4.**
  - The split list's name cell clamps the SQL to two lines (`renderName`). On one line, the three lock UPDATEs read identically.
  - The Calls column is `Calls` with `/m` in the cell, because `Calls/min` did not fit the service list's 60 px column.
- **D5, panel 9.** Slow executions uses `RequestTraceSplit` (list and trace preview) without the histogram above it.
  - The Slow Requests panel's histogram is built on `requestLatency.js`'s endpoint model, which a query does not have.
  - The preview opens the trace `buildTrace` resolves for the id. For these ids it is a stand-in of the seeded traces' shape, not the request itself (Known gaps).
  - **A query no traced service runs (review, 2026-12-21)** had only a line saying so, which was most queries on the aurora instance (the lock chain, `customer-orders`, `reports`, `oltp`). At the user's request it lists the ten longest executions the server's samples caught instead, longest first, in Samples' columns (`Running for`, `Time`, `PID`, `Wait`, `Blocked by`, `Application`), under the line "From the database's samples: transfer runs this query without traces". A row opens the session drawer, as a Samples row does. A query with neither traces nor samples keeps the line.
- **D6.**
  - A node's attributes are listed under the table for the selected node (the costliest, until another is clicked), rather than as fold-out rows. Mixing key/value rows into the tree made the cost column unreadable.
  - JSON is shown in `GeneratedQuery` with Copy, so the drawer's JSON view was not extracted.
- **D7.**
  - Clicking on or near the shading opens By snapshot at the nearest deepest chain. A click more than 5 minutes from any chain does nothing.
  - With no snapshot named, By snapshot opens on production's first: the most blocked, the latest of those.
  - The nudge's `View snapshot` and a root's `View its snapshots →` both filter By snapshot to that root, shown as a removable chip. The nudge has since gone (2026-12-22).
- **D8.** A click on the chart picks the busiest snapshot inside the clicked bucket (`pgBusiestSnapshotIn`), not the nearest. A minute's midpoint (:30) falls after the pile-up has released at :26, so the nearest snapshot was nearly always empty in the episode. A reader clicks a spike to see what made it.
- **D9.**
  - The drawer renders through a portal into a host PostgresView keeps over its body (`pgDrawerHost`), so it stays put while the tables under it scroll.
  - A field's "add to search" opens Logs on the samples, filtered by that field.
- **D10.** On the service DB tab, the services' PostgreSQL rows are appended from `postgres.js`, not added to `dbEndpoints`. That shared list is calibrated and tested as a whole: its shares add to 100, and Errors builds trace ids from row order. A PostgreSQL row's Time % is its share of all the tab's time (rate × average). The shared rows keep their published shares, so the column now adds to a little over 100 on order-service and shipment-service.
- **D13.** The three PostgreSQL thresholds are `PG_THRESHOLDS`, beside `THRESHOLDS` rather than inside it, so the service badges' pinned thresholds stay exactly as tested.
- **Ledger.**
  - `DrilldownPanel` is `components/charts/DrilldownPlot.jsx`; the panel chrome around it is Query Insights' `PgLoadPanel`.
  - `KpiCards` became `components/shared/KpiCardRow.jsx`, with the service page's `KpiCards` building its cards and handing them over.
  - The split pieces are in `components/split/SplitParts.jsx`.
  - Tree rows went into `SortableTable` as `tree = { childrenOf, expanded, onToggle }`.

## Known gaps

- Slow executions' trace preview is a stand-in trace for the generated id (D5 above). Making a query's client spans decodable, as Slow Requests' ids are, is the fix.
- The chart pick has no keyboard path on the chart itself. ‹ › and the picker reach every snapshot.
- The `Max load` view, per-query latency percentiles, and sampled actual plans are not built (O5, O7 in PLAN.md's "Beyond production").
- The drilldown frame's red and green layer colours on the service Detail tab (D13) are untouched.

## Decisions taken to build (2026-12-07)

The user asked for the build to go ahead, with Claude taking each open decision. Every one below takes the recommendation and can be reversed. The same questions stay open under "Questions still open".

| # | Taken |
|---|---|
| O1 | Production's path dialect under `/infrastructure/postgresql/…` (D12) |
| O2 | One `ViewTabs` row (D1) |
| O3 | `order-service` and `shipment-service` gain PostgreSQL calls, shared with the mock; the DB tab's filter gains `PostgreSQL`; the mock stays off the shared incident |
| O4 | The resolvers and thresholds as proposed in D11 and D13 |
| O5 | Estimated plans only |
| O6 | No full-table view in this build |
| O7 | Backend-dependent parts built on mock data |
| O8 | Top Queries is the default tab (Metrics since review, 2026-12-18) |

## Questions still open

| # | Question | Recommendation |
|---|---|---|
| O1 | Adopt production's path dialect (D12), Infra's first URL state? | Yes |
| O2 | One tab row (D1) instead of production's toggle plus pills? | Yes |
| O3 | Today the services' DB tab has only MySQL (14 operations) and Redis (10) calls, and no PostgreSQL. Should some services (say `order-service` and `shipment-service`, leaving payment-service's MySQL incident alone) gain PostgreSQL calls that this mock shares? That adds rows and a `PostgreSQL` option to the DB tab's `All Database Calls ▾` filter, a visible service-page change. Without it, Calling services, Slow executions and J8 can only show the workload's `application_name`s, with no link to a service | Yes; keep the PostgreSQL mock off the shared incident, as MySQL is, so Home's story doesn't change |
| O4 | The resolvers and thresholds in D11 and D13 | Sign off as proposed |
| O5 | Estimated plans only (production)? | Yes; actual plans need `auto_explain` |
| O6 | A full-table view of Top Queries with production's eleven columns? | Not in the first build; add a `ViewToggle` if readers ask |
| O7 | Build the parts that need backend work on mock data now (By query grouping, Slow executions, Called by)? | Yes, behind PLAN.md's backend list |
| O8 | Default tab: Top Queries (D1) or production's Metrics? | Top Queries; Metrics since review (2026-12-18, As built) |
