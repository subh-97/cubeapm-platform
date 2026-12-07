# Query Insights: build plan

The phases that deliver [DESIGN.md](DESIGN.md). The design comes first: where this file and the design disagree, the design wins.

**Status: P0–P7 built on branch `query-insights` (2026-12-07), not committed.** O1–O8 were taken as recommended (DESIGN.md, "Decisions taken to build") and stay open for the user ("Questions still open"). Where the build differs from a decision, DESIGN.md's "As built" says so; its "Known gaps" lists what is left.

## How to work on this

- **Read the decision before the phase.** Each phase names the D-numbers it delivers.
- **Extractions come first and change nothing on screen.** P1 moves service-page pieces into `components/`. The service page's Detail and DB tabs must look and behave exactly as before. Compare before-and-after screenshots at 1440 × 900 and run the existing tests, before any Query Insights screen uses the pieces.
- **Every screen draws from `data/postgres.js` through `perWindow`,** so Expand and Compare work from the first commit.
- **No status hex in a series.** Every chart test asserts it, as `InfraView.test.js` does.
- **One branch per phase, a PR per phase,** never to `main` (CLAUDE.md working agreement).

## Journeys, and the phase that delivers each

| # | Journey | Path through the screens | Phase |
|---|---|---|---|
| J1 | **Which instance needs me?** | Infra › PostgreSQL › Summary, sorted by load per vCPU › an instance | P2 |
| J2 | **Is it saturated, and on what?** | Instance › KPI row › DB load by wait type, against the vCPU line | P3 |
| J3 | **Which queries spend the time?** | Top Queries › pick the top row › its charts and Called by | P3 |
| J4 | **Why is this query slow?** | Open in Query Detail › findings › wait drilldown › plan › Highest cost node | P4 |
| J5 | **Who pays for it?** | Query Detail › Slow executions › a trace; Called by › a service's DB tab | P4, P7 |
| J6 | **Who keeps blocking?** | Locks (count on the tab) › By query › root › View its snapshots › chain › session drawer | P5 |
| J7 | **What was running at 16:20?** | Active Queries › click 16:20 on the chart › sessions › drawer › Open in Query Detail | P6 |
| J8 | **From a slow service to its database** | Service › DB tab › a Postgres call › Open in Query Insights › Query Detail | P7 |

## Phases at a glance

| Phase | Delivers | Design | Depends on |
|---|---|---|---|
| P0 | Study and direction | all | — |
| P1 | Foundations: data, extractions, palette, SQL tokenizer, resolvers | D2–D4, D11, D13, D15 | O3, O4 |
| P2 | The source, the fleet page, the instance frame, the URL, Metrics | D1, D12, D14 | O1, O2, O8 |
| P3 | Top Queries | D3, D4, D10 | P1, P2 |
| P4 | Query Detail | D5, D6, D9, D11 | P3 |
| P5 | Locks | D7, D9 | P3 (tree rows from P4) |
| P6 | Active Queries | D8, D9 | P5 (pick, picker) |
| P7 | Weave and harden | D16, D17, J8 | all |

## P0: Study and direction  ✅

- ✅ Production studied ([reference/production.md](reference/production.md)).
- ✅ AWS, GCP and Datadog studied ([reference/competitors.md](reference/competitors.md)).
- ✅ The demo's own patterns studied: the service page's DB and Detail tabs, Infra Host and MySQL, the Traces drawer, the Home nudge, and Alerts' folding rows.
- ✅ Design drafted ([DESIGN.md](DESIGN.md)).
- ✅ O1–O8 taken as recommended, on the user's instruction to build; the questions stay open.

## P1: Foundations  ✅

**Must not change** anything a reader sees on the service page, apart from the PostgreSQL rows O3 adds to the DB tab.

**Data**
- `src/data/postgres.js`, built as in D15.
- Tests:
  - Last 1 hour reproduces the pinned figures.
  - Every wait split sums to the query's load.
  - Lock pile-ups appear every 60 s with production's tree shape.
  - System queries are flagged.
  - Every PostgreSQL call O3 adds to `services.js` (`dbEndpoints`, `dbEndpointCallers`) exists here with the same normalised text.
- With O3 agreed, `services.js` gains those PostgreSQL calls, and the DB tab's filter gains a `PostgreSQL` option. This is the one intended service-page change in P1: screenshot it separately, and confirm payment-service (the incident) is unchanged.

