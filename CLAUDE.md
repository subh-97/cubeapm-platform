# CubeAPM Platform — Claude Code Context

## What this is
CubeAPM is an open-source application performance monitoring (APM) platform. This repo is the **redesigned frontend** — a ground-up rebuild of the UI layer, keeping the same backend/API. The redesign was driven by a comprehensive UX teardown of both CubeAPM and New Relic, and a detailed benchmark analysis.

## Tech stack
- **Vite + React 18 + Tailwind CSS 3**
- **React Router 6** for client-side routing
- **Recharts** for time series charts (install with `npm install`)
- **Lucide React** for icons (24x24, stroke-based, always paired with text labels)
- **clsx** for conditional classnames
- Path alias: `@/` → `src/`

## Getting started
```bash
npm install
npm run dev   # runs on localhost:3000
```

## Architecture

### App shell
`AppShell.jsx` is a flex row: fixed-width sidebar + flex-1 main area. Main has a transparent header on the canvas gutter, and one large surface card (`bg-card`, `rounded-card`) that everything lives inside. This "one floating card" pattern is the core layout — don't introduce a second card-on-canvas pattern.

### Routing
All routes are children of `<AppShell />` via `<Outlet />`:
- `/` → HomePage (services dashboard)
- `/traces` → TracesPage
- `/mobile-traces` → Mobile Traces (sidebar "MTraces"): the Traces explorer over the mobile dataset (`MOBILE_TRACES_SOURCE`); a request's trace opens at `/trace/<id>?datasource=mobile`
- `/logs` → LogsPage  
- `/metrics` → MetricsPage
- `/alerts` → AlertsView: Rules, Insights, Receiver groups, Mute schedules and Notifications, under production's `?tab=` values; `/alerts/:id` → AlertRuleView, a rule's page; `/alerts/new` and `/alerts/:id/edit` → AlertEditorView, the editor; `/alerts/templates` → AlertTemplatesView, Browse Templates (the template catalogue in two layers, Domain and Sub-domain). The four load apart from the main bundle (`docs/decisions/alerts-page.md`)
- `/dashboards` → DashboardsView, the list; `/dashboards/:id` → DashboardView; `/dashboards/new` and `/dashboards/:id/edit` → DashboardEditorView, the builder, whose panel editor is `?panel=`. The three load apart from the main bundle (`docs/decisions/dashboards.md`)
- `/infrastructure/postgresql` → PostgreSQL's fleet; `/infrastructure/postgresql/<instance>/insights` (with production's `top-queries/<id>`, `locks`, `dimensions` slugs, plus `active-queries`) and `…/metrics` → an instance's Query Insights, `PostgresView`, loaded apart from the main bundle (`docs/decisions/query-insights.md`)
- `/infrastructure?tab=kafka` (`section=<cluster>`, `section2=<topic>`) and `/infrastructure?tab=nginx` (`section=<host>`) → Kafka and Nginx inside `InfraView`, in production's query keys (`docs/decisions/infra-charts.md`). With PostgreSQL and the message queues below, the only sources that keep their place in the address
- `/infrastructure?tab=queues` → Queues, every message system side by side; `tab=rabbitmq`, `tab=aws-amq` and `tab=aws-msk` (`section=<cluster or broker>`, `section2=<queue or topic>`) → RabbitMQ, Amazon MQ and Amazon MSK, one config-driven view (`docs/infra/DESIGN-queues.md`)
- `/browser?tab=session-replay` → Browser's Session Replay: the recorded sessions, `replay=journey` for where visitors drop off, `session=<id>` for the player (`at` the second it is paused on, `trace=1` the backend trace beside it). Loads apart from the main bundle (`docs/decisions/session-replay.md`)
- `/traces/sampling` → SamplingView, Smart sampling: which traces were kept and why, reached from the Traces page's bar (`service`, `drawer=settings`). Loads apart from the main bundle (`docs/decisions/smart-sampling.md`)
- `/synthetic` → MonitorsView (sidebar "Monitors"), the uptime monitors; `/synthetic/:id` → MonitorView, one monitor, with its locations and, for a browser script, its runs (`run`, `step`); `/synthetic/new` and `/synthetic/:id/edit` → MonitorEditorView, the form. The three load apart from the main bundle (`docs/decisions/monitors-page.md`)
- `/profiles` → ProfilesView, the captures in the Traces explorer; `/profiles/:id` → ProfileView (flame graph, top functions, sandwich); `/profiles/diff` → ProfileDiffView, two compared. The three load apart from the main bundle (`docs/decisions/profiles-page.md`)
- `/mobile` → MobileView: what the phones running the app saw, in production's eight tabs and `?tab=` values; `crash_location` and `anr_description` open one crash's or one ANR's page. Loads apart from the main bundle (`docs/decisions/mobile-page.md`)
- `/slo` → SloView: Latency, Error and Downtime against each endpoint's target, for all services or one (`?service=`), with the SLO drawer (`?endpoint=`) and Default targets (`?drawer=targets`). Loads apart from the main bundle (`docs/decisions/slo-page.md`)
- `/settings` → SettingsPage

