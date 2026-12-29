# SLO: design

The design for `/slo`, for the service page's "Service level objectives" section, and for the links Alerts has been waiting to open. It is built on [reference/production.md](reference/production.md): defects S1 to S33 and journeys J1 to J8 are numbered there.

**How to read it.** Where this file and the reference disagree, this file wins; where it is silent, follow the reference. Shared code that this section uses (routes, the store, the service page's slot, the Alerts links) is landed by one foundation change before the section is built; section 7 says which files those are. Line numbers are for commit `412079c`, before that change.

Figures marked "at 13:30" were computed by running the demo's real data modules with the clock at Monday, December 28, 2026, 13:30:15. They move a little with the time of day; section 5.6 gives what a test may rely on.

## 1. The section in one paragraph

A reader comes to SLO to ask, in this order: **is any objective in trouble now** (missed, or about to be); **which endpoint**, because a service meets its objective only when every endpoint does; **how much budget is left and how long it will last**; **did we meet our targets** over the last days, weeks or months, with a file for whoever asked; and **what are the targets**, who set them, and how do I change one. In this demo the answer to the first is one line: `POST /v1/payments` on payment-service is burning its error budget 62× too fast. It has 27.9% left, had 39.5% an hour ago, and runs out in about 50 minutes if the Redis pool stays exhausted. Everything else on the page is quiet except `POST /v1/order/bulk-sync`, which nobody ever gave a target of its own, so it misses the default latency target every day.

## 2. Decisions

### D1. One system, one budget
Production has two: `/slo` judges finished periods against targets set in its Settings drawer, and the service page's burn charts judge a rolling 28 days against objects set in another drawer. Neither knows the other exists (S1).
**We do:** one resolver, `targetFor(service, endpoint)`: the endpoint's own SLO object, then the service's default, then the default for all services. One tally per endpoint counts requests, failures and slow requests per minute. The `/slo` cells, the budget left, the Detail tab's charts and the burn-rate alert rules are four readings of that one tally, over one catalogue of endpoints (5.1) that Profiles and Mobile name their endpoints from too.
**Cost:** the alert rules' values change slightly, because a burn rate now counts requests where it used to average minutes (rule 9011 reads about 62× where it read 55×).
Fixes S1, S13, S19, S29.

### D2. The verdict is on the budget, and says how urgent it is
Production colours a cell red when a period is over budget and says nothing else (S20, S23, S24).
**We do:** each objective is judged on its **28-day error budget**, the window production's own burn charts use and never mention (S21), and on how fast that budget is going now (D3). The rows below are also the order of the page, worst first:

| State | When | Second line | Status |
|---|---|---|---|
| Missed | 100% or more of the budget is spent | | critical |
| At risk | it is burning fast | "Burning 62× too fast" | critical |
| At risk | it is burning slowly | "Burning 7× too fast" | warning |
| At risk | 75% or more is spent, and it is not burning | | warning |
| On track | otherwise | | healthy |
| Not counted | the objective is excluded for this endpoint | | neutral |

The word stays "At risk" for all three, because the budget is not gone. The colour and the second line say which cannot wait: an objective with 50 minutes left must not look like one that has sat at 24% for a week. The number is the lower of the two windows the state is judged on, rounded, with one decimal under 10.
A period's cell has its own colour, on the budget scale alone: amber from 75% of the target, red from 100%. A cell answers "was that day within target"; the state answers "are we going to miss". They can differ, and today they do: today's cell for the payment capture endpoint is amber, at 78% of its target, while its state is On track with 92.4% left.
**Cost:** two readings of one thing. The Budget left column's ⓘ explains it.

### D3. Burning means what the alert means
At risk needs a rule for "going fast". Inventing one would be a third system.
**We do:** an objective is burning when the condition of production's burn-rate alerts holds: the lower of the last 1 hour and 5 minutes over 14.4× (fast), or the lower of 6 hours and 30 minutes over 6× (slow). It is evaluated for every endpoint, whether or not its alerts are on. The page and the alert read one function, `burnRate`, over the same minutes, so they cannot disagree about the condition. The alert only adds its own patience: the fast rule waits 2 minutes before it fires, and the slow one is evaluated every 5.
Missed outranks burning: an objective with nothing left reads Missed, however fast it is going.
Fixes S24, S31 (the numbers are shown, in words, where the alerts are switched on).

### D4. Worst first
Production lists breached rows first, alphabetically, and hides everything after ten behind "Show All" (S25).
**We do:** rows sort in D2's order (Missed, burning fast, burning slowly, other At risk, On track, Not counted), then least budget left, then name. Budget left is compared as printed, to one decimal, so two endpoints that read 50% sort by name and not by the noise behind it. The table draws 20 rows and then more on scroll, as every table here does. Column headers sort, and the CSV follows whatever order is on screen.

### D5. A service is judged by its worst endpoint
Production pools a service's endpoints and compares the pool with one budget. When endpoints have different budgets it prints `-` and the service loses its verdict (S5). A pooled figure also hides a broken small endpoint behind a busy healthy one.
**We do:** a service's state and budget left are its worst endpoint's, by D4's order. The row names that endpoint and its target ("POST /v1/payments, target 0.1%"), because the service's own target, 1%, does not explain the figure beside it. Its period cells show the pooled share, uncoloured, with a red second line such as "1 of 5 over" when any endpoint was over its own target in that period. The pool is of the endpoints that are counted; when none is, of all of them.
**Cost:** the pooled share has no colour of its own, so a cell can read "0.49%" in plain text above a red line.

### D6. The current period is shown, and says it is not finished
Production starts at yesterday for days, but draws the current week and month as if they were complete (S7).
**We do:** the first period column is always the current one, headed "Today so far", "This week so far" or "December so far". "Last 7 days" then means seven complete days after it.
**Cost:** one more column than the number typed. The header makes that plain.

### D7. Every percentage carries its requests
0% of 3 requests and 0% of 3 million look the same in production, and "no data" can read as 0% (S3, S6).
**We do:** each cell has the request count on its second line. A period with no requests, or before the record starts, is `-`, and its hover text says why (S2).

### D8. A target change re-counts the past, and says so
Production re-judges history when a budget changes but not when a threshold does (S4).
**We do:** the current target judges every column, budget and threshold alike. The drawer says "Changing a target re-counts the history with it." That is cheap here, and it is the only reading in which a row can be compared across its columns.
**Cost:** the page cannot say what a day was judged by at the time. Integration needs latency histograms in the backend to do the same (question 3).

### D9. Inherited, Own target, Not counted
Production hides three meanings in one number box: 0 or blank inherits, a negative number leaves the endpoint out, and nothing shows the inherited value (S9 to S12, S16).
**We do:** each objective is a three-way choice in words. Inherited shows the value and where it comes from. Own target takes numbers and refuses anything outside 0 to 100, with a message under the field. Not counted says what it does. Milliseconds everywhere (S13).

### D10. Two drawers, each with one name
Production has two dialogs with different fields, units and permissions (S1, S18, S33).
**We do:** two drawers, and every control that opens one carries its name.
- **`SloDrawer`**, one endpoint: its two objectives and its burn-rate alerts. It names the endpoint in its title, warns before dropping edits (S17), has "Remove own targets" (S15), and saves with a toast that has Undo. "Edit SLO" opens it: the pencil in a row's Target on `/slo`, the Detail tab, the alert editor. On the Alerts pages the control reads "Edit in SLO", because it leaves the page.
- **`SloTargetsDrawer`**, "Default targets": the defaults for all services and for each one, with one Save in place of production's four. The bar's "Default targets" button opens it, production's gear with a label (S27).

### D11. The drawer shows what a target would have meant
Production accepts a 95% budget without a word (S16).
**We do:** under each target, one line recomputed as you type: "With this target: 72.1% of the budget is spent, and 0 of the last 7 days were over." It is the tally, asked again.

### D12. Burn-rate alerts exist for latency too
Production's switch covers both objectives; the demo generated rules for errors only.
**We do:** an SLO with alerts on generates up to four rules: error fast and slow, latency fast and slow. Ids are `9000 + slo.id * 10 + 1..4`, so 9011 and 9012 keep their links. Receiver groups can be chosen as well as custom receivers (S32). Decision D18 of `docs/alerts/DESIGN.md` stands: these rules stay off the Rules list and keep their own pages.

### D13. Downtime is CubeAPM's own, and says so
Production's Downtime tab has one row, `cubeapm`, with no explanation. A reader takes it for the uptime of their services (S8).
**We do:** keep the tab and the row, and head it "Minutes CubeAPM itself was down. Your services and monitors are not counted here." The demo's outages are all more than two weeks old, so no other page has to explain them.

### D14. Every figure leads somewhere
Production's table is a dead end (S26).
**We do:** a service name narrows the page to its endpoints. An endpoint name is a link to its Detail tab, `/service/payment-service?tab=detail&endpoint=POST%20%2Fv1%2Fpayments`: the address names the endpoint, so the link can be copied, opened in a new tab or reloaded and still answer for the same one. A period cell opens the Detail tab **on that period**, so "why was Tuesday red" is one click. It is a button and not a link, because the time range it sets is in no address. The Detail tab leads back to the day-by-day table, to the endpoint's exceptions and to its alerts.

### D15. The whole view is in the address
Production keeps the type and the service in the URL and loses the count and the period (S28).
**We do:** section 4. The one exception is a header sort: the page knows it, so the CSV can follow it, but a reload goes back to worst first, as every table in the demo does.

### D16. The history is flat, and that is honest
The demo has one incident, 22 minutes old. Errors, Traces, the service page and Alerts all agree that the weeks before it were quiet. A prettier history with last month's breach would contradict all four.
**Cost:** most rows read the same figure across every past day.

### D17. The Detail tab shows the service's own endpoints
Until now the Detail tab offered payment-service's five endpoints on every service. A link from `/slo` to `GET /v1/order` would have landed on figures made up from its name.
**We do:** one small catalogue (`src/data/endpoints.js`) gives every service the endpoints the Errors and Traces pages already use, at the service's own rate, latency and error profile. The Detail tab reads its picker, its default and its cards from it. An address naming an endpoint the service does not have is corrected in place to the service's first, and changing service drops the endpoint, so payment-service's never follows the reader to order-service. payment-service's own cards and charts do not change.
**Cost:** the Detail tab of the six other services lists different endpoints and shows different figures than before. That is this decision and not a regression; the decision doc says so. The RED tab still shows payment-service's table on every service, an older gap not touched here.

## 3. Screens

Common to all:
- **Frame.** `PageBar`, then `.card-tab-strip` with `ViewTabs`, then `.svc-main`. The bar's order is `PageBar`'s (the page's own actions, then refresh); the sketch does not change it. The page is timeless: it has its own period control, so `PageBar` is given `showTime={false}`.
- **Loading and errors.** There is no loading state beyond the lazy route's fallback, and no error state: the data is computed on render.
- **State chips** are the alerts chip, `.alr-chip`, on every screen: Missed and At risk solid, in their status colour; On track and Not counted as a tint. An alert rule shown here is drawn with `AlertStateChip` in its own words: Firing, Pending, Normal, No data, Rule error, Paused.
- **Dates** put the month first: "Dec 27", "Dec 20-26", "Sunday, December 27". **Durations** go through `formatElapsed`: "50m", "1h 44m". **Links** say "Open ..." for the thing itself and "View ... in ..." for another page's list.

### 3.1 `/slo`, all services

```
CubeAPM / SLO                                          Updated just now   [= Default targets]   [refresh]
----------------------------------------------------------------------------------------------------------
( Latency  1 missed )  ( Error  1 at risk )  ( Downtime )
----------------------------------------------------------------------------------------------------------
 (!) POST /v1/payments on payment-service is burning its error budget 62× too fast
     27.9% left, 39.5% an hour ago  ·  Runs out in about 50m at the last 5 minutes' rate   [Open endpoint ->]

 [Service: All services v]  (All 7)(Missed 0)(At risk 1)(On track 6)     Last [ 7] [Days|Weeks|Months]  [Download CSV]
 Share of requests that failed. Budgets run over a rolling 28 days.

 Service             State          Target          Budget left (i)                     Today so far  Dec 27  ...  Dec 21
 -------------------------------------------------------------------------------------------------------------------------
 payment-service     [At risk]      1%              27.9%                               0.49%         0.04%        0.04%
 1 of 5 endpoints    Burning 62×    1 own target    POST /v1/payments, target 0.1%      1 of 5 over   313.4k       313.4k
                     too fast
 notify-service      [On track]     0.5%            33.4%                               0.05%         0.05%   ...
 2 endpoints                        1 own target    POST /v1/notify/bulk-sync, target 1%   1.0M       2.2M
 order-service       [On track]     0.5%            50%                                 0.25%         0.2%    ...
 4 endpoints                        1 own target    GET /v1/order, target 0.4%          257.1k        542.0k
 search-service      [On track]     0.1%            50%  ...
 shipment-service    [On track]     2%              92.6% ...
 analytics-service   [On track]     0.2%            100% ...
 demo-nodejs-service [On track]     0.5%            100% ...
 2 endpoints                        Global default
```

**Bar.** Crumbs: `CubeAPM / SLO`, or `CubeAPM / SLO / payment-service` when a service is chosen (SLO is then a link that clears it). The page's actions: `UpdatedAgo`, then the button "Default targets" (icon `SlidersHorizontal`). Refresh is the bar's own (`onRefresh={alerts.refresh}`).

**Tabs.** Latency, Error, Downtime: production's words, order and default. The count beside a tab is text: "1 missed", else "2 at risk", else nothing. Missed wins when there are both. It counts endpoints, over every service, whatever is filtered.

**The notice.** `Nudge`, on all three tabs, for an objective in scope that is burning (D3) **and was not already missed an hour ago**. The second half matters: `POST /v1/order/bulk-sync` burns its latency budget at a constant 20× and always has. That is a target to fix, not news, and it would sit beside the incident for ever. The tab count and the table carry it. One burning objective uses the single form above; two or more use its `items` form with one line each, in D4's order. Icon `Flame`. `label`: "Error budgets burning now". Its `status` is the worst state it lists: critical when any is burning fast, else warning.
- Title: "`{endpoint}` on `{service}` is burning its `{error|latency}` budget `{n}`x too fast", with D2's number.
- Facts: "`{left}`% left, `{before}`% an hour ago"; "Runs out in about `{duration}` at the last 5 minutes' rate" (or "Nothing left" once missed). `{duration}` is `formatElapsed` of the time rounded to 5 minutes, or to the hour from a day up: "50m", "2h 25m", "3d 4h"; "under 5m" at the end. No failures in the last 5 minutes: the fact is left out.
- Action: "Open endpoint", to the Detail tab on that endpoint.
- Nothing is drawn in its place when there is nothing to say.

**Toolbar.** One row, wrapping below 1100px.
- `FilterSelect` label "Service", options the seven services worst first, clear row "All services".
- `FilterChips`, `ariaLabel` "State": All, Missed, At risk, On track, each with its count of the rows in the table. At risk holds all three of D2's At risk rows. "Not counted" appears only when there is one.
- "Last", a number input (1 to 40, `aria-label` "How many periods"), and a `.seg-toggle` radio group Days, Weeks, Months (`aria-label` "Period"). The number applies on Enter or blur, or 400 ms after typing stops. An empty box or 0 returns to the last good value on blur; over 40 becomes 40.
- "Download CSV", a `.hbtn` with icon and label.

**The line under it** (`.hint`):
- Latency: "Share of requests slower than their target, out of those that did not fail. Budgets run over a rolling 28 days."
- Error: "Share of requests that failed. Budgets run over a rolling 28 days."
- Downtime: "Minutes CubeAPM itself was down. Your services and monitors are not counted here."

**Columns.**

| Column | First line | Second line (muted) | Sort |
|---|---|---|---|
| Service | name, narrowing to it | "`{over}` of `{n}` endpoints" when any is Missed or At risk, else "`{n}` endpoints" | name |
| State | `SloStateChip` | "Burning `{n}`x too fast" while burning, else nothing | D2's order |
| Target | `1%`, or for latency `5% over 300 ms` | "`{n}` own target(s)" when endpoints have their own, else "Service default" or "Global default" | budget |
| Budget left ⓘ | `27.9%`, or "None left" | the worst endpoint and its target: "POST /v1/payments, target 0.1%" | left |
| current period | share | requests, or "`{k}` of `{n}` over" in `--critical-fg` | share |
| N complete periods | share | requests, or "`{k}` of `{n}` over" | share |

- Budget left ⓘ: "What is left of the last 28 days' allowance. The state is judged on this, and on how fast it is going. A day's cell is judged on that day alone, so one red day does not mean the objective is missed."
- Budget left's second line is cut at the column's 260px, with the whole of it as hover text.
- Shares: up to two decimals, trailing zeros dropped; below 0.005% four decimals; below 0.0001% prints `<0.0001%` (production's `<.0001%`, with its zero). Budget left: one decimal, trailing zero dropped. Requests: `formatNumber(Math.round(n))`, whole numbers with separators in hover text.
- Period headers: `Dec 27`; `Dec 20-26`, or `Nov 29-Dec 5` across two months; `Nov`, with the year when it is not this one (`Dec 2025`). Hover text is the whole date, "Sunday, December 27, 2026". Weeks start on Sunday, as production's do.
- Hover text on a service's cell: "Sunday, December 27: 125 of 313,429 requests to its 5 endpoints failed (0.04%). Every endpoint was within its target." For a red one: "Over target: POST /v1/payments (0.75% against 0.1%)." With an endpoint left out: "287 of 2,097,176 successful requests to 1 of its 2 endpoints were slow (0.01%). Every counted endpoint was within its target. Not counted: POST /v1/notify/bulk-sync." An endpoint's cell: "125 of 313,429 requests failed (0.04%). Target 0.1%."
- Every coloured figure has `.sr-only` text: "over target" or "close to target".
- The first column is pinned while the table scrolls sideways. Seven days fit at 1440 without scrolling.

**Clicks.** Service name: `service=` (push), the endpoints below; it is a link with that address. Target: opens Default targets with that service's first box focused (which row is component state, not in the address). State chip and budget left: not clickable. A period cell on a service row narrows to the service, as its name does. Row click does nothing.

**No match.** State filter: "No service is at risk on errors." (word and objective follow the filter), with the button "Show all". Unknown `service=`: `EmptyState`, icon `Target`, "No service called `foo`", "It may have been renamed, or it has never reported.", action "Show all services". The address is left as pasted.

**Record.** When the count reaches past the record, the columns stop at the oldest period the record covers whole and a line follows the table: "The record starts on December 28, 2025, so 29 of the 40 months asked for have nothing to show."

### 3.2 `/slo?service=payment-service`, one service

```
 Endpoint                       State             Target                  Budget left      Today so far   Dec 27   Dec 26 ...
 ----------------------------------------------------------------------------------------------------------------------------
 POST /v1/payments              [At risk]         0.1%        [edit]      27.9%            0.75%          0.06%    0.06%
                                Burning 62×       Own target              39.5% an hour    21.9k          46.1k    46.1k
                                too fast                                  ago
 POST /v1/payments/:id/capture  [On track]        1%          [edit]      92.4%            0.78%          0.06%
                                                  Service default         93.6% an hour    34.6k          73.0k
                                                                          ago
 PATCH /v1/payments/:id         [On track]        1%                      94.5%            0.57%          0.05%
 GET /v1/payments/:id           [On track]        1%                      96%              0.41%          0.03%
 GET /v1/payments/:id/status    [On track]        1%                      99.6%            0.04%          0.0031%
```

Same columns, with these differences.
- **Endpoint** in the mono face, a link to the Detail tab with the endpoint in its address (D14).
- **Target** is a button with a pencil, `title` "Edit SLO for `{endpoint}`". Second line: "Own target", "Service default" or "Global default". Excluded: "Not counted".
- **Budget left** second line: "`{x}`% an hour ago" when it moved by 0.1 or more in the hour; "`{spent}`% spent" when Missed (for example "2,000% spent"); else empty.
- **A period cell** is a button, amber or red by D2. It sets the page's time range to that period and opens the endpoint's Detail tab. `title`: "Tuesday, December 22: 28 of 46,096 requests failed (0.06%). Target 0.1%. Opens this endpoint on that day."
- Today's cell for the capture endpoint is amber: 0.78% is 78% of its 1% target.
- Not counted rows show their shares in plain text, `-` for budget left.

Latency tab, order-service, at 13:30: `POST /v1/order/bulk-sync`, Missed, `5% over 250 ms`, "Service default", "None left / 2,000% spent", 100% in every cell. The row's Target button is the way out: give it a target that fits a batch call.

### 3.3 `/slo?tab=downtime`

One row, "CubeAPM": State `On track`, Target `0.1%` (opens Default targets on the downtime field), Budget left `87.6%` with "35m of 40m" below, then the periods: share, and how long ("1h 44m") below. Service select and state chips are not drawn; `service` and `state` in the address are ignored. The name is plain text. Cells are not clickable, because no page explains them; hover text: "Down for 1h 44m on October 8."

### 3.4 The Default targets drawer

```
 Default targets                                                                                   [x]
 An endpoint uses its own target when it has one, then its service's, then the one for all services.
 Leave a field blank to inherit it. Changing a target re-counts the history with it.

                          Errors               Latency
 Applies to               counted  budget      counted  slower than   budget
 All services             [x]      [0.5 ] %    [x]      [250 ] ms     [5  ] %
 payment-service          [x]      [1   ] %    [x]      [300 ] ms     [    ] %   <- placeholder 5
 order-service            ...
 demo-nodejs-service      [x]      [    ] %    [x]      [    ] ms     [    ] %   <- 0.5, 250, 5 as placeholders

 CubeAPM's own downtime   [0.1 ] %   How much of the time CubeAPM itself may be down.

 Endpoints with their own target
 payment-service   POST /v1/payments                0.1% errors, 5% over 500 ms     [Edit SLO]
 order-service     GET /v1/order                    0.4% errors                      [Edit SLO]
 shipment-service  POST /v1/shipment/bulk-sync      10% over 8,000 ms                [Edit SLO]
 notify-service    POST /v1/notify/bulk-sync        1% errors, latency not counted   [Edit SLO]
 [Choose an endpoint... v]  Set a target
 --------------------------------------------------------------------------------------------------
                                                            2 to finish    [Cancel]  [Save targets]
```

- An unticked "counted" disables that side's boxes and excludes the service's endpoints from that objective, unless an endpoint has its own target.
- With All services unticked, a service that has no whole target of its own is unticked too, and a line under its row says so: "Errors: not counted, from All services. Enter a budget to count them for this service." (latency: "Enter both numbers to count it for this service."). Its boxes stay open and show no placeholder. Pressing the tick, or typing one of latency's two numbers, makes the blanks due: "All services is not counted, so this needs a value." Pressing it again with nothing typed puts the service back as it was, inheriting, and stores nothing.
- Edit SLO, or choosing an endpoint, opens 3.5. If the grid has unsaved edits it asks first: "Discard the changes to the default targets?", "Keep editing", "Discard changes".
- Escape, the cross, the backdrop and Cancel ask the same when dirty.
- Save closes the drawer. Toast: "Saved the default targets." with Undo. If nothing changed, Save closes without a toast.
- Messages under a field: budgets, "Enter a number above 0 and below 100."; threshold, "Enter whole milliseconds, 1 or more."; All services blank, "All services needs a value." Downtime's is a budget like the others.
- A pasted "0.5%" or "1,000" is read as 0.5 and 1000. A comma as a decimal mark is refused with the message, never silently rounded (S9, S10).

### 3.5 The SLO drawer, one endpoint

```
 SLO for POST /v1/payments                                                                         [x]
 payment-service
 How many requests may fail or be slow over a rolling 28 days. Changing a target re-counts the history with it.

 Errors
 ( Inherited | Own target | Not counted )
 Error budget  [0.1 ] %
 99.9% of requests must succeed.
 With this target: 72.1% of the budget is spent, and 0 of the last 7 days were over.

 Latency
 ( Inherited | Own target | Not counted )
 A request is slow over [500 ] ms       Slow budget [5 ] %
 95% of the requests that succeed must answer within 500 ms.
 With this target: 0.4% of the budget is spent, and 0 of the last 7 days were over.

 Burn-rate alerts                                                                          [ on ]
 They fire on how fast the budget is being spent, so one bad minute wakes nobody. How burn-rate alerts work
   Receivers for Fast Burn alerts
   Critical: over 14.4× the allowed rate for the last hour and the last 5 minutes. That is about 2% of the
   budget in an hour.
   [NotifySection]
   Receivers for Slow Burn alerts
   Warning: over 6× for the last 6 hours and the last 30 minutes. That is about 5% of the budget in 6 hours.
   [NotifySection]
 --------------------------------------------------------------------------------------------------
 [Remove own targets]                                       1 to finish    [Cancel]  [Save SLO]
```

- Segments are a radio group with arrow keys.
- **Inherited** replaces the boxes with "At most 1% of requests may fail. From payment-service's default." (or "From the default for all services."). **Not counted**: "Failures here are left out of every verdict, and no error alerts are made." (latency: "Slow requests here are left out of every verdict, and no latency alerts are made.").
- Choosing Own target fills the boxes with the inherited values, focused and selected.
- "How burn-rate alerts work" links to the SRE workbook, as production's does, in a new tab.
- The receivers blocks are drawn only while the switch is on. An objective that is not counted makes no rules. Turning alerts on with both objectives not counted shows "Count errors or latency first: there is nothing to alert on."
- When `100 / budget` is under 14.4: "With a 10% budget the fast alert cannot fire: if every request failed, the rate would be 10×." The same for 6× and slow.
- Save needs: valid numbers; at least one complete receiver in each block when alerts are on ("Add a receiver, or turn burn-rate alerts off."). First problem takes focus.
- Saving with both objectives Inherited and alerts off removes the object.
- **Remove own targets** is drawn when the endpoint has an SLO object. It asks: "Remove the SLO for POST /v1/payments?", "It goes back to payment-service's default: 1% errors, 5% over 300 ms. Its burn-rate alerts stop." Buttons "Keep it", "Remove".
- Toasts, each with Undo: "Saved the SLO for POST /v1/payments."; "Removed the own targets of POST /v1/payments."

### 3.6 The Detail tab: "Service level objectives"

Where production has it: after Requests with Errors, before Infrastructure Correlation.

```
 Service level objectives   last 28 days                                                         [Edit SLO]
 -----------------------------------------------------------------------------------------------------------
 [At risk] Errors   27.9% left                       [On track] Latency   99.6% left
 At most 0.1% may fail. Own target.                  At most 5% over 500 ms. Own target.
 Burning 62× too fast. Runs out in about 50m         Fast burn [Normal]   Slow burn [Normal]
 at the last 5 minutes' rate.
 Fast burn [Firing]   Slow burn [Firing]
 +--------------------------------------------+      +--------------------------------------------+
 | Error budget spent (i)   72.1%  [Expand] ⋮ |      | Latency budget spent (i)  0.4%  [Expand] ⋮ |
 | - - - - - - - - - - - - - - - Budget 100%  |      | - - - - - - - - - - - - - - - Budget 100%  |
 |                                     ______/|      |                                            |
 | ___________________________________/       |      | __________________________________________ |
 +--------------------------------------------+      +--------------------------------------------+
 View day by day in SLO ->    View this endpoint's exceptions in Errors ->
```

- `SloSection({ serviceId, endpoint, win, syncId, onFocus, onOpenLink, setToast })`. Every way out goes through `onOpenLink`, as an `<a href>` that a plain click hands over. The section uses no router hook: the service page is rendered without a router in its tests, and its other tabs leave navigation to App the same way.
- Two `CardChart`s (`span="half"`) in a `.runtime-grid`, following the page's range, crosshair and drag to zoom. Series: spent, and the dashed Budget line at 100 (production's red line; red is severity here, so it takes the limit colour). At Last 1 hour the error line is flat at 60.5% and climbs to 72.1% over the last 22 minutes.
- ⓘ: "Each point is the share of the 28-day budget spent by then: the failures of the 28 days before it, against what the target allows. At 100% the objective is missed. It counts requests, so it can differ a little from the average on the Error % card." (latency: "the slow requests of ...", without the last sentence).
- Compare and Expand come with the card. Compare with the previous period draws the hour before.
- The rest of the card's ⋮, on the page and in the enlarged chart: "Create Alert" opens the SLO drawer scrolled to Burn-rate alerts, with focus on the switch, which it leaves as it is; "Explore" is disabled, with 3.7's reason as its hover text.
- Burn alerts: "Fast burn" and "Slow burn", each with its rule's `AlertStateChip`, a link to `/alerts/9011` and so on (`{ view: 'alertRule', ruleId }`). Alerts off: "No burn-rate alerts."
- "Edit SLO" opens the SLO drawer over the page. Whether it is open is component state; the page's address holds `tab` and `endpoint`.
- Not counted: in place of the chart, `EmptyState` "Latency is not counted here", "Failures and slow requests on this endpoint are left out of the SLO page.", action "Edit SLO". One objective only: the sentence names that one.
- "View day by day in SLO" opens `/slo?tab=error&service=payment-service`. "View this endpoint's exceptions in Errors" opens Errors filtered to the service and endpoint.

### 3.7 Alerts

- **"Edit in SLO"** is a live link in the actions menu, the rule page's head and its Definition tab. It opens `/slo?tab=error&service=payment-service&endpoint=POST%20%2Fv1%2Fpayments` (`tab=latency` for a latency rule): the table with the drawer open over it, so Cancel leaves the reader somewhere useful.
- **The note** on the rule page keeps its words, "From the SLO for payment-service POST /v1/payments. ...", with the endpoint's name a link to the same place.
- **The hand-offs** start with "Open endpoint" (icon `Target`), the endpoint's Detail tab, where its budget is drawn. "Open payment-service" and the rest follow as today. "Open in Explore" stays, disabled, with the reason "A burn rate is worked out from the SLO. It is not stored as a metric."
- **Insights'** Tune on such a rule becomes a link, "Edit in SLO".
- **The editor's** "This rule belongs to its SLO" state gains a first action, "Edit SLO"; "Back to the rule" stays.

### 3.8 The CSV

File `cubeapm_slo_<tab>_<oldest>_<newest>_<yyyyMMdd_HHmmss>.csv`, through `downloadCsv`. The rows and the order on screen, after filters and after any header sort (`SortableTable`'s `onSort` tells the page which), all of them and not only those drawn. Columns: Service, Endpoint (blank on service rows), State, Budget (%), Threshold (ms, latency only), Target from, Budget spent in 28 days (%), then two per period, newest first: `2026-12-27 (%)` and `2026-12-27 requests` (Downtime: `minutes`). A table of services adds, before the budget spent, Worst endpoint, Worst endpoint budget (%) and Worst endpoint threshold (ms, latency only), says whose the budget spent is (`Worst endpoint budget spent in 28 days (%)`), and adds `2026-12-27 endpoints over` to each period. The current period's headers end `so far`. Numbers are plain numbers, up to 4 decimals; no data is empty. Toast: "Downloaded 7 rows." With no rows: "Nothing to download: no rows match." (S30).

## 4. URL

`/slo` and `/slo/`. View name `slo`. Module `src/utils/slo/sloUrl.js`, on `browserUrl.js`'s model: `parseSloSearch(search)`, `sloSearch(state)`, `sloUrl(state)`. The URL is the only copy; the page parses it on each render and rewrites a non-canonical address once, with replace. Keys at their default are omitted.

| Key | Values | Default | History | Whose |
|---|---|---|---|---|
| `tab` | `latency`, `error`, `downtime` | `latency` | push | production |
| `service` | a service id; `ALL` reads as none | none | push | production |
| `last` | 1 to 40, clamped | 7 | replace | new |
| `per` | `days`, `weeks`, `months` | `days` | replace | new |
| `state` | `missed`, `at-risk`, `on-track`, `not-counted` | none | replace | new |
| `endpoint` | an endpoint of `service`; opens 3.5 | none | replace | new |
| `drawer` | `targets`; opens 3.4 | none | replace | new |

`endpoint` wins over `drawer`. `endpoint` without `service`, or one the service does not have, is dropped, with the toast "No endpoint called `{x}` on `{service}`." Unknown values of the others read as the default. An unknown `service` is kept (3.1). Production's `env`, `account`, `time` and `refresh` are ignored. A service change drops `state` and `endpoint`.

**The service page.** `/service/:id?tab=detail&endpoint=<endpoint>`, production's own key. `serviceUrl(id, tab, endpoint)` writes it, on `tab=detail` only; `parseRoute` returns it as `serviceEndpoint`, `''` when absent. The address is the only copy: the Endpoint picker writes it, and every `openLink({ view: 'service', serviceId, subTab: 'detail', endpoint })` in the app goes through it. Every endpoint link of this section uses that href.

**In and out of App.** `openLink({ view: 'slo', ...state })` goes to `sloUrl(state)`, with the keys above. The page sends `service` (above), and the section also `errors`, `slo` and `alertRule`.

## 5. Data

### 5.1 `src/data/endpoints.js`, the catalogue
The one list of endpoints: the Detail tab, SLO, Profiles' Endpoints column and Mobile's backend names read it. Imports only `services.js`. Built on first call, never at import, because `services.js` hands out jitter seeds in the order its tables are built.

```js
endpointsOf(serviceId)  // -> [{ service, endpoint, rpm, err, p90, rpmShare, errScale }], [] for an unknown id
findEndpoint(serviceId, endpoint)                 // -> entry | null
endpointAt(entry, instant)                        // -> { requests, failed, p90 } for one minute
endpointFiguresForWindow(serviceId, endpoint, win) // -> { endpoint, totalReq, rpm, p90, avg, errPct } | null
```

`rpm`, `err` and `p90` are timeWindow profiles. For payment-service they are the RED table's own (`errorRateProfiles('red')`, `latencyProfiles('red')`), share 1, in the table's order, so the service's first endpoint is the one its Detail tab has always opened on. For the rest they are `serviceProfile(id)`'s, split:

| Service | Endpoints and share of requests |
|---|---|
| order-service, shipment-service (`/v1/order`, `/v1/shipment`) | POST .46, GET .28, PATCH .13, POST …/bulk-sync .013, divided by their sum .883 (`errors.js` `routeMix`) |
| notify-service | POST /v1/notify .985 with .8 of the failures; POST /v1/notify/bulk-sync .015 with .2 |
| search-service | GET /v1/search .62, POST .38 |
| analytics-service, demo-nodejs-service (`/v1/analytics`, `/v1/cart`) | POST .65, GET .35 |

A bulk-sync's p90 is its own: `{ baseline: 5100, peak: 1, noise: .06, seed: 7000 + n }`, the figure Errors and Explore already give it. `errScale` is the endpoint's share of failures over its share of requests, 1 except on notify. `endpointFiguresForWindow` reduces the way `redEndpointsForWindow` does, and returns that table's row unchanged for payment-service. It is what the Detail tab's cards print, and what Mobile quotes beside its own failure rate: 5.8% for `POST /v1/payments` at Last 1 hour, the figure the reader then finds on the page the link opens.

### 5.2 `src/utils/slo/targets.js`, who decides
The forms' half, from `sloDraftOf` down, is `src/utils/slo/targetDrafts.js`.

Pure. Thresholds are stored in seconds, as production stores them, and leave the module in ms.

```js
targetFor(service, endpoint, { slos, sloTargets })
// -> { error:   { budget, counted, from },
//      latency: { budget, thresholdMs, counted, from }, slo }
// from: 'endpoint' | 'service' | 'global'
serviceTargetFor(service, { sloTargets })          // the same, without the endpoint level
downtimeTargetFor({ sloTargets })                  // -> { budget }
sloDraftOf(slo, inherited), sloOf(draft)           // the drawer's draft and back
sloIssues(draft), targetIssues(rows)               // -> [{ field, message }]
parseNumber(text)                                  // -> number | null | NaN (blank | not a number)
```

An objective resolves as a whole: latency's threshold and budget each fall through on their own when a level leaves one blank. A level that says "not counted" stops the search and gives none of its numbers: an objective still short of one there is not counted, and `from` is that level. Counted levels under it are still read for a threshold, to show the share of slow requests by; with none, that share is `-`.

### 5.3 The store
`src/data/alerts.js` seeds both collections, next to its other seeds. `SEED_VERSION` stays `'alerts-seed-2'`: neither collection could be edited before, so no saved overlay can hold a stale SLO, and a viewer keeps the rules they edited. An overlay saved earlier simply has no entries for them.

`SLOS` (production's shape, plus `errorExcluded`, `slowExcluded`, `fastBurnGroupIds`, `slowBurnGroupIds`):

| id | Endpoint | Errors | Latency | Alerts |
|---|---|---|---|---|
| 1 | payment-service `POST /v1/payments` | own 0.1% | own 5% over 500 ms | on, receivers unchanged |
| 2 | order-service `GET /v1/order` | own 0.4% | inherited | off |
| 3 | shipment-service `POST /v1/shipment/bulk-sync` | inherited | own 10% over 8000 ms | off |
| 4 | notify-service `POST /v1/notify/bulk-sync` | own 1% | not counted | off |

SLO 2 was `GET /v1/orders`, a name no other page uses. `errorEnabled` and `slowEnabled` keep meaning "has its own target".

`SLO_TARGETS` (collection `sloTargets`, `{ id, errorBudget, slowThreshold, slowBudget, downtimeBudget, errorExcluded, slowExcluded }`, null for inherit), production's figures: `global` 0.5, .25 s, 5, downtime 0.1; payment-service 1, .3 s, 5; order-service .5, .25, 5; search-service .1, .25, 5; shipment-service 2, .5, 10; notify-service .5, .25, 5; analytics-service .2, .1, 1; demo-nodejs-service none.

Store actions: `saveSlo(slo)` returns `{ slo, undo }`, new ids from 5 and never one in the overlay; `removeSlo(id)` returns its undo; `saveSloTargets(list)` returns one undo for the lot, through `commitMany` (many entries, one publish). `removeReceiverGroup` also refuses while an SLO names the group. `useAlerts()` hands out `slos` and `sloTargets`.

### 5.4 `src/data/slo.js`, the counting

```js
RECORD_DAYS = 365; BUDGET_DAYS = 28; RECORD_START; SLO_NOW          // unix seconds
countsBetween(entry, thresholdMs, from, to)   // -> { requests, failed, slow }
shareOf(counts, objective)                    // -> % | null when nothing was counted
budgetAt(entry, objective, target, t)         // -> { spent, left, allowed, used, requests }  (spent, left in %)
burnRate(entry, objective, target, t, longSec, shortSec)            // the lower of the two, x budget
burningNow(entry, objective, target)          // -> { speed: 'fast'|'slow', rate, runsOutMin } | null
periodsFor(unit, count)                       // -> { periods: [{ key, from, to, label, title, partial }], missing }
sloTable({ tab, service, unit, count, config })  // -> { rows, periods, missing }
sloCounts(config)                             // -> { latency: { missed, atRisk }, error: {…}, downtime: {…} }
burningObjectives(config)                     // -> what the notice lists: burning, and not missed an hour ago
endpointBudgets(service, endpoint, config)    // -> { error, latency } for 3.6, each with state, budget, burning
budgetSpentSeries(entry, objective, target, win) // -> rows shaped as windowSeries's, null before the record or in the future
sloCsv(table, tab, sort)                      // -> text; sort is SortableTable's { key, dir }, null for worst first
```
`config` is `{ slos, sloTargets }` from `useAlerts()`. A row is `{ key, service, endpoint|null, state, target, budget, worst, cells: [{ share, requests, over, endpointsOver, status }] }`, plus one flat field per sortable column for `SortableTable`. `sloCsv` orders by the same fields and by the table's own rule: numbers as numbers, text by locale, blanks last.

**The maths.** For a minute `t`, with `b = minuteInstant(t)`:
- `requests = sampleAt(rpm, b) * rpmShare`
- `failed = requests * min(1, sampleAt(err, b) * errScale / 100)`
- `slow = (requests - failed) * (1 - lognormalCdf(threshold, lognormalFromP90(sampleAt(p90, b), 0.5)))`: the distribution the Slow Requests panel draws, with the `SIGMA` it uses.
- Error share = failed / requests. Latency share = slow / (requests - failed), as production's.
- Budget spent = share over 28 days / budget. Left = 100 - spent, "None left" at or below 0.
- Burn rate = share over a window / budget. Runs out in = failures still allowed / failures per minute over the last 5.

**When now is.** `SLO_NOW` is the end of the minute in progress, which counts whole, as the last bucket of Last 1 hour does. An alert rule evaluated on the tick `t` reads through the same minute, `burnRate(entry, objective, target, t + 60, long, short)`, so rule 9011's value is the number in the notice.

**How it stays fast.** One prefix sum per endpoint and threshold, cached: by minute for the last 9 days from a local midnight (the alerts' 8-day horizon and every preset), hourly samples times 60 before that, back to the record's first midnight. Any range is two lookups. Measured: all 21 endpoints in about 80 ms, once. The cache keeps the thresholds in force and the last 8 others, so typing in a drawer cannot grow it without end. Hourly sampling moves a day's share by less than 0.0005 points. Periods are local calendar days, so a clock change is handled.

**Alerts.** `sloRules(slos = [], sloTargets = [])` uses the resolved targets. Latency rules query `min(slo_latency_budget_burn_rate{...})`, tag `objective: 'latency'`, and are worded as the error ones are: "payment-service POST /v1/payments latency budget burning fast". `burnSeries` reads `burnRate` here; its own prefix sum and its use of `endpointShare` go. `historyKey` takes the resolved target, or a changed default would show a stale history. `slo.js` never imports `alerts.js`.

**Downtime.** Outages as days back and minutes, each starting at 03:00 local: 16: 5, 33: 3, 47: 11, 62: 7, 81: 104, 118: 16, 173: 31, 214: 5, 290: 4. Production's nine durations, moved so that the last fortnight is clean.

### 5.5 The figures at 13:30

`POST /v1/payments`, errors, target 0.1%. State: At risk, burning fast, critical.

| | |
|---|---|
| 28 days | 1.29M requests, 932 failed, 1,292 allowed, 360 left |
| Budget | 72.1% spent, 27.9% left; 39.5% left an hour, a day and a week ago |
| Last hour | 152 of 2,438 failed, 6.24%: 62.4× |
| Last 5 minutes | 17.45%: 175×; 7.3 failures a minute, so it runs out in 50 minutes |
| Slow pair | 6 h 13.1×, 30 min 122× |
| Today so far, yesterday | 0.75%, 0.06% of 46,119 requests |
| This week so far, December so far | 0.28%, 0.07% |
| Latency | 0.4% spent; last hour 1.25× |

| Budget left | Errors | Latency |
|---|---|---|
| payment capture / GET :id / PATCH / status | 92.4 / 96 / 94.5 / 99.6 | 80.3 / 89.6 / 97.9 / 100 |
| order POST, PATCH / GET / bulk-sync | 60 / 50 / 60 | 94.8 / 94.8 / none (100% slow, 2,000% spent) |
| shipment POST, GET, PATCH / bulk-sync | 92.6 / 92.6 | 100 / 85.5 |
| notify POST / bulk-sync | 91.9 / 33.4 | 99.7 / not counted |
| search / analytics / demo-nodejs | 50 / 100 / 100 | 98.9 / 99.7 / 100 |

So: Error tab, 1 at risk, 0 missed. Latency tab, 1 missed, 0 at risk. The notice names one objective and is critical. The next fastest error burn is the capture endpoint's, 6.5× over the hour, well under 14.4×. Rules 9011 and 9012 are Firing; 9013 and 9014 are Normal.

The Detail tab's Error % card says 5.8% for the hour where the SLO counts 6.24%. The card averages minutes; a budget has to count requests. The published 5.8% stays, and the ⓘ on Error budget spent says why the two differ.

### 5.6 What holds at any clock
Checked at 48 times through one day and 21 others: midnight, the second a minute turns, a year end, a clock change, four time zones. `POST /v1/payments` had 65 to 73% spent now and 60 to 61% a day ago; its 1-hour burn was 56× to 63× and its 6-hour one 7.7× to 13.7×. At every one of them its state was At risk and critical, bulk-sync was the only objective missed, the notice named the one objective, and both error rules' conditions held.

Tests pin what matters and leave room around it:
- the fast pair is over 14.4× and the slow pair over 6×, the rules' own factors, and not the figures themselves (shortly after midnight the 6-hour burn is under 8×);
- between 60 and 80% is spent now, and between 58 and 63% a day ago.

Tests must not pin the 5-minute burn or the time left (44 to 166 minutes across the clocks); nor a day's count, because the daily rhythm is drawn back from now; nor today's share or yesterday's colour, because shortly after midnight "Today so far" is almost all incident (about 18% at 00:10) and yesterday is over as well (0.16%).

Changing the time range changes only the Detail tab's charts; `/slo` and "budget left" are always as of now.

### 5.7 Status
`src/utils/status.js`: `SLO_THRESHOLDS = { budgetSpentPct: { warn: 75, critical: 100 } }` and `statusForBudgetSpent(pct)`, on the existing `atLeast`. A period's cell takes its colour from `statusForBudgetSpent(100 * share / budget)`.

`sloStateOf({ spent, burning, counted })` in `src/utils/slo/sloState.js` returns `{ id, label, status, rank, note }`: D2's table, with `burning` from `burningNow`, `rank` its row and `note` its second line. `status` is `statusForBudgetSpent(spent)`, raised to warning by a slow burn and to critical by a fast one. `SloStateChip` draws `label` on `.alr-chip`, `loud` for critical and warning, `quiet` for the rest, with the budget and the note as its hover text.

## 6. Component ledger

| On screen | Piece | Notes |
|---|---|---|
| Bar | `layout/PageBar` | `showTime={false}`, as AlertsView's timeless tabs |
| Updated ago | `alerts/list/ListStates.jsx:14` `UpdatedAgo` | |
| Tabs | `shared/ViewTabs.jsx:34` | `count` as a node; ids from `viewTabIds.js` |
| Notice | `shared/Nudge.jsx` | `status` is the worst state listed |
| Service | `shared/FilterSelect.jsx:36` | `clearLabel="All services"` |
| State chips to filter by | `shared/FilterChips.jsx:18` | its first consumer again |
| Period | `.seg-toggle` with `radioGroupKeyDown` | |
| Table | `shared/SortableTable.jsx` | no `defaultSort`; `onSort` for the CSV; `className="slo-table"` pins column one |
| State | `SloStateChip`, the alerts chip (`.alr-chip`, `alerts-shared.css`) | `AlertStateChip` speaks only alert states; Monitors' chip does the same for its own words |
| ⓘ | `shared/InfoTip` | |
| Drawers | `alerts/config/ConfigDrawer.jsx` | with `MuteScheduleDrawer`'s draft, dirty and ask pattern |
| Asking | `alerts/shared/AlertDialog.jsx:16` | |
| Fields | `.ae-field`, `.ae-label`, `.ae-input`, `.ae-tier-unit`, `.ae-field-problem` | |
| Alerts switch | `.tw-toggle` (`index.css:4304`) | |
| Receivers | `alerts/editor/NotifySection.jsx:51` | `scope`, `grouping`, below |
| Endpoint picker | `explore/ExSelect` | `searchable` |
| Toasts | `alerts/shared/UndoMessage.jsx:24` | |
| Charts | `charts/CardChart.jsx:114` | `info` and `value` in its header; `forWindow` gives Compare |
| Section on Detail | `.panel`, `.panel-head` (`index.css:636`) | the markup its neighbours on that tab use; Edit SLO in `.panel-head-right` |
| A rule's state | `alerts/shared/AlertStateChip` | Firing, Pending, Normal, No data, Rule error, Paused |
| Durations | `utils/alerts/describe.js` `formatElapsed` | |
| Empty | `shared/EmptyState.jsx:3` | |
| CSV | `utils/explore/csv.js` `csvCell`, `downloadCsv` | |

**What the shared props do.** `SortableTable`'s `onSort(sort)` is called with `{ key, dir }`, or null when a third click clears it. `NotifySection` takes `scope = ''` and `grouping = true`. `scope` prefixes its ids (`ae-field-notify`, `ae-field-destination-n`, `ae-rgroup-n-cards`) so two can stand in one drawer; `grouping={false}` leaves out Notification Grouping, which a burn-rate rule does not have. The defaults draw the alert editor as it is today. The SLO drawer passes no `onNewGroup`, so "New receiver group" is not drawn: it would open a drawer over a drawer.

**New visual components: none.** `SloDrawer`, `SloTargetsDrawer`, `SloSection`, `SloTable` and `SloStateChip` are arrangements of the pieces above.

## 7. Files

### Foundation, already landed
Closed to this section's builder. Something missing or different here is reported, not edited.

| File | What this section relies on |
|---|---|
| `src/utils/route.js` | view `slo` for `/slo` and `/slo/`; `serviceEndpoint` from `parseRoute`; `serviceUrl(id, tab, endpoint)` |
| `src/App.jsx` | lazy `SloView`, given `setTimeRange`, `onOpenLink`, `goHome` and `setToast`; `openLink` for `slo`, `service` with its endpoint in the address, `errors` and `alertRule` (`{ view: 'alertRule', ruleId }`); an endpoint the service does not have corrected in place; `alertsStore()` made at load |
| `src/components/layout/Sidebar.jsx` | SLO enabled and lit |
| `src/utils/status.js` | `SLO_THRESHOLDS`, `statusForBudgetSpent` |
| `src/data/endpoints.js` | all of 5.1 |
| `src/data/alerts.js` | the two seeds, `sloRules(slos, sloTargets)`, `burnSeries` on `burnRate`, `historyKey` on the resolved target; `SEED_VERSION` as it was |
| `src/utils/alerts/store.js` | the collections `slos` and `sloTargets`, `commitMany`, the three actions, `removeReceiverGroup`'s refusal, `sloTargets` in what `useAlerts()` returns |
| `src/components/shared/SortableTable.jsx` | `onSort` |
| `src/components/alerts/editor/NotifySection.jsx` | `scope`, `grouping` |
| `src/pages/ServiceOverview.jsx` | the Detail tab's picker, default and cards from the catalogue; `<SloSection>` between Requests with Errors and Infrastructure Correlation, with the props in 3.6 |
| `src/components/alerts/rule/links.js` | `sloHref(managedBy)`, the address in 3.7 |
| `alerts/shared/alertShared.js`, `alerts/rule/RuleHead.jsx`, `RuleDefinition.jsx`, `rulePage.js`, `alerts/insights/InsightsTab.jsx`, `src/pages/AlertRuleView.jsx` | "Edit in SLO" live, the note's link; `SLO_EDIT_REASON` gone |
| `alerts/rule/handoffs.js`, `RuleBanner.jsx` | "Open endpoint" first, id `slo`, with its icon; the Explore reason |
| `src/pages/AlertEditorView.jsx` | "Edit SLO" beside "Back to the rule" |
| their tests | `route`, `status`, `store`, `alerts`, `model`, `handoffs`, `alertShared`, `alertRuleView`, `ruleActions`, `learnTabs`, `endpoints`: updated to the new behaviour, none dropped |

### Started by the foundation, this section's from here
The shared files above import these, so they exist with the parts named. The builder fills in the rest without changing those signatures.

| File | Landed with | The builder adds | Lines in all |
|---|---|---|---|
| `src/data/slo.js` | `SLO_NOW`, `RECORD_START`, `countsBetween`, `shareOf`, `burnRate` | the rest of 5.4 | 300 |
| `src/utils/slo/targets.js`, `targetDrafts.js` | `targetFor`, `serviceTargetFor` | the rest of 5.2 | 110 and 240 |
| `src/utils/slo/sloUrl.js` | `sloUrl`, `sloSearch` | `parseSloSearch` and the canonical rewrite | 90 |
| `src/pages/SloView.jsx` | a stub | the page: URL, tabs, toolbar, notice, drawers | 270 |
| `src/components/slo/SloSection.jsx` | a stub that draws nothing | 3.6 | 180 |

### This section's builder, new

| File | Holds | Lines |
|---|---|---|
| `src/components/slo/SloTable.jsx` | columns and cells for the three tabs | 210 |
| `src/components/slo/SloStateChip.jsx` | 5.7 | 25 |
| `src/components/slo/SloDrawer.jsx` | 3.5 | 280 |
| `src/components/slo/SloTargetsDrawer.jsx` | 3.4 | 230 |
| `src/components/slo/slo.css` | page, drawers, section | 130 |
| `src/utils/slo/sloState.js`, `sloFormat.js` | 5.7; shares, dates, durations | 120 |
| tests beside each | section 9 | 500 |
| `docs/decisions/slo-page.md` | what was built and why | |

One existing file is the builder's to edit: `src/pages/ServiceOverview.test.js`, whose Detail tab list gains "Error budget spent" and "Latency budget spent" the moment the section draws them.

`SloView` is a lazy route. `SloDrawer` is lazy on the service page, opened on first use; `SloSection` is not, as it is part of the tab.

The decision doc also records: that the Detail tab of the six services other than payment-service changed on purpose (D17); that making the alerts store at load fixes the order in which `services.js` hands out noise seeds, so a session that used to open Infrastructure Correlation first reads a few figures slightly differently; and that nothing else on the existing pages moved, shown by comparing screenshots of the build before and after with the clock frozen, a run kept outside the repo.

### The integrator's, when the branch closes
`CLAUDE.md` (routing, data and decision lines), D18 in `docs/alerts/DESIGN.md` ("Edit in SLO" no longer waits), and `docs/decisions/alerts-page.md` ("Waiting on other pages").

**Order of work.** 1: the rest of `targets.js`, `slo.js` and `sloUrl.js`, `sloState.js`, `sloFormat.js`, with tests. 2: the page and the table. 3: the drawers. 4: the Detail tab's section. 5: the decision doc. Each step leaves the suite green.

## 8. Journeys

Figures in the checks are the 13:30 ones; 5.6 says what moves at other hours.

**J1. Did we meet our targets last week?** Sidebar, SLO. Error tab.
*Check:* the page fills without a click. payment-service is the first row, with a red At risk chip and "Burning 62× too fast" under it. No complete day has a red line, and "Today so far" says "1 of 5 over" on payment-service. The Latency tab reads "1 missed" and order-service is its first row.

**J2. Which endpoint broke it?** Click payment-service.
*Check:* the address gains `service=payment-service`, `POST /v1/payments` is first, At risk, 0.1%, "Own target". Back returns to all services. Open that endpoint's link in a new tab: the Detail tab there is on the same endpoint, its address ends in `tab=detail&endpoint=POST%20%2Fv1%2Fpayments`, and a reload stays on it.

**J3. The quarter's report.** Set Last 3 Months, Download CSV.
*Check:* columns "December so far", "Nov", "Oct", "Sep". Reload keeps them. The file's name has the tab and both dates; its rows are in screen order; no `%`, `ms` or stray comma in a numeric cell. Click the Service header and download again: the file is in the new order.

**J4. Set the defaults.** Default targets, order-service, "slower than" 8000, Save.
*Check:* the drawer refuses `0`, `100` and `150` as a budget, CubeAPM's own downtime included, and `abc`, each with a message. With All services unticked, demo-nodejs-service unticks with it, and the table agrees after Save. After Save the Latency tab no longer says "1 missed" (1.46% of bulk-sync's requests take over 8 s, 29% of the budget), and every past day has changed. Undo on the toast brings it back. Reload after a second Save keeps the edit.

**J5. An SLO on one endpoint.** From `POST /v1/order/bulk-sync` on Latency, click its target, Own target, 8000 ms, 10%.
*Check:* the preview line changes as you type, and reads 14.6% spent at the end. Saved, the row says "Own target" and On track. Open the same endpoint on the service page: its section shows the same target and the same budget left.

**J6. Be warned before it runs out.** Same drawer, alerts on, a receiver group for each speed, Save.
*Check:* saving without a receiver is refused and focus goes to it. The Detail section shows Fast burn and Slow burn as Normal, the same chip the rule page shows, and each opens its rule. The Rules list does not show them. Deleting that receiver group in Alerts is refused.

**J7. How much budget is left?** The notice on `/slo`.
*Check:* its icon is red. It names `POST /v1/payments`, the share left, the share an hour ago and a time to run out, written "50m". Open endpoint lands on the Detail tab; its section shows the same share left, and the line climbs at the right-hand end at Last 1 hour. At Last 7 days the climb is a step at the edge.

**J8. Why is it burning?** On `/slo`, click today's red cell for `POST /v1/payments`.
*Check:* the Detail tab opens on that endpoint with the range from midnight to now. Requests with Errors lists the Redis pool failures. "View this endpoint's exceptions in Errors" opens Errors with both filters set.

**J9. From an alert to its target.** `/alerts/9011`, Edit in SLO.
*Check:* the drawer opens on `POST /v1/payments` over the Error table. Cancel leaves the table. Change the budget to 1%, Save: the burn reads 6.2×, the row is On track and rule 9011 is Normal. Undo: it is Firing again. On the rule page, Open endpoint lands on the Detail tab of the same endpoint.

**J10. A shared link that is wrong.** `/service/order-service?tab=detail&endpoint=POST%20%2Fv1%2Fpayments`.
*Check:* the address is corrected in place to order-service's first endpoint, and Back does not return to the wrong one. Pick another service: the endpoint goes from the address, and the section shows the new service's first.

**Everywhere.** Both themes; 900px wide; keyboard only (drawers trap focus and give it back, the segments take arrow keys, cells are buttons); no day-first date and no "min" for a duration; an edit in one browser tab's drawer never leaves half a target.

## 9. Tests

The builder's:
- `slo.test.js`: `countsBetween` is additive over split ranges, and across the minute/hour boundary; what 5.6 lets a test pin; latency shares ignore failed requests; no requests gives null, not 0; days, weeks from Sunday, months, year ends and a clock change; the record's edge; the table's order, burning fast above a lower budget left that is not burning, and ties by name; a service's state is its worst endpoint's; the notice lists exactly one objective, and bulk-sync's constant 20× is not it; an endpoint not counted is out of its service's share; the CSV has no unit in a number, names a service's worst endpoint, and follows a sort by each column in both directions, until that table is left. `keepRecent.test.js`: the cache stays bounded after 50 typed thresholds.
- `sloState.test.js`: D2's six rows, their rank, status and note; Missed outranks a fast burn; 7× and 6.4× round as D2 says.
- `targets.test.js`: the three levels, each blank, not counted at each level, seconds to ms. `targetDrafts.test.js`: every message, `parseNumber`, and a tick that agrees with the lookup whatever is stored. `budgetMenu.test.js`: the budget charts' ⋮.
- `sloUrl.test.js`: round trips, defaults omitted, clamping, `ALL`, unknown values, production's links open.
- `sloFormat.test.js`: month first in every date, a week across two months, a month of another year; the time left at 3 minutes, 48 minutes, 2 h 23 min and 3 days.
- `SloView.test.js`, `SloDrawer.test.js`, `SloSection.test.js` (static render, as `ServiceOverview.test.js` does; the section without a router): order, words, the partial heading, second lines, the notice's status, endpoint links carrying `endpoint=`, period cells drawn as buttons, no `NaN`, no `undefined`, every icon button named, no duplicate id with both receivers blocks open.

Landed with the foundation, and relied on here:
- `endpoints.test.js`: shares sum to 1 per service; names equal those `errors.js` uses; payment-service's figures equal `redEndpointsForWindow`'s; building it before or after the RED table changes neither.
- `route.test.js`: `serviceUrl` and `parseRoute` round-trip an endpoint with a space, a slash and a colon, on `tab=detail` only. `status.test.js`: the new scale's edges.
- `alerts.test.js`, `store.test.js`: ids 9011 to 9014 and their objectives; 9011 and 9012 fire, 9013 and 9014 do not; none fired three hours before; a rule's value equals `burnRate`; changing a default re-evaluates; save, remove and undo for SLOs and targets; a group an SLO uses cannot be deleted; an overlay saved before SLOs could be edited loads with its rules intact and `slos` and `sloTargets` at the seed.

No test compares today's markup with an earlier build: the data is made from the clock at load, so two runs never print the same bytes. Tests pin structure; the screenshot comparison in section 7 covers pixels.

## 10. Differences from production, and questions

**Changed on purpose.** One system in place of two (D1). A state, a budget left and how fast it is going (D2, D3). Worst first, all rows (D4). A mixed service has a verdict (D5). The current period is shown and labelled (D6). Request counts, real gaps (D7). Words in place of 0 and negative numbers (D9). One Save, with Undo and a warning before edits are lost (D10). Latency alerts and receiver groups (D12). Links out of the table (D14). Everything in the URL (D15). Numbers in the CSV, in the order on screen (3.8).

**Left out.**
- The environment select, which production shows only with more than one environment; the demo has one, so the env level of the defaults is not built either.
- Downtime budgets for each environment, service and endpoint. Production stores them and uses none of them (S8).
- Permission levels: the demo has one user.

**Known gaps.** payment-service's five endpoints are the RED table's and hold about three fifths of its requests, so its row counts fewer than its page does. The RED tab lists payment-service's endpoints on every service. Explore's metrics call two endpoints `/batch` and `/:id` where every other page says `/bulk-sync` and the bare route, so a link carrying one of those names opens the service's first endpoint. Off payment-service, the Slow Requests panel models an endpoint as flat at the figures on its cards, so its slow share follows the window's average and not the minute. The browser's Back with a drawer open leaves the page without asking, as it does from the Alerts drawers.

**Questions.** Each is built as recommended unless the answer changes it.
1. **Should Downtime also count the monitors?** Production counts only CubeAPM itself. An uptime objective on a monitor is what most readers expect from the word. *Recommended:* CubeAPM only, labelled plainly, because monitor SLOs would be a capability production does not have.
2. **Should `/slo` open on the tab that is in trouble?** Production opens on Latency. *Recommended:* Latency, so old links mean the same thing. The notice and the tab counts already point to Error.
3. **Should changing a slow threshold re-count the past?** The demo can. Production's backend stores only counts against the threshold of the time. *Recommended:* re-count here, and keep it on the list of things the backend must provide.
