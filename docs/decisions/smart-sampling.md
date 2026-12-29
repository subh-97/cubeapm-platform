# Smart sampling

A page at `/traces/sampling` (the Sampling button in the Traces page's bar) that
answers, in this order: how little of the traffic is kept as traces, what it is
kept for, whether anything worth reading was lost, and what the two settings
would change.

What follows is what is worth not re-deriving.

## Production has the behaviour and no page

CubeAPM samples at the tail: it looks at a trace when it ends, and keeps it or
drops it. What it documents is two settings of the collector and one promise.

- `collector.sampling.disable`, default `false`. `true` saves every trace.
- `collector.sampling.error-count`, default `0`. How many error traces to keep
  in a sampling window of about five minutes, counted per service, API and error
  type. `0` is its dynamic sampling, which keeps some of every kind of error.
- Metrics are counted before sampling, so no rate, error share or latency
  depends on it.

There is no screen for any of it. The whole page is ours: its layout, its words,
the four reasons as a list, and every number under them that the settings above
do not name. Nothing here is a claim about the constants production uses.

## Nothing on it is a volume of its own

`src/data/sampling.js` invents no traffic. It splits what other pages count:

- Requests, and how many were slow, are the SLO page's tally
  (`countsBetween`), endpoint by endpoint.
- Failed requests are the Errors page's Server side, and a "kind" of error is a
  row of that page: a service, an endpoint and an exception type.
- A decision is a request of the Detail tab's Slow Requests model or an error of
  the Errors page's, picked by that page's own code out of the range's last five
  minutes, so a kept one has a trace that opens with the duration and the status
  its row prints. At Last 5 minutes these are the errors the Errors drawer steps
  through. On a longer range the drawer places its ten over all of it, so the two
  name different ones.

In every bucket seen is the sum of its parts, dropped among them. That is how the
arithmetic is done and not only how it comes out, so more can never be kept than
was seen.

**What the other pages count.** Some figures look alike and are not:

| Where | Last hour | What it is |
|---|---|---|
| Requests seen, here | about 326k | Requests to the 21 endpoints of `endpoints.js`, as on SLO |
| Failed requests, here and on Errors (Server) | 988 | All of them, before sampling |
| Traces kept, here | about 15.6k | Requests whose trace was kept |
| Traces | about 175k | Spans, and some 33k span events, of the traces that were kept |
| Explore, counting spans | about 140k | Spans alone, of the same traces |

A kept trace comes to about nine spans in that hour and twelve in a day, which is
the size the traces themselves are. A test holds the two pages to that. So a
count on Traces or in Explore is a count of what was kept, as in production, and
a rate on a service page is not.

payment-service's five published routes are three fifths of the rate on its
service card, on this page as on SLO: 16.5k requests here against 27.2k there.
The rest are in no list, with no latency and no errors to split, so a row for them
would be made up. Requests seen says in its hover text that it counts the
endpoints listed below, and the table's Requests column that a service can answer
others.

**So the page claims less than the design's sentence did**, which was that no
figure on any page depends on sampling. A count of traces does, three of the
page's own cards included. What it says is production's promise and no more:
rates, errors and latency do not.

**A request is judged at its own endpoint.** Production's setting counts per
service and API, so this page does too: a call from order-service to
payment-service is a request of both, and has a row in both. A page that counted
whole traces could not say what was kept of payment-service, which is what
somebody opens it to ask.

## Four reasons, asked in order

A trace has one reason, the first that fits. A failed request is judged as an
error and nothing else, the SLO page's rule that failed is not also slow.

- **Error.** The first ten of a kind in a window, then fewer the more it repeats:
  `10 (1 + ln(n / 10))`, so 58 keep 28 and 1,000 keep 56. It grows by none or one
  with each error, which makes it a rule for errors as they arrive as well as for
  a finished window: the nth is kept when n of them keep one more than n - 1 did.
  "Kept" in the list and the totals in the table are that one function.
- **Slow.** Over the endpoint's own usual 99th percentile, with the incident left
  out of "usual". All of them. Errors of one kind say the same thing again; two
  slow requests seldom waited for the same call. This is not the Detail tab's
  "slow", which is the window's slowest tenth. That list has to have rows on a
  good day. This rule has to stay quiet on one.
- **Rare.** An endpoint asked less than 500 times in a window would leave the
  steady sample with fewer than ten, so it is topped up to ten.
- **Baseline.** One in fifty of the rest, so normal is there to compare with.

Together they keep about 3.3% of a quiet hour, 4.8% of an hour with the incident
in its last 22 minutes, and a quarter of payment-service in that hour. Nobody
turned anything up: more requests failed, and more were slow. That rise is the
page's whole argument, and no rule here is a different one during the incident.

The windows are counted back from the end of the range, so the newest is a whole
one and "28 of 58" is out of five minutes. Where a chart's bucket holds several
windows, its errors are spread over them evenly. The ones only the incident throws
are spread as the last hour's minutes threw them, whatever the bucket: the rule
bends, so the same outage spread evenly kept 121 of a kind over six hours and 128
over three. Now every range that holds the incident drops the same errors of it,
and a wider one never keeps fewer.

## The page

**Error kinds and failed requests are two figures with two names.** The card is
Error kinds kept, 29 of 29, and the table's column Failed requests kept, 116 of
235. Both were "Errors kept" once, and 100% over 116 of 235 read as a
contradiction. The promise is that every kind has a trace, not that every repeat
has one, so the card is full under every setting. A card with the share of
requests would fall as an incident got louder and read as a loss. Its hover text
has that count.

The cards are bare: a label and a figure, with no more than a unit after it. What
a figure is out of and the previous period are in the hover text.

**The strip is to scale and the chart is not.** Kept against dropped is one bar
of the full width, because "most of it is dropped" has to be seen and not read.
On that scale the four reasons would share the bottom twentieth of a chart, so
the chart draws the kept alone, on their own axis. What was seen in a bucket is
in its tooltip. A second axis for it would have set two scales against each other
in one plot.

It is bars, as the graphs on Traces and Errors are. The newest bucket is seldom a
whole one, and as an area its short count fell off a cliff at the right edge, just
where the incident is.

**No reason has a status colour**, errors included (rule 2). Purple, teal, slate
teal and blue, from the Browser palette, chosen so that every pair of them stays
apart, for colour-blind readers too, on both cards. Checking neighbours alone had
let Error and Rare be two shades of one purple, which read as one reason drawn
above and below Slow. The steady reasons are at the bottom of the stack, so what
an incident adds stands on top of them. The one status hue on the page is an HTTP
code's.

**Latest decisions is a digest.** At ninety requests a second the newest eight
are the same tenth of a second, all dropped for one reason. So it takes the
newest of each reason, two of what failed and two of what was dropped, and its
header says so. Every row has its time, and on a range that ended earlier the
header says the five minutes are the range's. A dropped row is not a link and says
why: nothing is left of it but what is counted. An error the Errors drawer steps
through at Last 5 minutes is never the one named as dropped, because it opens
there.

A Rare row says what the rule does, up to ten every five minutes, and not how
often the endpoint is asked: "95 requests a minute" beside the word is no reason.

**By endpoint is worst first** by the share of requests that failed or were slow,
not by the share kept. By share kept, the quietest endpoint would lead on every
good day, for being quiet. The line beside its title says how slow and repeated
errors are judged. The design had it say that the sampler learns and adjusts;
nothing on the page shows that, and production documents no such thing.

## The settings

Production's two, in a drawer, each with its configuration key under it. They are
this browser's (`samplingSettings.js`, localStorage, picked up by another tab),
because in production they are the collector's configuration and not something a
page writes. The drawer says what the choice would have kept of the range the
page is on, beside what is kept now, before anything is saved. Saving is one change with one Undo.

Both the drawer and the page work the settings out over a past they did not
decide. The drawer says a change applies to new traces only, and with any setting
but the defaults the page says the range is shown as these would have kept it.

With sampling off the page has one reason, "Sampling off", and kept is seen. It
is not called "Not sampled": in tracing a sampled trace is one that was kept. The
other figures do not move, which is the sentence at the top of the page.

`service` and `drawer` are in the address. Production has no keys to match.

## What it does not do

- **Traces, Explore and the rest do not read the settings.** Turning sampling off
  makes this page keep everything; Traces goes on listing what the default keeps.
- **The Errors page and Slow Requests do not ask the sampler** which of their
  samples were kept. Every row there opens a trace, where production's would
  offer only kept ones.
- **No saving in money or storage.** It would need a price or a size per span,
  and we have neither.
- **It does not explain a kept trace on the trace's own page.** We have not seen
  production write a reason on a span, so none is made up there.