The sidebar starts with Home, then follows the production app's list: APM & Services (a service's APM page), Logs, Infrastructure, Browser, Traces, MTraces, Profiles, Errors, Mobile, Dashboard, Explore, SLO, Alerts, Monitors, Investigation. Investigation, the only item not built yet, is stubbed with `opacity-.42` and no click handler.

### Data layer
Mock data in `src/data/`, generated as a function of the selected time range rather than stored flat. `src/utils/timeRange.js` models the range (`{kind:'preset'}` or `{kind:'absolute'}`, owned by `App`); `src/data/timeWindow.js` turns it into a window and samples one shared incident profile for every series, aggregate and level mix. Last 1 hour reproduces the published figures exactly; wider ranges dilute the incident, and p90 falls off a cliff where a mean would fade. See `docs/decisions/time-range-windowing.md`. Every service has RED metrics (Rate, Error, Duration) computed through status resolution functions. `src/data/endpoints.js` is the one list of which endpoints each service answers; the Detail tab, SLO, Profiles and Mobile's backend names all read it. Replace with real API calls when integrating with the CubeAPM backend.

## Design system — non-negotiable rules

### 1. Status colors are NEVER hardcoded
Every status dot, badge, KPI value, health block, and graph node resolves color through `statusForLatency()`, `statusForErrorRate()`, or `worstStatus()` in `src/utils/status.js`, or through the function that file has for the subject: `statusForMonitor()`, `statusForBudgetSpent()` (`SLO_THRESHOLDS`), and `statusForCrashRate()`, `statusForAnrRate()` and `statusForMobileHttpErrors()` (`MOBILE_THRESHOLDS`). Never write a raw hex for a status color — always go through the status functions.

### 2. Status colors must NEVER appear in chart series palettes
A line's color in a multi-series chart identifies *which thing it is*, not *how severe it is*. Use the chart palette (blues, purples, teals) for series identity. Red/amber/green are reserved exclusively for severity.

### 3. Services sort by severity, not alphabetically
The Home page service list and any service selector must sort critical → warning → healthy. Alphabetical sorting was the #1 UX finding — it buries incidents.

### 4. No icon-only controls without labels
Every icon-bearing interactive element must have a visible text label or `title`/`aria-label`. The current CubeAPM has 14 unlabeled sidebar icons — this was the #2 UX finding.

### 5. Auto-load data, never "click Search to see anything"
Logs and Traces pages must auto-run the default query on mount. The current CubeAPM shows a blank screen with a Search button — this is the #3 UX finding.

### 6. Comparison context on every metric
"612ms" alone is meaningless. Always show the delta vs. previous period where the data supports it. This is the "smarter, not prettier" principle.

## Color tokens (dark mode — the only mode built so far)

### Surfaces
| Token | Hex | Tailwind class |
|---|---|---|
| Canvas (gutter) | `#151820` | `bg-canvas` |
| Card (surface) | `#080B11` | `bg-card` |
| Panel | `#171C28` | `bg-panel` |
| Panel hover | `#1B2130` | `bg-panel-2` |
| Raised (popovers) | `#1E2431` | `bg-raised` |

