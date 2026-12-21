# PostgreSQL Query Insights

PostgreSQL in Infrastructure: the fleet at `/infrastructure/postgresql`, and an instance's Query Insights at production's paths (`…/<instance>/insights`, `…/insights/top-queries/<query id>`, `…/insights/locks`, `…/insights/active-queries`, `…/metrics`). The page is `src/pages/PostgresView.jsx`, loaded apart from the main bundle. Its pieces are in `src/components/postgres/` and its data in `src/data/postgres.js`.

The full study and design are in `docs/query-insights/`:
- `reference/production.md`: production's screens and defects R1–R22.
- `reference/competitors.md`: AWS, GCP and Datadog, and C1–C7.
- `DESIGN.md`: decisions D1–D17, "As built", "Known gaps", and the open questions.
- `PLAN.md`: phases and status.

This note keeps only what is worth not re-deriving.

## It is the service page turned to face the database

Each frame is the demo's, in the same place:

| Query Insights | Built from |
|---|---|
| Instance strip, one tab row | the service page's frame (its Host/Version-style filters and KPI row left out on review; Metrics keeps its scorecards) |
| Load panel | the Detail tab's Latency Drilldown (`DrilldownPlot`) |
| Top Queries | production's table, its first seven columns, in `SortableTable` with `TableQuerySearch` (Home's and Infra's Summary's), under the load panel; a row opens Query Detail |
| Query Detail | the Detail tab's order |
| Session details | the Logs/Traces record drawer |
| Locks' worst-blocker note | Home's alert nudge (`Nudge`); removed on review (2026-12-22), as Query Detail's findings note was |
| Trees (plan, blocking) | `SortableTable` with `tree` |

Production's toggle plus pills became one `ViewTabs` row, and Waits & Dimensions became the load legend, which carries the same two numbers.

## One aggregation everywhere

Load is a call rate times a duration, summed per bucket. The legend, the KPI, Top Queries' `% of load` and the old Waits figures are all the window's average of that one series (production's legend and Waits table disagreed, R5). System queries (the collector's own, `rdsadmin`, extension setup) are never load (R22) and are hidden from Top Queries by default (R2).

## The lock pile-up has its own episode, off the shared incident

From 50 to 8 minutes before now, once a minute, in production's shape: a holder idles in its transaction; transfer waits on it; audit and payout wait on transfer. One minute in five, transfer holds the row itself, so By query has two roots. Home's story stays payment-service's. A wider window dilutes the episode, as `time-range-windowing.md` says it should.

## The chart is the index of snapshots

Snapshots are every 10 s, one `pg_stat_activity` reading each. A click on the load chart (`useTimeFocus`'s `onPick`, a click below the drag slop; drag still zooms) picks the busiest snapshot in the clicked bucket. On Locks it picks the deepest chain near the click. ‹ › and the picker step through the rest.

## The services point at it, and it at them

`order-service` and `shipment-service` run queries on `aurora-pg-insights` (`commerce`).
- **Called by** on Query Detail lists them, with the untraced applications by `application_name`.
- **Slow executions** lists the client spans.
- On their DB tab, the PostgreSQL rows are appended from `postgres.js`, not added to `dbEndpoints`, whose shares and row order other modules depend on. A selected row offers `Open in Query Insights`.
- payment-service's DB tab is unchanged.

## Severity

`statusForDbLoad`, `statusForBlocked` and `statusForIdleTxn` read `PG_THRESHOLDS`, kept apart from the service badges' pinned `THRESHOLDS`. Wait types take `WAIT_COLORS`, which hold no status hue. Plan cost is a neutral bar.

## Tests

- `src/data/postgres.test.js`: the hour's shape, one aggregation, the tree, snapshots, the episode, the services' side.
- `src/pages/PostgresView.test.js`: every tab of both instances over four windows, no status hue in a series, R1/R2/R7/R8/R11 and the formatters.
- `src/components/shared/sortableTableTree.test.js`: flat tables byte-identical, plus tree mode.
- `src/utils/sql/sql.test.js`: the tokenizer and formatter.
