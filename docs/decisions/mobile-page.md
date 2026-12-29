# The Mobile page

A top-level page at `/mobile` (sidebar → Mobile) on what the phones running the
Cubedemo Shop app saw of it: crashes, freezes, the requests it made and the ones
that failed, by device, OS and release. It keeps production's eight tabs and its
URL keys, in the Browser page's frame. The study of production and the signed
design are `docs/mobile/DESIGN.md` (decisions D1 to D17, defects R1 to R38).

What follows is what is worth not re-deriving.

## One population, and Mobile Traces' volume

Production counts each tab with a query of its own and gets three crash rates
for one hour. Here every figure is a share of one set of sessions. The Mobile
Traces generator can tell 4,096 sessions apart; `data/mobileSamples.js` builds
them twice, on a quiet day and inside the outage, and `data/mobile.js` mixes the
two by how much of the outage a bucket holds. A filter is a subset of the same
sessions, so any filter works on any tab.

How many sessions, refusals and failures a bucket holds is Mobile Traces' own
histogram (`mobileVolumeForWindow`): **failed requests + crashes + ANRs is its
`warn` + `fail`, exactly, in every bucket.** Whole things are dealt out as whole
numbers (`deal`), never rounded apart, so every column adds up to its card, and a
filter plus its opposite is everything. `mobile.test.js` holds both.

Two things follow that look odd and are not mistakes. Healthy traffic breathes
with the day and quiet failures do not, so a day's error rate depends on the hour
it is read. And Razorpay has about 140 calls an hour, so one that waits 40
seconds for nothing moves its mean by 300 ms, sometimes past Stripe's.

Crashes and ANRs are events, each a session placed so that it dies at that
second. A row's id rebuilds the whole session (`mobileFatalSample`), which is
what the crash page's stack, sample and event trail are read from. Each has its
own launch: `dealt` sets one session aside for it, in its bucket and on its
phone, before it shares out the rest. Placed apart, a narrow scope had buckets
with a crash and no launch, and a crash rate of 200%.

An event is timed when it was recorded, and a request is recorded when it ends.
In a session that ends in a crash or a freeze a request takes its time: the tap
that sent one that waited 56 seconds for nothing is 56 seconds before it, and
its trace starts there. In every other session requests load while the visit
goes on, and their length moves nothing.

## Definitions, said on screen

Crash rate is sessions that crashed out of sessions. ANR rate is Android sessions
that froze out of Android sessions; with only iPhones in scope it is "—", and the
cards say iOS has none. HTTP error rate is failed requests out of requests. A
user is a device. Crash-free users is over the **whole range**, so it falls as
the range grows; its card says so and its line is the running figure.

Only those three rates are judged, by `MOBILE_THRESHOLDS` in `status.js` (1% and
4%, 0.5% and 2.5%, 3% and 8%). The backend's 1% and 3% would paint a quiet hour
red: phones always lose some calls. Crash-free users has no status, because it
depends on the range's length.

## Phones and services disagree, and the page says why

At an hour phones fail about 24% of their calls to `/v1/payments`, and
payment-service's own page says 5.8% for the same endpoint. Both are right: the
gateway answers for calls the service never handles. So wherever a reader can
leave for the service, one sentence says what the service itself failed and why
the phones count more (`backendSentence`). The link is that endpoint's Detail
tab, a real address, and the figure is `endpointFiguresForWindow`'s, the number
the reader lands on.

## The URL is the state

`utils/mobileUrl.js` reads and writes production's keys: `service`, `tab`, `sv`
(the release), `filters`, `section` and `endpoint` on External, `crash_location`,
`anr_description`, plus ours for the search, the view, the grouping, the picked
row and the sample. `MobileView` holds no copy of it and corrects the address in
place to one spelling. Opening something pushes; narrowing or rearranging
replaces, so stepping through samples leaves one Back to the list. Errors opened
with a search in its address is a link to some of the failed requests, so it
opens scrolled to their list: the cards above it are the whole app's.

An address the app never calls (`section`, `endpoint`) has no figures: the cards
read "—" and the strip says the app does not call it. With a path picked, Graph
draws its endpoint's paths, so the line picked out is what the cards count.

Six selects cover the filters a phone has. A link may filter by a field Mobile
has no select for: the page opens without it, and a toast names it and offers the
same query in Mobile Traces. Left silent, the reader would take the whole app's
figures for filtered ones. `!=`, `in` and `!in` are honoured and shown in words,
except on the release, which is one value (`sv`): the toast then says what was
asked, "every release but 4.2.8", and not that Mobile has no release filter.

## A hand-off lands on what was counted

Mobile Traces shows a sample of a few hundred rows, so "payments that failed with
503" could find none, and its graph could only guess how many there were. It was
then answered here for the queries Mobile's links ask, and guessed for all
others, and the two disagreed: a record of the page's own list was gone when
filtered by its own crash location, and one reached by a link when filtered by
its own span id.