Note: canvas is MID-TONE, card is DARKER — intentionally inverted for floating-card effect.

### Borders
| Subtle | `#232B3B` | `border-border-subtle` |
| Panel | `#2A3346` | `border-border-panel` |  
| Strong | `#39445C` | `border-border-strong` |

### Text
| Primary | `#F1F3F9` | `text-text-primary` |
| Secondary | `#9CA6BF` | `text-text-secondary` |
| Muted | `#616C86` | `text-text-muted` |

### Brand
| Brand | `#3B82F6` | `text-brand` / `bg-brand` |
| Brand muted | `#182A4E` | `bg-brand-muted` |

### Semantic status
| Healthy | `#22C55E` | `.status-healthy` / `bg-status-healthy` |
| Warning | `#F59E0B` | `.status-warning` / `bg-status-warning` |
| Critical | `#EF4444` | `.status-critical` / `bg-status-critical` |
| Info | `#60A5FA` | `.status-info` / `bg-status-info` |

## Typography
- **UI text:** Inter, 13px/1.45 body default
- **Numerals/code:** JetBrains Mono — trace IDs, table numerics
- **Scorecard figures:** the app's sans (Rubik), weight 600, through `ScoreFigure` — never mono; 30px, or sized to the card on a dashboard scorecard
- `font-variant-numeric: tabular-nums` set globally

## Component patterns

