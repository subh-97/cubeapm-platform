# The SLO page

A page at `/slo` (sidebar, SLO) that answers, in this order: is any objective in
trouble now, which endpoint is it, how much budget is left and for how long, did
we meet our targets over the last days, weeks or months, and what the targets
are. The Detail tab of a service carries the same answer for one endpoint, under
"Service level objectives". The study, the design (D1 to D17) and the walked
journeys are in `docs/slo/`; the addresses below are production's, with our own
keys added.

What follows is what is worth not re-deriving.

## One tally, read four ways

Production has two SLO systems that do not know of each other: `/slo` judges
finished periods against targets from its Settings, and the service page's burn
charts judge a rolling 28 days against objects set in another drawer. Here one
resolver decides (`utils/slo/targets.js`: the endpoint's own SLO, then the
service's default, then the default for all services) and one tally counts
(`data/slo.js`: requests, failures and slow requests per endpoint per minute).
The table's cells, the budget left, the Detail tab's charts and the burn-rate
alert rules (`burnRate`) are four readings of it. A figure that disagrees with
another on these pages is a bug, not a rounding.

A level that says "not counted" ends the search and lends none of its numbers.
So with All services off, a service that set only how slow is slow has nobody to
say how many may be: it is not counted, and the row says that came from All
services. It used to borrow the switched-off budget, while the drawer showed it
as counted.

Two consequences:

- **Changing a target re-counts the past**, threshold and budget alike, and both
  drawers say so. It is the only reading in which a row can be compared across
  its columns.
- **A burn rate counts requests**, where it used to average minutes, so rule
  9011 reads about 62× where it read 55×.

`budgetSpentSeries` hands the chart unrounded values. Rounded to two decimals,
the chart's figure and "left" beside it could add up to 100.1%.

## The verdict is on the 28-day budget, and says how urgent it is

Missed, At risk, On track, Not counted (`utils/slo/sloState.js`), worst first.
"At risk" is one word for three cases, and the colour and the second line
("Burning 62× too fast") part them. Burning is the alerts' own condition, both
windows of a pair over the pair's factor, asked of every endpoint whether or not
its alerts are on. `burningNow` and the rules read the same function, so the page
cannot say one thing and the alert another.

A period's cell is a different question, "was that day within target", with its
own colour (`statusForBudgetSpent`, amber from 75%). Today they do differ: the
capture endpoint's cell is amber while its state is On track. The ⓘ on Budget
left explains it. Colour never says it alone: a red cell reads "over target",
an amber one "close to target".

A service is judged by its worst endpoint, because pooling hides a broken small
endpoint behind a busy healthy one. So its row names that endpoint under Budget
left, and the endpoint's target too when that is its own. When it is the
service's, the target is already one column to the left. A service's period cells
are the pooled share, uncoloured, with "1 of 5 over" in red under them.

The pool is of the endpoints that are counted. notify-service leaves its
bulk-sync out of latency, and pooled with it the row read 1.5% slow beside a
99.7% budget, nearly all of it that endpoint's. The hover text names whose
requests the share is of, "1 of its 2 endpoints", and who is left out. When none
is counted there is no verdict to spoil, and they all pool.

The notice at the top is for news: a budget burning now. `POST
/v1/order/bulk-sync` misses the default latency target every day, because nobody
gave it one of its own. It leads the Latency tab and is not in the notice.

## The address is the state

`utils/slo/sloUrl.js`, on `browserUrl.js`'s model: production's `tab` and
`service`, and our `last`, `per`, `state`, `endpoint` and `drawer`. The page
parses it on each render and holds no copy. Changing tab or service pushes;
everything else replaces. An open drawer is in the address, so "Edit in SLO" on
an alert rule is a plain link, and Cancel leaves the reader on the table.

A header sort is the one thing left out, as in every table here. The page still
knows it (`SortableTable`'s `onSort`), because the CSV is the rows on screen in
the order on screen. The sort is dropped when its table is left (`sortOn`), as the
table drops it, or the file would keep an order the screen no longer has. Numbers
in that file are plain: units are in the headers. A service's line also names the
endpoint it is judged by, with that one's target, and counts the endpoints over in
each period: "At risk" beside a 1% budget and a 0.3% share explained nothing.

An endpoint's name is a real link to its Detail tab
(`docs/decisions/service-detail-endpoint.md`). A period cell is a button,
because it also sets the time range, which no address holds.

## The drawers

- **`SloDrawer`** is one endpoint: Inherited, Own target or Not counted for each
  objective, then its burn-rate alerts. "Edit SLO" opens it everywhere but on the
  Alerts pages, where the control reads "Edit in SLO" because it leaves the page.
- **`SloTargetsDrawer`** ("Default targets") is the defaults, one row each. A
  blank box shows the value it inherits. A tick shows what the table will say, not
  what is stored: with All services off, a service with no numbers of its own is
  unticked, "not counted, from All services". Typing its numbers counts it again,
  and pressing the tick asks for them. Pressed again with none typed, the service
  goes back to inheriting. Stored as left out, it stayed out when All services was
  counted again. Cancel asks only about what was typed or ticked, so a tick
  pressed twice is no change.

What the two forms do with a target is `utils/slo/targetDrafts.js`, apart from
the lookup, because it brings the alert editor's receivers with it and the lookup
is on every page that evaluates a rule.

Both are the Alerts settings drawer (`ConfigDrawer`), which gained one rule: focus
does not open on an element out of the Tab order, so a radio group opens on its
chosen radio. Production's 0 for "inherit" and negative for "leave out" became
words, and "With this target: ..." asks the tally again as you type, so a budget
of 95% cannot be saved unnoticed. Saving gives a toast with Undo. A save with
nothing changed closes and says nothing.

`NotifySection` stands twice in the endpoint's drawer, once for each speed, which
is what its `scope` is for: without it both blocks share their ids and focus on a
problem lands in the wrong one. Deleting a receiver group an SLO uses is refused
by the store.

## The Detail tab's section

`SloSection` uses no router hook: the service page is rendered without a router
in its tests, so every way out goes through `onOpenLink`. The two charts are
`CardChart`s on the page's range and crosshair. The dashed Budget line takes the
limit colour and not production's red, which is severity here. The range moves
only the charts; "left" is always as of now.

Their ⋮ is the section's own (`budgetMenu.js`, through `ChartMenuContext`).
"Create Alert" opens the SLO drawer at its burn-rate alerts, because what watches
a budget is those, and a rule made from the chart's title watched the error rate
at limits that are not the SLO's. "Explore" is disabled with the rule page's
reason: a budget is worked out, not stored. From the enlarged chart they do the
same, and it closes to make room.

**The Detail tab of the six other services changed on purpose** (D17). It listed
payment-service's five endpoints on every service. `data/endpoints.js` gives
each service the endpoints its Errors and Traces pages already use, and the
panels under the cards follow (`service-detail-endpoint.md`). payment-service
kept its five endpoints and their cards. The panels under those were the whole
service's, and now describe the endpoint too.

## The figures

One incident, 22 minutes old, and a flat history before it (D16). A last month
with a breach in it would contradict Errors, Traces and Alerts. The data is made
from the clock at load, so tests hold structure and wide bounds only. Shortly
after midnight "Today so far" is almost all incident. The time left ran from 44
to 166 minutes across the clocks tried. No test may pin either.
`data/slo.js` takes its targets as an argument and never imports `alerts.js`,
because the burn-rate rules there read it.

## Different from production

- One system in place of two, with a state, a budget left and how fast it is
  going. Production colours a cell and stops there.
- Worst first and every row, where it lists breached rows alphabetically and
  hides all after ten.
- The current period is shown and called "so far". Every share has its requests
  under it, and a gap is `-` with a reason.
- Latency has burn-rate alerts too, and receiver groups can be chosen.
- Every name and every period leads somewhere.
- Not built: the environment level (the demo has one environment), downtime
  budgets below CubeAPM itself (production stores them and uses none), and
  permission levels.

## Known gaps

- payment-service's five endpoints are the RED table's, and they hold about three
  fifths of its requests. So its row counts fewer requests, and fewer failures,
  than its page and Home do. The hover text says "requests to its 5 endpoints".
  The other services' endpoints add up to the service.
- The RED tab still lists payment-service's endpoints on every service.
- Explore's metrics call two endpoints `/batch` and `/:id` where every other page
  says `/bulk-sync` and the bare route. A link with one of those names opens the
  service's first endpoint.
- Back with a drawer open leaves without asking, as on the Alerts drawers.

## Open questions

Each is built as recommended (design, section 10).

1. Should Downtime also count the monitors? Built: CubeAPM only, as production,
   and the page says so.
2. Should `/slo` open on the tab in trouble? Built: Latency, as production. The
   notice and the tabs' counts point to the other.
3. Should a changed slow threshold re-count the past? Built: yes. The backend
   stores only counts against the threshold of the time, so it would have to keep
   latency histograms to do the same.
