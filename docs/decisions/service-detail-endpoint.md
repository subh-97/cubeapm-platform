# The Detail tab is about the endpoint in its heading

`/service/<id>?tab=detail&endpoint=<endpoint>` draws one endpoint of one
service. Its cards have read the endpoint catalogue (`data/endpoints.js`) since
the SLO work, but everything under them was still payment-service's: the
drilldown, the trend charts, Hits per request, Requests with Errors and
Infrastructure Correlation. order-service's `POST /v1/order` said p90 188 ms and
0.6% errors over charts at 900 ms and 15 to 20%, and payment-service's own five
endpoints all had the service's 340 ms drilldown under cards of 80 to 590 ms.
Now every panel describes the endpoint and the service on screen, over any
window, payment-service's included. Its service-wide panels, with the published
figures, are Overview's.

What follows is what is worth not re-deriving.

## One source

`EndpointTab` asks `endpointDetail(service, endpoint)` (`data/endpointDetail.js`)
for one object of functions of a window: `drilldown`, `bands`, `hits`, `errors`,
`hosts` and `hostSeries`. It returns the same object every time it is asked. A card's
Compare is memoised on the function it was given (`perWindow`), so a fresh
closure per render would rebuild the comparison on every hover.

## A card and the chart under it sample one profile

The catalogue describes an endpoint by profiles, not figures. A card reduces a
profile over the window and a chart samples the same one, so the mean of the RPM
chart is the RPM card, and likewise Error %, Avg and p90. `windowSeries`,
`windowMean` and `windowQuantile` do all of it; nothing here has numbers of its
own. `endpointDetail.test.js` reduces every chart's own points and holds them to
the cards for every endpoint, over 5m, 1h, 24h, 7d, Today and the hour a day
earlier that Compare draws.

- **The bands on the trend charts are the builds.** payment-service's endpoints
  have the deploys Overview paints, each owning the same minutes
  (`versionBandsOf`), so the two tabs change colour together. Everywhere the
  demo names a version for the other six (Errors, Traces, Explore) it is
  `v9.10.1`, so they have one band.
- **Apdex** is computed, because no page publishes one. It is the share of
  requests under 300 ms (the default in the service settings drawer) and half of
  those under 1.2 s, over the same log-normal minute Slow Requests draws, times
  the share that did not fail. A bulk-sync call therefore reads about 0.03. That
  is what a 300 ms threshold says of a call that takes 3 s.
- **Error % has two decimals under 1%** on the card, as the host row beside it
  and the SLO page have. Over 24 hours payment-service's status route fails
  0.02% of its requests, which one decimal printed as 0. The RED table keeps its
  one decimal. A share too small for two decimals reads "<0.01%" on the card, in
  the host row and on the chart's tooltip. On a day without the incident the same
  route fails 0.003% of its requests, and the panel below lists the ones that
  did. The number underneath keeps four decimals there (`roundShare`), and a
  host chart's axis prints them (`shareTick`), or every tick would read the same.

## Where the time goes: `data/serviceCalls.js`

One static table says what one request of each endpoint calls, how often, and
for how long. Three things read it: the drilldown's layers (the calls, grouped
by what they call), Hits per request (their list), and the trace of a slow
request (the calls one after another). They cannot name different calls.

**No call is new to the demo.** A call is listed only where another page already
shows that service making it: Home's service map, the traces of its failures on
the Errors page, the PostgreSQL rows on its DB tab, or Explore's client metrics.
`serviceCalls.test.js` reads those four and checks each call against them. A
page that leaves a call out does not contradict it. Where two pages name
different databases, the service map decides, which puts notify-service on
MongoDB.

**App / internal is the remainder.** The layers always add up to the endpoint's
own average, so the stack's top is the Total line and the Total is the Avg card.
Overview's stack stands above its Total, because the published figures it draws
overlap. These calls run one after another.

**payment-service's calls are not in the table, but for Stripe.** Its DB and
External tabs list the others with the endpoints that make each, so they are read
from there: a caller's requests a minute over the endpoint's own is its hits, and
the row's average, incident included, is its time. An endpoint makes 4 to 20
calls, against the three rows the panel used to show for all five. Hits per
request scrolls in its tile past seven.

**Stripe is on neither tab, and in the table.** The Errors page has capture and
create timing out on `POST api.stripe.com/v1/charges`, and Traces, Explore and
Profiles have payment-service calling it, so the two endpoints that fail there
call it here. Every capture charges a card, and 68 creates in 100 do, the ones
that capture at once. That is how the Errors page splits the cards Stripe
declined, 70 to 30. A charge takes 24 ms, as on the profile page, and the
incident does not touch it. It came out of App / internal, so no other layer and
no Total moved.

**The wait for a Redis connection is Redis's.** The DB tab's Redis rows are the
commands, under 10 ms each even at the worst of the incident, while the
endpoints' averages rise to eleven times what they were. What gave out is the
connection pool, so what the endpoint's average gained and its calls do not
account for is the wait for a connection (`poolWaitMsAt`), and it is added to
Redis. In a request's trace it is on the first Redis call. So Redis leads the
drilldown from the pool running out on, on the three endpoints that carry most
of the traffic: 211 of 380 ms at Last 1 hour on `POST /v1/payments`, beside the
210 of 340 ms Overview publishes for the service. `PATCH /v1/payments/:id` and
the status route are mostly MySQL statements, which the DB tab has slow in the
incident too, so there MySQL is a little ahead of Redis (117 against 86 ms, and
37 against 27).