So there is **one set of events for a window, and every query is a filter over
it**: `mobileExactFor`, in `data/mobile.js`, which the explorer reads as its
source's `exactFor`. `eventsOf` lays the set out once: the page's own list record
by record, the crashes and ANRs one by one, and for everything else how many of
each kind fell on each kind of phone in each bucket, with the seconds and the
real records that stand for them. None of that depends on the query. What
follows from it:

- the figure that was pressed, the count over the list and the graph's Total are
  one number, for any query;
- a condition added never adds events, and one taken off never loses any;
- a record is still there when narrowed to any value of its own;
- an answer depends on the query and the range, never on what was listed before.

The list is every matching row of the page's own, made up to 50 with the newest
of the rest, and says so ("50 of 1,314 events"; "66 of 14,002" where 66 of the
page's own match). The rail's ticks narrow the same count.

**The page's own list is seated in this page's tables** (`seatPlain`). Its few
hundred records are whole visits that the figures here did not know of. Each
request, failure and launch among them now takes the place of a dealt one of its
kind. Where its kind of phone had none, the phone most like it lends one, by
platform, release, OS and device first, so no table moves; for a rare failure two
phones trade another failure back. Its crash and its freeze are two of the ones
counted here. The cost is small, and no total or table of the unfiltered page moves by it: at
the same clock as before, a device's line can be one request off in a minute, its
mean response time a tenth of a millisecond, and under a Country or Connection
filter a count up to three.

**A visit is asked for by its id.** A session, device or span id holds the
visit it belongs to and the record's place in it (`readShortId`), so it is built
again from the id and listed whole, wherever the id came from. The demo's hour
is rebuilt around the clock at every load, so in a tab opened a minute later the
visit is as long ago as it was, not at the same time. A visit's other records
need not be among the counted ones, which is the one place the set is not
closed. A value read off such a record still finds something once the visit is
let go of (`besideAt`, `oneLike`).

Each row is a real record. The two populations are sessions with the outage
settled, none of it or all of it (`calm` and `outage` in the generator), so a
request that was counted can be built again from its id, at whatever moment its
bucket gives it, with the answer it was counted for. The screens, taps and app
events of a phone, which no figure of Mobile's counts, are dealt out of what the
histogram has left, so a device's events and everyone else's are the whole graph.

A condition goes to whom it can be asked of (`counted`): a kind of phone, a kind
of event, or, for what a record has of its own (a duration, a cart's value), each
record that stands for some of them. The last is the slow one, up to half a
second over a week. `mobileSamples.test.js` walks every link of every list at
5m, 1h, twenty minutes of the past and 7d, with and without filters, row by row;
every record of the page's own list by every kind of value it has; and the
records of a link's list, narrowed and widened again.

## Reused

`SummaryCard`, `MetricPanel`, `LegendLineChart`, `SortableTable` (its `tree`
holds External's paths), `ScopeBar`, `ErrorGroupsPanel`, `ViewTabs`,
`ServicePicker`, `FilterSelect` and the chart modal. What they gained is optional
and changes nothing where it is not passed:

- `MiniChart` and `SummaryCard`: `whole` (a count has no gridline at 0.75) and
  `ceiling` (crash-free users hangs from 100%, where an axis from 0 is a filled
  block).
- `LegendLineChart`: `legendSearch={false}` for a legend of two fixed rows.
- `MetricPanel`: `searchPlaceholder`.
- `ErrorGroupsPanel`: `whereTitle`, `renderUnder`, `textOf`, `emptyText`.

A line keeps its colour in every range: it is keyed on `nth`, the row's place
among all the app's endpoints, kinds, devices or releases, not on its rank.

## Every difference from production

Section 10 of the design lists them. The ones a user will notice: the app opens
instead of asking for one; a crash's stack, sample and trail are on the page; External's paths open
under their endpoint and link to the service behind them; every change against
the period before is always on.

## Removed on review

Overview opened with a box, "What needs attention": the calls failing badly and
the newest release when it crashed more than the last. The user took it off on
2026-12-29. The same facts are one press away: HTTP error rate opens Errors,
where the failing calls lead, and Crash rate opens Crashes, where a crash only
the newest release has carries its "New in" chip.

## Known gaps

- Alerts and Explore have no Mobile source, so those menu items say so.
- In Mobile Traces, a visit is listed whole though only some of its records are
  counted. Over a quarter of an hour or less, with three or more filters on its
  phone as well, taking the session filter off can leave fewer events than the
  visit had.
- A query for one moment (`timestamp`), pasted into Mobile Traces in a tab opened
  later, can find nothing: that load's hour was dealt out again.
- A range or a pattern asked of a moment or an id in Mobile Traces (`timestamp`
  after, `trace_id` starting with) is answered by the page's own list and the
  crashes and ANRs only. Such a value is known for a record, not for a count.
- The rail's figures in Mobile Traces count the rows listed, so ticking a value
  that says 2 can show 124.
- Statistics run over a query there (`stats count()`) read the rows listed, 50 at
  most, and not the count above them.
- `data/mobile.js` loads with the main bundle, because Mobile Traces' source asks
  it. The page itself still loads apart.
- A production stack has 25 to 40 frames; the demo's have 4 to 6.