**Extractions** (moved, not changed)
- `KpiCards` → `components/shared/KpiCards.jsx`
- `LatencyDrilldown` / `LatencyDrilldownPlot` → `components/charts/DrilldownPanel.jsx`
- `SplitEndpointList`, `SplitChartCard`, `SplitChartLegend`, `EndpointBreakdownRows`, `MultiLineChart` → `components/split/`
- `home-nudge` → `components/shared/Nudge.jsx`
- `LogRecordDrawer`'s JSON lines → `components/shared/JsonView.jsx`

**Extensions** (new optional props, defaults keep today's behaviour)
- `KpiCards`: `change`.
- `DrilldownPanel`: `titleControl`, `ceiling`, `intervals`, `marker`, `onPick`.
- `SplitEndpointList` / `EndpointBreakdownRows`: `columns`, a search slot, a row chip.

**New**
- `WAIT_COLORS` in `utils/chartPalette.js`, with a test that it holds no status hue.
- `utils/sql/tokenizeSql.js` and `utils/sql/formatSql.js`, with tests covering normalised placeholders (`?`, `$1`), quoted identifiers, comments, and `count ( * )` spacing collapsed.
- `statusForDbLoad`, `statusForBlocked` and `statusForIdleTxn` in `status.js`, with threshold tests (O4).

**Check:** before/after screenshots of the service Detail and DB tabs are identical, and every existing test passes.

## P2: The source, the fleet and the instance frame  ✅

- **Turn on** `postgres` in `INFRA_SOURCES`.
- **Fleet page** (D14): three `InfraCard`s and the Summary, sorted by severity.
- **Instance page** (D1):
  - breadcrumbs;
  - the instance strip (its Database and User filters later removed on review);
  - `ViewTabs`, with the Locks count;
  - the KPI row.
- **URL** (D12): `parseRoute` and `routeUrl` learn `/infrastructure/postgresql/…`, including production's `dimensions` slug. Round-trip tests sit beside the existing route tests.
- **Metrics tab:** `InfraCard`s in `.infra-card-grid` for connections, transactions, cache hit %, rows fetched vs returned, deadlocks, temp bytes, replication lag, oldest transaction age and dead tuples. Most of these are the engine metrics the comparison doc lists for AWS and GCP.

## P3: Top Queries  ✅

- **The load panel** (D3): the slice dropdown, the legend with AAS and %, isolate, the vCPU ceiling, and Expand and Compare.
- **The split** (D4):
  - the title filter (application / all / system);
  - `TableQuerySearch` with `query`, `database` and `query_id`;
  - five columns, sorted by `% of load`;
  - the three charts;
  - Called by on selection;
  - `Open in Query Detail →`.
- **The Calling services panel** (D10).
- **Tests:**
  - the default sort is by load;
  - system queries are hidden by default and their count is shown;
  - legend figures equal the window's averages;
  - selecting a query swaps the charts and shows Called by;
  - Compare draws the earlier window.

## P4: Query Detail  ✅

- **Panels 1–10 of D5,** in order.
- **The tree rows extension to `SortableTable`,** built here for the plan (D6): children, fold, depth guides, and treegrid keys.
- **The plan:**
  - `Tree | JSON`;
  - a plan picker when there are two or more plans;
  - `Highest cost`;
  - the Seq Scan hint;
  - Copy.
- **Findings** (D11) via `Nudge`.
- **Samples** with `Search in Logs`.
- **Slow executions** through `SlowRequestsPanel`.
- **The session drawer** (D9), first used from Samples.
- **Tests:**
  - the picker opens on the top query;
  - findings appear only when their thresholds are crossed;
  - the costliest node is marked;
  - the tree folds from the keyboard;
  - `Search in Logs` carries no `env` filter.

## P5: Locks  ✅

- **The `onPick` extension to `useTimeFocus`,** with drag-to-zoom unchanged (its tests must still pass).
- **On the load panel:** Lock isolated, blocking shaded, the snapshot marker, and clicking a shaded interval picks its worst snapshot.
- **The findings nudge** for the worst root blocker.
- **`By query`:**
  - the tree `SortableTable`;
  - `Max block time` as the default sort;
  - `View its snapshots →`.
- **`By snapshot`:**
  - production's picker, with ‹ ›;
  - production's tree, with R7–R11 fixed;
  - the `Root blocker` chip;
  - the drawer.
- **Tests:**
  - the Locks count matches the number of root queries;
  - the snapshot picker orders by blocked sessions;
  - `1 direct · 3 total` adds up;
  - every time renders in local time;
  - a chart click selects the nearest snapshot and leaves the range alone.

## P6: Active Queries  ✅

- **Chart pick, ‹ ›, and the shared picker** with `Only with blocking`.
- **The context line.**
- **Production's table,** longest running first, top 50.
- **`Blocked by` links** to Locks › By snapshot.
- **The drawer.**
- **Tests:**
  - the latest snapshot is chosen by default;
  - the context line's counts match the table;
  - a `Blocked by` link lands on the same moment in Locks.

## P7: Weave and harden  ✅

- **J8:** the service DB tab's Postgres rows gain `Open in Query Insights` (a row action beside the existing selection). This is the only change to a service-page screen, and it needs its own screenshot check.
- **States** from D16 on every panel.
- **A keyboard pass** (D17).
- **`docs/decisions/query-insights.md`** written as the decisions actually landed, with its line in CLAUDE.md's Design decisions list.

## Needs from the backend

1. Per-query wait split (samples grouped by `query_id` and wait type): the wait drilldown in Query Detail, the Query slice, and the lock-contention finding.
2. Blocking grouped by query over a range (root and waiter pairs, occurrences, max block and wait), and a list of blocking chains: Locks › By query.
3. A snapshot index (time, session count, blocked count): the picker and the shading.
4. A system-query flag: the Top Queries filter.
5. Instance facts (vCPUs, version, class, `max_connections`): the ceiling and the KPI units.
6. `xact_start` and `state_change` on every session sample: R9 and the idle-in-transaction finding.
7. Plan history per query (plan hash, first and last seen): the plan picker.
8. Normalised `db.statement` on client spans matched to `query_id`: Slow executions, Called by, Calling services, J8.
9. The CPU/IO overcount (R22), fixed in the collector before the load chart can be trusted.

## Risks

- **The extractions touch the service page,** the most-used screen. Mitigation: P1 ships alone, with screenshot comparisons.
- **Tree rows in `SortableTable`** could complicate a component used on five pages. Mitigation: tree mode is opt-in through a prop, and flat tables take the same code path as today.
- **Click-to-pick** could collide with drag-to-zoom. Mitigation: it fires only on a click below the existing slop, and the zoom tests must pass unchanged.
- **Mock data drift:** Calling services and J8 depend on postgres.js and services.js agreeing. Mitigation: P1's cross-module test.

## Beyond production: held for later

- Per-query latency percentiles (`P50 | P95 | P99 | Max`), once backend data exists.
- A full-table view of Top Queries (O6).
- Sampled actual plans (`auto_explain`) behind the `Tree | JSON` switch.
- The Datadog Map view, if real plans grow large.
- Alert templates for PostgreSQL (load per vCPU, blocked sessions, idle in transaction), reusing the three new resolvers.

## Status

| Phase | State | Where |
|---|---|---|
| P1 | ✅ Data, extractions (drilldown, KPI row, split, nudge), tree rows, click-to-pick, SQL tokenizer and formatter, wait colours, PG thresholds | `data/postgres.js`, `components/charts/DrilldownPlot.jsx`, `components/shared/KpiCardRow.jsx`, `components/split/SplitParts.jsx`, `components/shared/Nudge.jsx`, `components/shared/SortableTable.jsx`, `components/charts/useTimeFocus.jsx`, `utils/sql/`, `utils/chartPalette.js`, `utils/status.js` |
| P2 | ✅ Source on, fleet page, instance frame, production's paths, Metrics | `pages/PostgresView.jsx`, `utils/route.js`, `App.jsx`, `pages/InfraView.jsx` |
| P3 | ✅ Top Queries: load panel and production's table (first seven columns, its search); scorecards, the split's charts and callers, and Calling services removed on review | `components/postgres/PgLoadPanel.jsx`, `PgTopQueries.jsx`, `PgCallingServices.jsx` |
| P4 | ✅ Query Detail: SQL, findings, KPIs, wait drilldown, charts, plan tree, samples, slow executions, Called by | `PgQueryDetail.jsx`, `PgPlan.jsx`, `PgSessionDrawer.jsx` |
| P5 | ✅ Locks: shading, isolated Lock, nudge, By query, By snapshot, drawer | `PgLocks.jsx` |
| P6 | ✅ Active Queries: chart pick (busiest snapshot), picker, context line, sessions, drawer | `PgActiveQueries.jsx` |
| P7 | ✅ J8 (service DB tab → Query Detail), states, tests, docs | `pages/ServiceOverview.jsx` DbTab, `data/postgres.test.js`, `pages/PostgresView.test.js`, `docs/decisions/query-insights.md` |

Checks run: the full suite (139 test files) passes, and `eslint .` reports no errors and no warnings in new code. The service Detail and DB tabs were compared on screen at 1440 × 900 before and after the extractions. Every tab was exercised in the browser.
