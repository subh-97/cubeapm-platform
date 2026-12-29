# The Profiles pages

What a process spent its CPU, time and memory on, function by function, in
captures of five minutes. Sidebar → Profiles, `/profiles`: the list. One
profile is `/profiles/<id>` (flame graph, top functions, sandwich), two compared
are `/profiles/diff`, and a trace lists the profiles recorded while it ran in
its Profiles tab. They answer, in this order: which service uses more than it
did, on what, and since when. The design, with the reference model and the
stacks every figure is built from, is `docs/profiles/DESIGN.md`.

What follows is what is worth not re-deriving.

## The list is the trace explorer, given a third source

`ProfilesView` mounts `TracesView` with `PROFILES_SOURCE`
(`utils/profilesSource.js`), so search, rail, chips, fields and CSV are the ones
on Traces. The source is its own module, not part of `explorerSources.js`,
because it imports the profile data and Traces is in the main bundle.

The table stays newest first, like Traces and Logs, and nothing above the chart
ranks the services. There was a line that did, **CPU by service** (each service's
health, cores in use and change, worst first); it was removed on review,
2026-12-29, at the user's request. Which service uses more than it did is
answered by the table: `vs 1 hour earlier` sorts the largest rises first, and
the rail's `service` group narrows the list to one.

A payment capture's trace id costs a tenth of a millisecond to work out, and a
week holds thousands of captures. So ids are filled in for the rows that are
drawn, `trace_id:="…"` is answered by reading the time out of the id asked for,
and sorting or filtering by anything else never works one out
(`fillTraceIds`, `lookUpTraces`). That is why the bar offers only "equals" and
"exists" on `trace_id`: a pattern would work out every id in the range, which
held the page for 0.8 s over a week and 3 s over a month.

A pattern can still be typed, pasted or come in a link. It is refused
(`asksPartOfTrace`): nothing is worked out, the condition finds nothing (also
when negated, and whichever ids happen to be known), and one line above the
chart says to paste a whole id. The condition stays in the bar and the address,
so it can be corrected there and a reload says the same. A whole id is found
however it was put, `trace_id:4bf9…` included.

Three things in the bar are this page's alone, passed by the source
(`enterCommitsFreeText`, `quotedValues`, `translateQuery`), so that what is
typed into production's search box works here: Enter takes a plain word, quotes
around a typed value are not part of it, and a pasted production query is
translated. The other pages keep the bar they had.

Profiles are kept for 30 days (`KEPT_DAYS`). A longer range says where they
begin instead of drawing a year of them, and `vs 1 hour earlier` compares two
totals without building either profile, so sorting by it stays quick. A profile
is listed by when it started, so a range under 5 min 20 s can hold none; the
empty list says so and offers Last 15 minutes.

## Every figure is another page's figure

`data/profiles.js` invents no totals. Payment's CPU is the Runtime tab's CPU
Used % for that host over those minutes; wall time is requests × average
latency; its split by endpoint is Overview's Time consumed; lock wait is the
pool-wait part of the wall profile of the same capture; a profile cut down to a
trace is that trace's own server spans. `data/profileStacks.js` only says how a
total is shared out between functions, in two mixes, quiet and incident, and
`timeWindow`'s incident says how much of each. Change a service's latency or CPU
and its profiles follow.

Where a process ran is one table too: `data/serviceProcess.js` gives a service
its host, container and runtime, and both a profile's facts and a trace's
resource tags read it, so a trace and its profile name the same process. The
hosts are Infrastructure's, the Java version is the one Logs carries, and a
container id is made from how long before now its process started, so it
survives a reload.

Captures sit on each process's own five-minute grid and arrive 20 s after they
end. A process that restarted lost the capture it was in. So "no profile" always
has a reason, and `whyNoCapture` is the one place that finds it: the Compare
menu, the head, the trend's buttons, the sentence under a trend with a break in
it and the trace page's tab all ask it.

An id is production's shape, `<start ns>:<64 hex>`, and decodes. After a reload
an old id names the same capture at today's distance from the incident, and the
page rewrites the address in place.

## The flame graph

`components/shared/FlameGraph.jsx` draws a tree and knows nothing of profiles:
the caller says how a frame is painted, named and described. It is HTML boxes,
because their labels are text and their focus is real. It is a `role="tree"`
with one Tab stop: arrows move between callers and callees, Enter zooms, Escape
backs out one.

- **A click only zooms.** In production it also writes the search, and clicking
  the root leaves that search behind. Zoom is in the URL and pushes, so Back
  zooms out.
- The graph keeps its whole height while zoomed, and the zoom bar takes the
  caption's place, so the frame that was pressed does not move away from the
  pointer.
- Frames under 2 px are not drawn. They are there once their caller is zoomed.
- Boxes are indented with `text-indent`. Padding would hold a 2 px box open at
  8 px and make neighbours overlap.

## Colours are kinds, never severity