### Shared components (in `src/components/shared/`)
- **Panel** — card with header row, used for every data section
- **DataTable** — sortable, right-aligned numerics, status-colored cells
- **TabBar** — compact pill tabs, one pattern everywhere
- **FilterChips** — capsules that narrow one list to one kind (All, then each with its mark and count); a radio group, not tabs. Used by SLO's state filter
- **SortableTable** — the table every list of figures is built from: columns that sort, bars, a tree of rows (`tree`, whose `sortChildren` sorts inside each group too). A file of the same rows takes its order from `sortedBy` and `sortAfter` in `src/hooks/useSortedRows.js`; a header of your own takes its arrow from `SortArrow`
- **CellLines** — two lines in one table cell: the figure, and under it what gives it meaning
- **SearchCount** — a table search's "12 of 64 hosts", under its field, only while something is searched
- **HealthStrip** (dragged through `src/hooks/useStripFocus.js`) — one span of time as blocks coloured by status: Home's health history and a monitor's checks. A `quiet` block is drawn at half strength
- **ScopeBar** — the one line that says what a page is narrowed to, with Clear
- **FlameGraph** — a profile's frames, drawn upwards; the profile page and the comparison give it their colours and words
- **AppLink** — a real link that opens in place on a plain click and in a new tab on Cmd-click. The test under it is `isPlainClick` (`src/utils/plainClick.js`); don't write another
- **useLeaveGuard** (`src/hooks/`, with `alerts/shared/LeaveDialog`) — asks before a changed form is left, by any route including the browser's Back. Navigate after a save through its `finish`, or the entry it added stays behind
- **useKeepFocus** (`src/hooks/`) — when a press removes the control that was pressed, puts focus on the element you name (the open tab) rather than letting it fall to the top of the page. Once a page
- **useRevealRows** (`src/hooks/`) — every table outside Logs and Traces draws its first 20 rows, then 20 more as its end scrolls near; give it the rows after search, filter and sort, and the selected row's index so that row is always drawn
- **ScoreFigure** — every scorecard's number (Service KPI cards, the alert rule page, Browser summaries, the Logs/Traces single stat, Kubernetes stat cards, Alerts Insights, the dashboard scorecard): Rubik 30px / 600 on one line, a 13px grey unit, shrinking to fit a narrow card. The dashboard scorecard's figure instead follows its card's width and height (it is resizable) Always in primary text: a card says severity with its chip, label or hover text, never the number's colour
- **KpiCard** — label + status chip + value (`ScoreFigure`) + sparkline + threshold
- **shop/** — the recorded storefront a session replay and a scripted monitor both draw: `ShopScreen` (one page in one state), `ScaledStage`, `BrowserFrame`, and `targetsOf`, which says where each button and field is without measuring the page. Its colours are its own and do not follow the app's theme
- **StatusDot** / **StatusBadge** — always resolve through status utils
- **IncidentBanner** — left-border severity accent, surfaces root cause prominently
- **EmptyState** — icon + title + description + action

### Layout components (in `src/components/layout/`)
- **AppShell** — flex row layout wrapper
- **Sidebar** — grouped nav (Workspace/Analyze), collapse/expand
- **Header** — page title, search, time range, controls
- **Logo** — inline SVG brand assets (icon + wordmark)

## Key research findings driving this design
1. Current CubeAPM sorts services alphabetically → incidents get buried
2. All KPI cards render the same green → no severity signal
3. 14 sidebar icons with no text labels → high cognitive load
4. Logs/Traces show blank screen until user clicks Search → data exists but isn't surfaced
5. No incident banner → root cause is hidden in nested views
6. Infrastructure Correlation is CubeAPM's most unique feature but rendered as a generic table
7. No comparison context on metrics → "612ms" means nothing without "↑4.4× vs last hour"

## Files NOT to edit without understanding context
- `src/utils/status.js` — status resolution logic, load-bearing for the entire UI
- `tailwind.config.js` — all design tokens live here, matched to the style guide
- `src/data/` — mock data, intentionally includes one critical service (payment-service) to demonstrate severity-driven sorting and incident banners
- `src/data/timeWindow.js` — the incident profile and window aggregation every other data module is calibrated against
- `src/data/endpoints.js` — the endpoint catalogue and its traffic, latency and error profiles; the Detail tab, the SLO budgets and the burn-rate alert rules are all counted from it

## Reference docs (in `docs/reference/`)
- `docs/reference/CubeAPM_Style_Guide.md` — full token reference
- `docs/reference/CubeAPM_vs_NewRelic_UX_Benchmark.md` — competitive analysis driving the redesign
- `docs/reference/CubeAPM_UX_Review_and_Recommendations.md` — complete UX findings
- `docs/reference/CubeAPM_Artifact_Design_Critique.md` — internal design review of the prototype

## Design decisions (in `docs/decisions/`)
Decisions worth not re-deriving. Read the relevant one before reworking that area.
- `docs/decisions/facet-interaction-datadog.md` — split-row facet control; facet admission tests value shape, not a cardinality ratio
- `docs/decisions/query-builder-phase8.md` — what has shipped on the Logs query builder, and the one piece that hasn't (URL state sync)
- `docs/decisions/time-range-windowing.md` — how the time range drives the data: one incident profile, the one-hour calibration, and why a percentile behaves differently from a mean as the window widens
- `docs/decisions/errors-page.md` — the `/errors` page: filter series then group, the errors variant of the query builder, the URL dialects it reads, and how it hands off to Traces and the service page
- `docs/decisions/mobile-traces-page.md` — the `/mobile-traces` page: one explorer driven by a dataset `source`, the session-built mobile data and its decodable trace ids, severity bands for HTTP codes, the one-span mobile trace view, and every difference from production
- `docs/decisions/browser-page.md` — the `/browser` (RUM) page: the original's URL dialect as its only state, the service page's frame and panels reused, synced legend isolation, vitals bands, the source-map-gated exception modal, and the trace's way back to Browser
- `docs/decisions/infra-charts.md` — every Infrastructure chart is a service-page chart (`LegendLineChart` for fleets, `CardChart` — the Runtime card — for the rest, the Latency Drilldown frame for a host's CPU and memory), no status hues on series, and what each choice cost; and Kafka and Nginx (lag first, stacked breakdowns, a Kafka model played out minute by minute, the earlier figure on hover), whose design is `docs/infra/DESIGN-kafka-nginx.md`
- `docs/decisions/alerts-page.md` — the Alerts module (`/alerts`, a rule's page, the editor, Browse Templates): production's URL dialect, a store of the viewer's edits over a seed rebuilt each load, one evaluator behind the history, the preview and the charts, every entry point's payload, keyboard and focus, and every difference from production
- `docs/decisions/slow-requests-latency.md` — the Detail tab's Slow Requests: one endpoint's requests modelled minute by minute, a latency Histogram | Heatmap whose drag filters the list (and does not zoom), "slow" as the window's slowest tenth and why it parts from the p90 card at an hour, decodable request trace ids, View in Traces landing on the panel's rows, the duration comparisons it needed, and every difference from production
- `docs/decisions/chart-compare-expand.md` — every chart card's corner (Expand, then the ⋮ with Compare): the view a card hands `ChartActions`, the frame the modal sets on every chart inside it, `shiftWindow`'s bucket-for-bucket earlier window, what production's Compare does that we copy, and Expand alone (`ChartExpandButton`) for the Logs, Traces and Errors graphs and an error group's chart
- `docs/decisions/traces-drawer-waterfall.md` — the Traces record drawer: a fixed 560px width, and its Waterfall tab (the span's trace read from the rows on screen, the Slow Requests preview reused, the error summary, why there is no slow-request summary, and the trace-page gap off Last 1 hour)
- `docs/decisions/dashboards.md` — the Dashboards module (list, dashboard, builder, panel editor): production's schema and grid kept, queries through Explore's engine, the eight panel types, and every difference from production; the study is `docs/dashboards/reference/Dashboards_Production_Study.pdf`
- `docs/decisions/query-insights.md` — PostgreSQL Query Insights: the service page turned to face the database (its frames reused in place), one load aggregation everywhere, the lock episode off the shared incident, the chart as the index of snapshots, the services' PostgreSQL calls appended to their DB tab, and `PG_THRESHOLDS`; the study, design and plan are `docs/query-insights/`
- `docs/decisions/monitors-page.md` — the Monitors pages (`/synthetic`): one state function on whole minutes behind the list, the page, the alert rules and Explore, Unhealthy as amber and Down as red, the alert button as a claim, locations and browser scripts (ours, not production's), and every difference from production; the study and design are `docs/monitors/`
- `docs/decisions/profiles-page.md` — the Profiles pages: the trace explorer given a third source, every figure taken from another page's, the flame graph's colours, trace scope, the comparison, and every difference from production; the study and design are `docs/profiles/`
- `docs/decisions/mobile-page.md` — the `/mobile` page: one population of sessions behind every tab, Mobile Traces' volume as its volume, the three judged rates, why phones and services disagree, links that always land on rows, and every difference from production; the study and design are `docs/mobile/`
- `docs/decisions/slo-page.md` — the SLO page and the Detail tab's Service level objectives: one tally behind the table, the budget charts and the burn-rate rules, the verdict on the 28-day budget, the address, both drawers, and every difference from production; the study and design are `docs/slo/`
- `docs/decisions/service-detail-endpoint.md` — the Detail tab describes the endpoint in its heading: cards and charts sample one profile, one table of calls (`src/data/serviceCalls.js`) behind the drilldown, Hits per request and the traces, payment-service left as published, and the tabs that still show payment-service's data
- `docs/decisions/session-replay.md` — Browser's Session Replay: one set of sessions behind the list, the journey and the player, each worked out from its id and tied to one real browser trace; what is production's, and that the journey, the Privacy tab and the trace panel are ours
- `docs/decisions/smart-sampling.md` — Smart sampling: production's two settings given a screen it does not have, and why its counts are the SLO page's requests and the Errors page's failures
- `docs/infra/DESIGN-queues.md` — RabbitMQ, Amazon MQ and Amazon MSK beside Kafka: production's panels, the books each queue keeps minute by minute, and the Queues page, which is ours
- `docs/alerts/` — the Alerts study and its working papers: `reference/production.md` (what production does: every screen, string and URL key, 19 journeys, defects R1–R47), `DESIGN.md` (decisions D1–D18, signed off, binding) and `PLAN.md` (the phases as built, the status tables and the open gaps)

`docs/HANDOFF.md` describes where the project stands overall.

## Working agreements
- **Don't commit or push to `main`.** Stop after making changes and describe them; the user handles committing, opening PRs, and merging. Work on a branch and open a PR when asked to commit.