**A call into another of our services takes that service's time.** It is hits ×
the callee's average at that moment, incident included. order-service calls
payment-service on 14 requests in 100 and shipment-service on 9, which is what
their published averages already implied: 0.14 × payment-service's rise is
order-service's rise. So the drilldown shows the incident arriving through
payment-service, and nothing else in the stack moves.

**PostgreSQL's hits are the DB tab's.** They are the tab's calls a minute over
the endpoint's requests a minute, held to within 8% by a test.

**Colours** come from `infraColor`, by the target's place in the service's fixed
order. A target keeps its colour from one endpoint to the next, and no layer is
a status hue. On Overview payment-service's Redis is red and its own work green,
which are severities, so here they are cyan and indigo; Twilio is the same blue
on both. If the reader has isolated a layer the next endpoint does not
have, nothing is isolated.

**A layer's button goes to what answers the call.** A call into one of our
services opens that endpoint's Detail tab, MySQL opens the MySQL source in
Infrastructure, and PostgreSQL opens Query Insights. A third party, MongoDB
(which Infrastructure has nothing for) and the service's own work have no
button. It never goes to the External or DB tab of the other six services,
which list payment-service's calls. On payment-service those two tabs do list
the calls, so its layers open them, all but Stripe's.

## The lists

- **Requests with Errors** is the newest five of the Errors tab's own samples
  for that endpoint, across its groups. A row's trace is the one that tab opens.
  Where the Errors tab counts none (analytics-service and demo-nodejs-service)
  the panel says "No failed requests in the last 1 hour", in Slow Requests' own
  empty state. Rows are dated and named as Slow Requests' are.
- **A failed request makes no call Hits per request does not list**, and fails in
  one of them. `errors.js` takes the query before the failure from
  `serviceCalls.js`, the first the endpoint makes. Where no connection could be
  had, the span and the stack are of a statement it does make: `GET /v1/order`
  waits for a connection under `findById`, not `save`, and a create that found
  the database refusing was saving. The incident's failures are the wait for a
  Redis connection. A quiet day's are a timeout or a refusal of a call the
  endpoint makes: Stripe, Google Maps, Twilio or its database.
- **They are not in Slow Requests**, which says so in a line over its chart. One
  that waited 30 s for Stripe is far past anything there, and that list is of
  requests that answered.
- **Slow Requests** was already the endpoint's, but modelled on a flat line and
  with payment-service's trace inside. It now reads the endpoint's profiles, so
  its rate and incident match the charts above it, and its trace is the
  service's own. A call made by a share of the requests (payment-service, by one
  order in seven) is in the slowest that share of each minute, because the call
  is what made them slow.
- **Infrastructure Correlation** is, for payment-service, the three hosts
  Overview lists, with Overview's CPU and memory. Each takes the endpoint's
  requests, latency and errors in the proportions published there, so by request
  the rows average out to the cards, and the host that is worst on Overview is
  worst here. For every other service it is one row: the host Infrastructure and
  Errors put the service on, with the endpoint's figures and that host's CPU and
  memory. order-service has no host row on Infrastructure. It shares
  shipment-service's host, where its pod runs and where Errors puts it.

## Known gaps

- **The Overview, RED, External, DB and Runtime tabs** of the other six services
  are still payment-service's under their own four cards. The one exception is
  the PostgreSQL rows on order- and shipment-service's DB tab. Overview's
  drilldown is the service-wide one, and its layers still open the External tab,
  Redis and MySQL included.
- **payment-service's requests run on four hosts and this panel lists three.**
  Its Runtime tab and its requests' traces have `ip-10-0-130-150` as well, which
  Overview's Infrastructure Correlation does not.
- **The Host and Version filters** above the tabs are fixed lists and filter
  nothing on this tab.
- **Slow Requests' latency axis** can print its first two labels over each other
  when the range of latencies is narrow, as on `POST /v1/notify/bulk-sync` at
  1440 wide. The first label is left-aligned and the axis does not allow for it.
- **The External tab does not list Stripe**, though two of payment-service's
  endpoints call it here. Its rows are the published ones, so Stripe's layer has
  no button.
- **Profiles shows a Redis lookup in order- and shipment-service's GET** that no
  other page has, so it is left out here.

## Tests

| File | What it pins |
|---|---|
| `data/endpointDetail.test.js` | Every chart's points reduced to its card, for every endpoint and window; the stack against the Total; Redis leading `POST /v1/payments` through the incident; payment-service's bands against Overview's; one colour per target and none a status hue; what each layer opens; the host rows; error rows against the Errors tab; a failed request's calls against Hits per request; one stable object per endpoint |
| `data/serviceCalls.test.js` | Every call shown by another page, payment-service's against every caller row of its DB and External tabs, Stripe's against the Errors page, PostgreSQL hits against the DB tab, time left for the request's own work at any point of the incident, the pool wait, the incident arriving through payment-service |
| `data/endpoints.test.js` | Error % to two decimals under 1% and never 0 above it, and which services' endpoints add up to the service |
| `data/requestLatency.test.js` | Every endpoint's rate, p90, host and trace |
| `pages/ServiceOverview.test.js` | The rendered tab for every endpoint: its Total, its calls, its host, its dated failures and their traces, its layers' buttons, and nothing of payment-service's on another service |