Hues come from `browserColor`. Six categories cover Java, Go, Node.js and
Python; production knows Java's prefixes only. Self share is one brand hue from
faint to strong, not yellow to red. A comparison is violet for more and cyan for
less, always with a sign in the text. No status colour appears on these pages.

## A total says what it is out of

"2 min 15 s" of CPU means nothing alone, so it reads `45% of a core` and `↑ 79%
vs 1 hour earlier`. From one minute to ten a time keeps its seconds, because a
tenth of a minute hid the change printed beside it. One line may follow that names the function behind most of the
change. `biggestMove` (`utils/flame.js`) decides, and says nothing unless one
function carries most of it: tuned against 40 load times, so change its
thresholds only with that test beside you.

The heading, the trend and the graph name what is being shown, not the type of
the profile: `alloc_space` of a heap profile reads "Allocated", never "Heap in
use" (`measureOf`).

With endpoints picked, the change is measured on those endpoints and the trend's
title says it is of all of them. With a trace picked there is neither: one
request has no hour before.

## Comparing

The sides are **Baseline** and **Compared** in every word on the page, and every
change is measured from the baseline. So nothing becomes false after Swap, or
between two hosts. The open profile is always the compared side. Compare with
lists each choice with the time it found, and one that does not exist is there,
disabled, with the reason.

A frame is as wide as the larger of its two sides plus its children, so a child
never outgrows its parent. A change under 1% of the total, or under 5% of the
frame, is drawn as unchanged: two quiet captures of one service differ that
much. **Per request** divides each side by what it served, because more traffic
is not slower code; it is offered only for what requests use up, not for what is
held, like a heap.

## State

All of it is the URL (`utils/profilesUrl.js`), in production's keys, plus
`sort`, `zoom` and `per`. A tab, a zoom, a function in focus and a trace push;
refinements replace, and so does a baseline picked on the trend, or Back would
step through every point tried. `NOT f:in(…)` and `f:in(…)` are translated on
the way in, because the bar here does not read them. A value that cannot apply
(an endpoint without samples, a zoom that names no frame, a trace on a type that
carries none, a sort by total while several types are listed) is dropped from
the address.

A link is a link only if its address says everything it does. Errors, Traces and
Runtime under `View these 5 minutes in`, and a profile's Host, also set the time
range or a panel that no address holds, so they are buttons. Runtime is offered
for payment-service only: that tab draws payment-service's hosts whichever
service it is opened on.

A button that removes itself (Show all samples, Clear search) hands the focus to
the tab or field it belonged to (`useKeepFocus`).

Going to another capture keeps how you look (tab, sample type, colours,
grouping) and leaves behind what you looked at. The profile page has no `key`,
so Next capture stays under the finger that pressed it. At either end the button
is `aria-disabled` with a reason, never `disabled`, which would drop the focus.

The list's own search travels in the history entry (`state.list`), so
`Profiles` in the crumbs returns to the list as it was left.

## The trace page's tab

`cpu` and `wall_time` open cut down to the trace, because their samples are
taken by thread. The others are recorded for the whole process and say so. It
starts on the whole trace; narrowing to a span is a choice. A trace whose
capture is still running says when it will be uploaded, and one whose capture
was lost to a restart says that.

## Different from production

- No JVM Health tab, environment picker, download, Create Alert or Explore.
- `samples` is the real number of samples; production's list shows 150 on every
  row. Total, `vs 1 hour earlier`, the change line, Per request,
  Largest changes, other hosts in Compare with, and the capture buttons are new.
- The trend plots the profile's own value. Production plots the number of
  sample records, which is flat.
- Diff is not a tab of a profile; Compare with opens it.
- A plain word in the search does not look through trace ids; `trace_id:=` does.
  Part of an id is refused with a line that says so.
  A phrase matches whole tokens, as on every page here, so `service:"payment"`
  finds nothing and `payment` finds payment-service.
- A plain word finds what contains it. In production `cpu` finds nothing.
- An empty range says why it is empty and offers a longer one; a range past 30
  days says where profiles begin.
- `Group by` is on every view and the comparison, not on the flame graph alone.
- `cubedemo-web` has no profiles, and nothing here names Kafka, since no service
  in the demo uses it.

## Known gaps

- Errors and Explore show a second version of payment-service on a fifth of its
  traffic without tying it to a host. Profiles shows one version everywhere, so
  the two cannot be compared.
- Only payment-service's profiles are split between endpoints by its own request
  and time shares. Other services' split follows their stacks' weights.
- Services other than payment-service carry a trace only on captures of the last
  hour.
- A payment trace id taken from the list finds its profiles until the page is
  loaded again. The list then names another of that capture's requests, so
  `trace_id:=` with the old id, or a reloaded address that holds it, finds none.
  The trace itself still opens.
- Seeded traces give Go, Node.js and Python services some Java-flavoured span
  tags (library and controller names), though their runtime tags are now right.
- Tab in the search bar takes a suggestion each time, so it never leaves the bar;
  Escape first, then Tab, does. The bar is shared by five pages and is older than
  this one.
