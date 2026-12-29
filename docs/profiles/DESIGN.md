# Profiles: design

What we build for `/profiles`, `/profiles/:id`, `/profiles/diff` and the trace page's Profiles tab. Read `reference/production.md` first: R-numbers (defects), J-numbers (journeys) and the record shape are its. G-numbers are the study brief's binding decisions. "The foundation" is the one pass over the shared files that lands before any of the new sections is built; section 7 lists what Profiles takes from it and what is left to this section's builder.

Figures marked "measured" come from running the reference model of Appendix B against the repo's own data modules. The sketches and tables are one moment, a page loaded on Dec 28 at 14:02:26; the ranges are over 40 load times on four days (Nov 2, Dec 24, Dec 28, Jan 5). The figures move by a few percent with the minute the page is loaded, so tests pin the ranges.

---

## 1. The section in one paragraph

Profiles answers four questions, in this order. **Which service is using the CPU, and is that new?** (the list: every profile with its own total and its change on an hour earlier, which sorts largest rise first.) **Which code is it in?** (a profile: flame graph, top functions, sandwich.) **What changed since it was fine?** (Compare with, and the diff.) **What was my slow request doing?** (the trace page's Profiles tab, which opens a profile cut down to that one trace.) In the demo it tells the honest side of the one incident: payment-service's CPU is up 1.7 times, and the profile shows that the extra CPU is the cost of failing (stack traces being logged, connections being retried), not payment code; its wall-time profile shows threads parked in `JedisPool.getResource`, which is the Redis pool running dry; and it links to the Errors, Traces and Runtime pages, where that is explained.

---

## 2. Decisions

### D1. The list is the explorer with a third source, in a lazy wrapper
**Production** has a list of its own with the same rail, search, timeline and table as its other explorers. **We** mount `TracesView` with a new `PROFILES_SOURCE`. `ProfilesView.jsx` (lazy) wraps it, owns the URL and passes three optional props. The source lives in its own module, not in `explorerSources.js`, so the profile data stays out of the main bundle. What production's list does not have is switched off by the source's `features`: pipes (production refuses them), Live and Create Alert; there is no Explore datasource either. What it does have and the other explorers here do not, **auto-refresh**, is switched on, Off by default as in production. **Cost:** `TracesView` reads a dozen optional keys and props (section 6); a source that names none of them is drawn as it is today.

### D2. Newest first in the table; the ranking is a strip above the chart
**Removed on review, 2026-12-29** (the user's decision). The CPU by service strip below is not on the page, and `CpuByService.jsx` and `cpuByService` are gone. The table is still newest first; `vs 1 hour earlier` is the ranking, in one click on its header. The rest of this decision is kept as the record of what was tried.

**Production** is a log of uploads (R2). **We** keep the stream newest first, as Traces, Logs and MTraces are, and put the ranking in one line above the volume chart: **CPU by service**, worst first (`servicesForWindow` status, then CPU), each a capsule with its status dot, cores in use and change on the previous period. Picking one is the rail's `service` filter. It is `FilterChips`, which has no consumer today. This is how the page meets G6: the list that ranks is ranked worst first; the stream is a stream. **Cost:** one or two lines of height.

### D3. Every row says how much, and whether it rose
**Production** shows `samples` 150 on every row (R3) and no total. **We** add two columns, **Total** (the profile's own default sample type, in its unit) and **vs 1 hour earlier**, and make `samples` the true number of stack samples (R15). Four headers sort (R5). Columns keep production's set; the order puts what decides first, so runtime, size and source sit at the far right.

### D4. A row is a link; so is a trace id
A row is one `<a>` stretched over the row, so a click, Enter, and a middle or modified click all work (R1). The trace id cell opens the trace (R6); an empty one is a grey dash and no link. Finding a payment capture's trace costs a tenth of a millisecond or more, and seven days hold 6,043 such captures, so an id is worked out only where it is drawn or asked for (5.5): opening, sorting and filtering the list never read it for every row.

### D5. One truth: each figure is another page's figure
| Figure | Is |
|---|---|
| payment-service cpu ÷ 300 s | the Runtime tab's **CPU Used %** for that host over those five minutes |
| wall time | requests served in the capture × the service's average latency (RED) |
| wall time split by endpoint | the Overview's **Time consumed** (38, 29, 21, 8, 4) |
| wall time split inside a request | the Latency Drilldown's layers (Redis 8 to 210 ms, MySQL, Twilio, app) |
| lock wait | exactly the pool-wait stacks of the wall-time profile of the same capture |
| samples | cpu, wall and lock time ÷ 10 ms |
| a profile narrowed to a trace | wall = the service's server spans in it; cpu never more than the app's own time |
| endpoint names | the one catalogue, `endpointsOf(service)` in `src/data/endpoints.js`, which the Detail tab, SLO and Mobile read too |

**Cost:** wall time covers threads that are serving a request, which is what the agent records by default; idle pool threads are not in it, and the info tip says so. Nothing in a stack hints at a system the demo does not have: the Kafka page says no service here produces or consumes, so no profile has a Kafka frame.

### D6. Types are true to the runtime
| Service | Runtime, source | Types |
|---|---|---|
| payment-service, order-service, shipment-service | Java, Datadog | `cpu`, `wall_time`, `alloc_space`, `lock_time` |
| search-service | Go, Datadog | `cpu`, `heap`, `goroutine`, `block`, `mutex` |
| notify-service | Node.js, Datadog | `cpu`, `heap` |
| analytics-service | Python, Datadog | `cpu`, `wall_time` |
| demo-nodejs-service | Node.js, OpenTelemetry | `cpu` (that source sends CPU only) |

`cubedemo-web` runs no profiler and is said to run none where it matters (the trace tab). `jfr-source` and `gc_time` rows are not generated: the first is unreadable by design, the second has no counterpart in the demo's data.

### D7. A capture exists only where the process ran for all of it
Captures are 300 s, back to back, uploaded 20 s after they end. payment-service restarted on ip-10-0-142-2 and was started on ip-10-0-130-150 during the demo's window: each begins its captures at its own start, and the five minutes the killed process was in are lost, as they are in reality. The hosts themselves are older (ip-10-0-130-150 has run notify-service all along), so our words are always about the process: "payment-service started on this host at 13:48:26", never that the host joined. A process older than the demo's window has a fixed phase of its own, so hosts do not upload in step. So the newest profile of a host started between 5 min 20 s and 10 min 20 s ago, and payment-service on ip-10-0-130-150 honestly has no profile an hour earlier. Profiles are kept for 30 days: none is listed, counted or found before that.

### D8. The id is production's shape and decodable
`<start ns>:<64 hex>`. The hex carries service, host, type and the distance from now, checksummed and masked as `requestLatency.js` does it. A reload keeps a link at the same distance from the incident, as every other id in the demo; the page then rewrites the address (replace) to the id of today. That is the same capture under a new name, so nothing on the page resets. Any other id is `Profile not found`.

### D9. The flame graph is a new shared component
No existing component fits: every chart here is a series over time or a bar per category, and a flame graph is a tree whose widths nest. It is `components/shared/FlameGraph.jsx`, used five ways (profile, callers, callees, diff, and any later page). It draws HTML boxes, not SVG or canvas, so labels are text and focus is real.
- A click **only zooms** (R20). It never writes the search. Clicking the root zooms all the way out and leaves nothing behind (R21).
- Zoom is in the URL (`zoom`, new) and pushes, so Back zooms out.
- Labels keep the useful end of the name (R22). Our own tooltip gives total, self, both shares and the category, on hover and on focus (R23).
- It is a `role="tree"` with one tab stop and arrow keys (section 3.3).
- The legend is always there and says what the colours mean.

### D10. Categories know Go, Node.js and Python as well as Java
**Production** knows Java prefixes only (R17). **We** have six categories for every runtime: Your code, Framework, Clients and drivers, Libraries, Runtime, Logging and tracing (`categoryOf`, Appendix B). `view` dims in every colour mode (R18) with production's values: `only-my-code` keeps Your code; `infrastructure` keeps Runtime; `libraries` keeps the other four. `group_by` keeps its values and names its levels as the runtime does (R19): Java method, class, package; Go function, type, package; Node.js and Python function, file, package. **Cost:** production's fourteen Java categories become six; a Java reader loses Spring against Tomcat as separate colours, and gains a legend that fits.

### D11. No severity colours
Types, categories and diff directions take `browserColor` hues (R7). The heat mode is one brand hue from faint to strong by self share, not yellow to red. The diff is violet for more than the baseline, cyan for less, grey for unchanged, always with a sign in the text. Status tokens appear in one place: the health dot of a service, with its word beside it for a screen reader.

### D12. The total has a meaning and a comparison
Next to every total: what it is out of (`44% of a core`, `1.9 requests in flight on average`) and its change on the capture one hour earlier (R16). Under it one derived line names the function behind most of the change, when there is one: `Most of the change is in PatternLayout.doLayout: 0.5% of the profile an hour earlier, 16.3% here.` The rule is `biggestMove` (Appendix B):
1. Candidates are app, client, library or logging functions whose share of the profile moved by 8 points or more, in the direction their total moved.
2. The largest change among them must be at least 8% of the larger total. Otherwise nothing is said.
3. Of those with at least 60% of that change and 70% of the largest move in share, keep the ones that change least: one call path carries the same change all the way down, and this is its narrow end.
4. Of those, the one whose share moved most; of equals, the one nearest the thread's start.

At every one of the 40 load times it names the same function for each of payment-service's four types and for the wall time of order-service and shipment-service, and says nothing for any other profile.

### D13. One capture, its types side by side
**Production** makes one upload five unrelated rows (R4). The list keeps a row per type (it is what the query language filters), and the profile page links the others of the same upload: `Also captured`. Three tabs only: Flame graph, Top functions, Sandwich. Diff is not a tab (R28); it is what Compare with opens. **JVM Health is left out**: it is New Relic Java metrics, and neither the playground nor the demo has a New Relic profile. A pasted `view=jvm-health` opens the flame graph.

### D14. The trend strip plots the profile's own value, per capture
Production plots sample records, a flat line (R14). We plot the total of each capture of this type on this host, 30 minutes either side (never past now), with a value axis and a marker on this profile. A click opens that capture; `Previous capture` and `Next capture` do the same from the keyboard, press after press: the page is one component across captures and stays mounted, so the button that was pressed keeps the focus. Where the line breaks because the process restarted or was started, one sentence under the chart says so, in the words of `whyNoCapture`.

### D15. Compare with finds the exact slot, and says when there is none
A slot is the capture that started within 2 min 30 s of the wanted time (captures are 5 minutes apart, so there is at most one). `1 hour ago` counts from the profile, in local time, and shows the time it found (R32, R33). The open profile is always the **compared** side and the chosen one the **baseline**, for all choices (R35). No tooltip on the button (R34). A slot with no capture is listed, disabled, with the reason. `Same time on another host` answers J11 without inventing a merge.

### D16. The diff is honest about size, noise and traffic
- Its two sides are called **Baseline** and **Compared** everywhere: pickers, markers, tooltip, table. Neither is called "now" or "before", so every label stays true after Swap and between two hosts.
- Widths: a frame is as wide as the larger self value plus its children, so a child never exceeds its parent (R36).
- A change under 1% of the larger root, or under 5% of the frame itself, is `unchanged`: two quiet captures of the same service differ by 2 to 3%, at most 5% (measured). Colour strength follows the change as a share of the root on a fixed scale, so a small change is never drawn at full strength (R38).
- `As recorded | Per request` (`per=request`, new) divides both sides by the requests each capture served, and the page prints both counts (R37). Offered where requests are the unit of work: cpu, wall_time, alloc_space, lock_time.

### D17. The trace tab opens the request, not the five minutes
Lists the profiles of the services in the trace; `cpu` and `wall_time` open with `trace_id` (R39), the others say they cover the whole process. It starts on the whole trace; narrowing to a span is a choice (R40). It opens in the same tab, and Back returns to the trace on its Profiles tab, with the crumb it was opened under still there. A profile filtered to a trace always carries a bar that says so and undoes it, including when nothing was sampled.

### D18. Filters are the URL, in production's language
Rail ticks and the bar's query are one `query`, as production writes it. The bar here does not read two of production's forms (`field:in(…)` and `NOT`), so a link's query is translated on the way in. A plain word searches service, type, host, runtime and source (R8), and not trace ids: those are looked up by `trace_id:=`, and only equals and exists are offered there, since a pattern would work out every id in the range. Enter takes a plain word, a pasted production query is translated, and quotes around a typed value are not part of it. The source passes these three (`enterCommitsFreeText`, `quotedValues`, `translateQuery`); the other pages' bars are as they were.

### D19. A profile links to its neighbours
Facts link the service, host and trace (R29). `View these 5 minutes in` opens Errors, Traces and, for payment-service, the service's Runtime tab with the range set to the capture. Other services get no Runtime link: that tab draws payment-service's hosts whichever service it is on. A profile narrowed to one endpoint links to that endpoint on the service's Detail tab. The service page's Runtime tab links back to that service's profiles.

### Left as production has it
No download (R30), no Create Alert, no Explore datasource, no list of functions across profiles.

---

## 3. Screens

Widths are at 1440 with the nav collapsed: the card is about 1360 wide, the explorer's rail 232, its body about 1096. Every time is local, 24 h, `HH:MM:SS`, with the date in front, month first, when it is not today: `Dec 27, 13:52:26`. Formats are in 5.8.

### 3.1 The list, `/profiles`

```
CubeAPM / Profiles                          [Save Query] [My Queries]   (refresh) (auto-refresh: Off)  [Last 1 hour v]
+--------------------+-----------------------------------------------------------------------------------------------+
| Filters            | [ Type a field name (e.g. service, profile.type) or free text        ][hist][ Run ][:]        |
| service            | Generated Query  *                                                                            |
|  [ ] payment   136 | [Hide graph] [Expand graph] [Fields v]                          334 profiles  [CSV]           |
|  [ ] search     55 |                                                                                               |
|  [ ] order      44 |                                                                                               |
|  ...               |                                                                                               |
| profile.source     |  12 |  ▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂                                         |
| profile.runtime    |   0 |________________________________________________    legend: cpu wall_time ...            |
| profile.type       | Time v    service            type       host.name        Total   vs 1 hour  samples  trace_id |
| host.name          | 13:56:02  analytics-service  cpu        ip-10-0-129-151  47.82 s ↑ 5%        4,782  -         |
|                    | ...                                                                                           |
|                    | 13:52:26  payment-service    cpu        ip-10-0-142-133  2 min 12 s ↑ 73%   13,282  e46f… [>] |
|                    | 13:52:26  payment-service    wall_time  ip-10-0-142-133  9 min 42 s ↑ 10.0× 58,011  e46f… [>] |
|                    | 13:52:26  payment-service    lock_time  ip-10-0-142-133  6 min 18 s ↑ 118.4× 37,643  -         |
+--------------------+-----------------------------------------------------------------------------------------------+
```

**Bar.** `PageBar` as every explorer: crumbs `CubeAPM / Profiles`, Save Query, My Queries, refresh, auto-refresh, time range. The bar's order is `PageBar`'s; the sketch does not change it. Auto-refresh is the control Browser, Alerts, Explore and Dashboards already show: production's Profiles list has it (`reference/production.md` 1.1), it starts Off, and at each interval it does what the refresh button does. Sidebar item **Profiles** lit.

**Rail.** `service`, `profile.source`, `profile.runtime`, `profile.type`, `host.name` (R12), values and counts as the explorer draws them (largest first, alphabetical on equal counts, count of the window's rows). A tick filters at once and is written to the URL. There is no `trace_id` group: it would list thousands of ids that occur twice each.

**Query bar.** Placeholder `Type a field name (e.g. service, profile.type) or free text`. Free-text rows say `profiles` and `Service, type, host, runtime or source`. `trace_id` is offered as a field and lists no values: an id is pasted. Run, history, more menu (Download CSV, Learn about Querying). No pipe toolbar. A pasted query with a pipe: `Profiles has no pipe stages. Paste only the filter part, before the first “|”.` Example queries (My Queries): `CPU profiles of payment-service`, `Lock wait, every service`, `Heap and allocations`, `Profiles that carry a trace`.

**CPU by service** (D2). **Removed on review, 2026-12-29** (the user's decision). It was: shown when the window holds a cpu profile. Label `CPU by service`; info tip: `Average CPU in use, from the CPU profiles in this range. One core busy the whole time is 1.00. The change is against the period before. Services with problems come first.` Capsules: `All services`, then each profiled service: status dot, name, `0.93 cores`, `↑ 29%` (nothing under 2%). `FilterChips` hides its icon from screen readers, so the label itself carries the status and the direction as `sr-only` words, and a capsule is read `payment-service, critical, 0.93 cores, up 29%`. Choosing one sets the rail's `service` to exactly it; `All services` clears it. More than one ticked in the rail: none is chosen, and the first capsule is the Tab stop. Hover text, on the label: `payment-service: critical. 0.93 cores in this range, 0.72 in the period before.`

**Volume.** The explorer's stacked bars, one band per type, bottom to top cpu, wall_time, alloc_space, lock_time, heap, goroutine, block, mutex, each its identity hue; the legend and tooltip name them. Dragging zooms the app's range as elsewhere.

**Table.**

| Column (key) | Width | Shows | Sorts |
|---|---|---|---|
| Time | explorer's fixed | date over time; start of the capture. The row's link | yes, default, newest first |
| `service` | 128 | name | |
| `profile.type` | 96 | raw id, with a 8 px square of its hue | |
| `host.name` | 112 | host | |
| Total (`profile.value`) | 68, right | `2 min 12 s`, `1.3 GB`, `132` | yes, only when the rows are all one type; otherwise the header's title is `Pick one profile type to sort by total`, the list is newest first and the address says so |
| vs 1 hour earlier (`change`) | 140, right | `↑ 73%`, `↑ 10.0×`, `↓ 6%`, `No change`; grey `No profile then` when there was none | yes, by ratio; rows with none come last |
| samples (`sample_count`) | 84, right | `13,282` | yes |
| trace_id | 168 | link, or a grey dash | |
| `profile.runtime` | 72 | `java` | |
| Size (`profile.pprof_size`) | 72, right | `19.9 KB` | yes |
| `profile.source` | grows | `Datadog`, `OpenTelemetry` | |

Everything up to trace_id is on screen at 1440; the rest scrolls sideways with its header, as Traces does. Neutral text throughout; the change is never coloured. The left bar of a row is its type's hue. Rows draw 20 at a time (`useRevealRows`).

**Clicks.** Row: opens the profile (push). trace_id: the trace, with Profiles in its trail. Header: sorts (replace). CSV: the filtered rows, trace ids included.

**States.**
- Loading the chunk: `Loading profiles…` (`role="status"`, the Dashboards fallback's class).
- No profile in range: title `No profiles in this range`, then why (R11):
  - shorter than a capture and its upload: `A profile takes 5 minutes to record and is listed by when it started, so this range is too short to hold one.`; button `Last 15 minutes`, which sets the range;
  - ends before the 30 days: `Profiles are kept for 30 days, and this range ends before that.`; the same button;
  - otherwise: `To see a service here, turn on profiling in its agent.`; link `How to set up profiling` (docs.cubeapm.com/profiling, new tab).
- Range starts before the 30 days: over the graph, `Profiles are kept for 30 days, so there are none before Nov 28, 19:44:06.`
- Filters match nothing: `No profiles match these filters`; button `Clear filters` (clears rail and bar and runs) (R10).
- Bad query: the bar's own message; Run is blocked, results stay (R9).
- A link's query that cannot be read even after translation: toast `This link's search could not be read, so it was left out.` and the page opens unfiltered.

### 3.2 A profile, `/profiles/:id`

```
CubeAPM / Profiles / payment-service                                                          [ Compare with v ]
------------------------------------------------------------------------------------------------------------------
payment-service  [■ CPU time  cpu]                                       Sample type [ cpu (time) v ]
2 min 12 s   44% of a core   ↑ 73% vs 1 hour earlier (1 min 16 s)        Also captured: Wall time · Allocations · Lock wait
Most of the change is in PatternLayout.doLayout: 0.5% of the profile an hour earlier, 16.3% here.  [Open comparison]
+---------------------------------------------------------------------------------------------------------------+
| Service          Host              Environment  Runtime             Agent             Trace                   |
| payment-service  ip-10-0-142-133   Not set      java 11.0.16        Datadog v1.38.0   e46f2399… POST /v1/pay… |
| Time                               Samples      File size           Version           SHA-256                 |
| 13:52:26 to 13:57:26 (5m)          13,282       19.9 KB             v9.10.1           be8c8ca6… [copy]        |
+---------------------------------------------------------------------------------------------------------------+
View these 5 minutes in:  Errors · Traces · Runtime
CPU time per capture (i)                                              [‹ Previous capture]  [Next capture ›]
 2 min |                                  .--•--•--|•
 0     |  •--•--•--•--•--•--•--•---------'         | This profile
[ Flame graph ] [ Top functions ] [ Sandwich ]
```

**Bar.** Crumbs: `CubeAPM` (home), `Profiles` (the list as it was left, kept in the history entry's state; plain `/profiles` otherwise), the service. `showTime={false}`, no refresh: a profile is one moment. Right: `Compare with` (`MenuButton`).

**Head.** Service (link to its page), a type chip (hue square, label, raw id in mono). Labels: `cpu` CPU time, `wall_time` Wall time, `alloc_space` Allocations, `lock_time` Lock wait, `heap` Heap in use, `goroutine` Goroutines, `block` Blocking, `mutex` Mutex contention. The total is a `ScoreFigure`. The chip keeps the profile's type; the trend's heading, the graph's caption and the tooltip name the sample type on screen (`measureOf`): `CPU samples`, `Wall time samples`, `Allocation samples`, `Lock wait samples`, `Objects in use`, `Allocated`, `Objects allocated`, `Times blocked`, `Contentions`. Beside the total, by type, for the type's own measure; any other sample type is named there in words (`1.2 GB` `allocated`):

| Type | Context |
|---|---|
| cpu | `44% of a core` |
| wall_time | `1.9 requests in flight on average` |
| alloc_space | `4.5 MB/s` |
| lock_time | `1.3 threads waiting on average` |
| heap, goroutine | `at the end of the capture` |
| block, mutex | `1.8 ms of waiting per second` |

Change: `changeText(now, before, '1 hour earlier')`, then the earlier value in brackets. No capture then: `No profile an hour earlier: payment-service started on this host at 13:48:26.` The sentence of D12 follows, with `Open comparison`, which opens the diff against that capture.

**Sample type.** `FilterSelect`. `cpu`: `cpu (time)`, `samples (count)`. `wall_time`: `wall (time)`, `samples (count)`. `alloc_space`: `alloc_space (bytes)`, `alloc_samples (count)`. `lock_time`: `lock (time)`, `samples (count)`. `heap`: `inuse_space (bytes)`, `inuse_objects (count)`, and for Go also `alloc_space (bytes)`, `alloc_objects (count)`. `block`, `mutex`: `delay (time)`, `contentions (count)`. `goroutine`: one, so plain text and no control. The first is the default.

**Facts.** A `dl` of six columns (three under 1100 px). Service and trace are links; Host is a button, because which host Infrastructure shows is not in its address. `Trace` is `None recorded` when the row carries none; its info tip: `One request that ran during this capture. A profile holds the samples of every request in it; open a trace's Profiles tab to see a single one.` Copy buttons say `Copy SHA-256`; toast `SHA-256 copied`. Then `Container` (12 hex) and `Process` (`1`), from the table a trace's resource tags use (`data/serviceProcess.js`).

**View these 5 minutes in.** Three buttons, `Errors`, `Traces` and, for payment-service only, `Runtime` (D16). Buttons and not links, because the range they set is not in those pages' addresses, so a new tab would not have it. Their accessible names are whole: `View these 5 minutes in Errors`, and so on. Each first sets the app's range to the capture; its title says so: `Also sets the time range to these 5 minutes`. Errors opens on the service; Traces filtered to `service`; Runtime opens the service page's Runtime tab.

**Trend.** 96 px, one line with a dot per capture, value axis from 0, the marker `This profile`. Tooltip: time, total, change on this profile. A gap where the process was not running, with the reason under the chart: `payment-service restarted on ip-10-0-142-2 at 13:54:06, so the profile of that time was lost.` Heading `<what is shown> per capture`; tip: `Each point is one 5-minute profile of this type on this host. Click a point to open it.` Fewer than two captures: `Not enough captures nearby to draw a trend.`

Opening another capture, by a click or a button, is a link to it that carries the tab, sample type, colours and grouping and leaves zoom, focus, endpoint and search behind. The page is not remounted: the new address is new input to the same page, so the strip and its buttons stay where they are and the button keeps the focus. What the page holds outside the URL (which frame the arrow keys are on, a hover, the search inside a left-hand list) starts over when the decoded capture changes, and not when only the id's spelling does (D8). At the ends the buttons are `aria-disabled`, not `disabled`, because a disabled button drops the focus it has; pressed, they do nothing. Their titles say why: `This is the newest capture`, `No earlier capture: payment-service started on this host at 13:48:26`.

**Filtered to a trace** (`trace_id`): a `ScopeBar` under the head, the strip the Runtime tab uses for a picked host: `Only the samples of trace e46f2399…` · `POST /v1/payments/:id/capture, 1.25 s` · `Open trace` · `Show all samples`. The head's total is then the trace's (`1.25 s`), its context `of 9.7 min in the whole capture`, and the change, the sentence and the trend are hidden, since they describe the whole capture. Nothing sampled: the graph's place says `No samples from this trace` / `The profiler takes a sample every 10 ms. This request spent less than that on the CPU in payment-service.` / `Show all samples`. A trace that did not run in this capture: `This trace did not run during this capture` / same button.

**Filtered to endpoints** (`endpoint`): the same `ScopeBar`, under the trace's when both are on: `Only POST /v1/payments/:id/capture` · `3 min 41 s of 9 min 42 s` · `Open endpoint` · `Show all endpoints`. `Open endpoint` is there when exactly one endpoint is picked and goes to `serviceUrl(service, 'detail', endpoint)`, a page that knows it because the names are the same catalogue's. Several: `Only 2 endpoints`. The time outside requests: `Only samples outside a request`.

**Not found.** `Profile not found` / `No profile has this id. It may have come from another workspace, or be older than the data kept here.` / `Back to Profiles`.

### 3.3 Flame graph tab

```
[ Search frames (regex)      ] 2 matches  View [Full stack v]  Color by [Category v]  Group by [Method v]
+-- 248 px -----------+-------------------------------------------------------------------------------------------+
| Endpoints           | CPU time, total 2 min 12 s. Wider is more. Rows above a frame are the functions it called.|
|  [ ] Outside a      | [Zoomed bar when zoomed: name, total, share  [Callers and callees][Copy name][Back out]]  |
|      request 1.7 min|      |getEntry  |                                        |append         |                |
|  [ ] GET /v1/pay…   |      |match            |  ...                             |doLayout          |            |
|      10.27 s        |  |ScheduledFutureTask.run    |ThreadPoolExecutor.runWorker|Worker.run           | ...     |
| Functions           |  |Thread.run                                                                   |GangWork  |
|  [ ] append  21.6 s |  |all 2 min 12 s 100%                                                                     |
|  [ ] getEntry 17.9 s| ■ Your code ■ Framework ■ Clients and drivers ■ Libraries ■ Runtime ■ Logging and tracing |
+---------------------+-------------------------------------------------------------------------------------------+
```

**Controls.** Search (`Search frames (regex)`), then `2 matches`, `No match` or `Not a valid pattern`; it applies as you type (150 ms), Escape or the × clears it; matches keep their fill and gain a 2 px brand outline, everything else dims. View: `Full stack`, `Only my code`, `Libraries`, `Infrastructure`. Color by: `Category`, `Share of self time`, `Function name`. Group by: by runtime (D10).

**Legend**, always, under the graph. Category: the categories present. Share of self time: a five-step ramp, `0%` to `20% or more of the profile in this frame itself`. Function name: `Each function keeps one color. The colors carry no meaning.`

**Left column** (hidden when it has nothing). `FacetGroup`s with formatted values, largest first:
- **Endpoints**, only when the profile has endpoint labels (R24): cpu and wall_time (Java, Go, Python, Datadog's Node.js) and Go's other types where a stack has one. The names are `endpointsOf(service)`'s. `Outside a request` is `__none__`. Ticks limit the profile, totals included, and the bar of 3.2 says so. With no labels: nothing at all, except on the OpenTelemetry source, one line: `No endpoints: this source does not send them.`
- **Allocated types**, for `alloc_space` only: a list to read, no ticks.
- **Functions** (`Classes`, `Types`, `Files` or `Packages`, by the grouping): top 100 by self; a tick writes the search pattern (`^(?:a|b)$`, escaped), so the ticks and the search are one thing.

**The graph.** Root at the bottom, 18 px rows, 1 px gap, boxes under 2 px left out, children largest first. Zoomed, ancestors stay as full-width dimmed rows underneath. It takes the height it needs, up to 640 px, then scrolls. Label: full name if it fits (7 px a character), else the short name, else the last part, else none. Short names: Java `Class.method`; Go `pkg.(*Type).Method`; Node.js and Python the function.

**Tooltip** (ours, `ChartTooltip`'s look): full name, `Total 21.59 s, 16.3%`, `Self 0 ns, 0%`, category, and in a filtered profile the share of what is shown. It opens at once on hover, and on keyboard focus under the frame.

**Keyboard.** One tab stop. Up: the widest function it called. Down: its caller. Left, Right: neighbours in the same caller, then across the row. Home: the root. Enter or Space: zoom. Escape: out one step (nothing when not zoomed, so it still closes whatever is around it). Each frame is a `treeitem` with `aria-level` and a name such as `JedisPool.getResource, total 6.4 min, 65.8% of the profile, self 0`. When the tree under the graph changes, the tab stop goes back to the root; it does not take the focus. A line above for screen readers: `Flame graph. Use the arrow keys to move between functions, Enter to zoom.`

**Zoomed bar.** `PatternLayout.doLayout` · `21.59 s, 16.3% of the profile` · `Callers and callees` (Sandwich, focused) · `Copy name` · `Back out one` · `Reset zoom`.

### 3.4 Top functions tab

Caption: `Self is time in the function itself. Total adds the functions it called.` (bytes: `Self is memory allocated by the function itself…`). The search field above, the same `function_search`; `SearchCount` under it (`12 of 96 functions`). `SortableTable`:

| Column | Shows | Notes |
|---|---|---|
| Function | mono, clipped at 520 px, full name on hover | a link button: Sandwich on it |
| Self | `21.59 s` | **default sort, descending** (R25) |
| Self % | figure over a bar (`CellBar`) | |
| Total | `21.59 s` | |
| Total % | figure over a bar | |
| Self vs 1 hour earlier | `↑ 54.0×`, `↑ 17%`, `New` (absent an hour earlier) | left out when there is no earlier capture or a filter is on |
| Category | name with its hue square | |

All functions, 20 at a time, not 50. Row click: Sandwich (push). Empty search: `No functions match this search` with `Clear search`.

### 3.5 Sandwich tab

`Function [ JedisPool.getResource v ]` (`FilterSelect`, by self, searchable), then `6 min 23 s in all, 65.8% of the profile, 0 in the function itself`. Two graphs: **Callers**, caption `Rows above are the functions that called it.`, root at the bottom; **Callees**, caption `Rows below are the functions it called.`, root at the top, growing down (R26). Both roots are the function, both as wide as its total (outermost occurrences only, so recursion is not counted twice). A click on a frame here makes it the function in the middle (push). Before a pick: `Pick a function to see who calls it and what it calls.` with the five highest by self as buttons. Nothing above: `Nothing calls it: the thread starts here.` Nothing below: `It calls nothing else in this profile.` (R27).

### 3.6 Compare with

```
[ Compare with v ]
  1 hour ago                    12:52:26
  Yesterday, same time          Dec 27, 13:52:26
  Last week, same time          Dec 21, 13:50:04
  -----------------------------------------
  Same time on ip-10-0-142-2    13:54:06
  Same time on ip-10-0-143-40   13:53:26
  Same time on ip-10-0-130-150  13:53:26
  -----------------------------------------
  Pick another profile
```
The example is the profile of 13:52:26 read at 14:02:26. Times are the captures found. None: disabled, `No profile then`, with the reason as its title. The host items only for a service on more than one host. `Pick another profile` opens the diff with the open profile on the Compared side and the baseline empty.

The reasons (`whyNoCapture`), used by this menu, the head, the trend and the trace page's tab:

| Reason | Title |
|---|---|
| `started` | `payment-service started on this host at 13:48:26` |
| `restarted` | `payment-service restarted on this host at 13:54:06, so the profile of that time was lost` |
| `future` | `Still being recorded. It will be uploaded at 14:02:46` |
| `dropped` | `Profiles are kept for 30 days` |

For another host, `on this host` reads `on ip-10-0-130-150`.

### 3.7 The diff, `/profiles/diff`

```
CubeAPM / Profiles / payment-service / Compare
Baseline [ ip-10-0-142-133, 12:52:26 v ]  [⇄ Swap]  Compared [ ip-10-0-142-133, 13:52:26 v ]   Sample type [cpu (time) v]
CPU time  1 min 16 s → 2 min 12 s   ↑ 73%          [ As recorded | Per request ]   Requests: 749 in baseline, 655 in compared
Click a point to set the baseline   (trend, both captures marked: Baseline, Compared)
[ Search frames (regex) ]
(flame graph)
■ More than baseline  ■ Less than baseline  ■ Unchanged     Stronger color, larger share of the total. Changes under 1% are drawn as unchanged.
+ Largest changes ------------------------------------------------------------------+
| Function                                   Baseline   Compared   Change           |
| StringBuilder.append                       400 ms     21.59 s    +21.19 s (54.0×) |
```
- **One name per side.** `Baseline` and `Compared` in the pickers, the markers, the tooltip and the table; the legend is measured from the baseline. The URL keeps production's `baseline` and `head`. The total always reads baseline first, then compared, and its change is compared over baseline, so Swap turns `1.3 min → 2.2 min ↑ 73%` into `2.2 min → 1.3 min ↓ 42%` and violet into cyan, and no word on the page becomes false.
- Pickers list the captures of the last 24 hours of the same service and type (all hosts), newest first, `host, time`. With no side chosen, a first picker asks for service and type: `Pick a baseline and a profile to compare it with`
- The trend is 3.2's, over the 24 hours up to the later side, for this service and type on the baseline's host. A click sets the baseline (replace).
- Frame tooltip: name, `Baseline 400 ms`, `Compared 21.59 s`, `+21.19 s (54.0×)` (a percentage under twofold: `+310 ms (3%)`), or `Only in baseline`, `Only in compared`, `Unchanged`.
- **Largest changes**: `SortableTable` of functions by self, `Function`, `Baseline`, `Compared`, `Change`, sorted by size of change; row click zooms to its widest frame. It is the same comparison as the graph, as text.
- Same total within 1%: `Same total on both sides: 1 min 16 s.`
- Types differ: title `These profiles are of different types`; text `One is CPU time, the other Heap in use. Pick two of the same type.` One id unknown: `The baseline was not found. Pick another.` The same profile twice: `Both sides are the same profile. Pick another baseline.`
- `per=request` where a capture served none: the toggle is disabled, `One of these captures served no requests`.

### 3.8 The trace page's Profiles tab

```
[ ] Narrow to selected span (GET)                                     4 profiles: 4 java
Service            Env      Profile type   Samples                 Duration   Time
■ payment-service  Not set  wall_time      125 in this trace       5m         13:52:26
■ payment-service  Not set  cpu            18 in this trace        5m         13:52:26
■ payment-service  Not set  alloc_space    2,721, whole process    5m         13:52:26
■ payment-service  Not set  lock_time      37,643, whole process   5m         13:52:26
```
- Rows: every type of the capture covering the trace's start, for each profiled service in the trace. Services in waterfall order; `cpu` and `wall_time` first. Unticked on arrival.
- A row opens the profile (link, push), with `trace_id` for `cpu` and `wall_time`. Title for the others: `This type is recorded for the whole process, so it opens unfiltered.`
- Back returns to this tab: the trace page tells App which tab is open, and App keeps it in the trace's own history entry beside the crumb it was opened under (`onTab`, section 7).
- Narrowed: the services whose own server span contains the selected span or is it; the counts are that span's. Nothing: `No profile covers this span.` with `Show the whole trace`.
- Still recording: `payment-service is still recording the profile that covers this trace. It will be uploaded at 14:02:46.`
- Lost: the reason, as a line of its own: `payment-service restarted on ip-10-0-142-2 at 13:54:06, so the profile of that time was lost.`
- No profiler: `cubedemo-web does not run a profiler.` when a service in the trace has none and the others are listed below; alone: `No service in this trace runs a profiler.` with the setup link.
- Mobile traces keep having no Profiles tab.

---

## 4. URL

Paths are the foundation's: `/profiles` and `/profiles/` are the list, `/profiles/diff` and `/profiles/diff/` the diff, `/profiles/<id>` a profile (`route.profileId`), and `diff` is matched before an id. **A link to a profile is always built with `profileUrl(id)` from `utils/route.js`**, which leaves the colon in the id raw: an encoded `%3A` would be corrected by a replace, and the page would count as a new one. The query strings are this section's: a new module, `utils/profilesUrl.js`, in `browserUrl.js`'s way: pure parse and print, defaults left out, the page corrects its address with a replace and only while the path is its own.

| Path | Key | Values | Default | Write |
|---|---|---|---|---|
| `/profiles` | `query` | production's LogsQL filter | absent or `*` | replace |
| | `sort` *(new)* | `change`, `total`, `samples`, `size`, `time`; `-` in front for ascending | `time` | replace |
| | `services`, `runtimes`, `profile_types`, `trace_id` | read once, comma lists, turned into `query` | | |
| | `time` | a preset, read once, sets the app's range, never written | | |
| `/profiles/:id` | `sample_type` | a sample type of the profile | its first | replace |
| | `view` | `flame`, `top`, `sandwich` | `flame` | push |
| | `function_search` | regex | empty | replace |
| | `flame_view` | `full`, `only-my-code`, `libraries`, `infrastructure` | `full` | replace |
| | `flame_color` | `library`, `heatmap`, `function` | `library` | replace |
| | `group_by` | `method`, `class`, `package` | `method` | replace |
| | `endpoint` | comma list, `__none__` | none | replace |
| | `focus` | a function name | none | push |
| | `zoom` *(new)* | 8 hex: FNV-1a of the frame's names from the root, joined with a line feed | none | push |
| | `trace_id` | 32 hex | none | push |
| `/profiles/diff` | `baseline`, `head` | ids | none | push from the pickers and Swap, replace from the trend |
| | `sample_type`, `function_search`, `zoom`, `group_by` | as above | | as above |
| | `per` *(new)* | `request` | recorded | replace |

- Unknown values fall back to the default; unknown keys are dropped, `env`, `account` and `refresh` among them. A `zoom` that names no frame is dropped. Changing `group_by`, `sample_type` or `endpoint` drops `zoom`.
- **To another capture** (`captureSearch(state)`): `view`, `sample_type`, `flame_view`, `flame_color` and `group_by` go along; `zoom`, `focus`, `endpoint`, `function_search` and `trace_id` stay behind. The rewrite of an aged id (D8) keeps the whole query.
- **The query, out.** Rail ticks first, in rail order, as production writes them (`profile.type:="cpu"`, `profile.type:in("cpu","heap")`), then the bar's chips (`chipsToString`), in brackets if they hold an OR.
- **The query, in** (`fromProductionQuery`): `NOT f:in(…)` to `f not_in (…)`; `f:in(…)` to `f in (…)`; `NOT f:="v"` to `f!="v"`; a lone word to `_msg:"word"`; then `tryParseConditions`. Top-level AND-ed `eq` and `in` leaves on rail fields become rail ticks, the rest chips. So a reload may show a bar condition as a tick; the rows are the same. Checked on production's own examples (measured): `profile.type:in("cpu","heap")` 122 rows of 334, `NOT profile.type:in(…)` 212, `trace_id:*` parses, `cpu` 100.
- **Ids in the path** keep their colon.
- **History state, not URL:** the list's search string, so `Profiles` in the crumbs returns to it; the trace page's open tab, which App writes (`traceTab`).

---

## 5. Data

### 5.1 Modules
| Module | Holds |
|---|---|
| `data/profileStacks.js` | The seeds: Appendix A, as is |
| `data/profiles.js` | Instances, captures, totals, trees, ids, rows, trace lookups: Appendix B's model, finished |
| `utils/flame.js` | Pure tree maths: functions, callers, callees, merge, grouping, layout, zoom, biggest move |
| `utils/frames.js` | `categoryOf`, `CATEGORIES`, `shortName`, `groupName` per runtime. A package is shortened to its last two parts (`crypto.provider`, `security.provider`), because the last one alone is shared by different packages |

Read from elsewhere, never copied: endpoint names and payment-service's request shares from `endpointsOf` (`data/endpoints.js`), its time shares from `redEndpointsForWindow(REFERENCE_WINDOW)`, traffic and latency from `serviceProfile`, the CPU line from `runtimeProfile('cpuPct')` (`data/services.js`), hosts and process starts from `runtimeHosts.js`, a trace's host from `requestHost` (`data/requestLatency.js`). The shares are looked up on first use, not when the module loads: `services.js` hands out jitter seeds in the order its tables are built, and Profiles must not be the module that changes it.

### 5.2 Exports of `data/profiles.js`
```
PROFILE_TYPES                      { cpu: { label, unit: 'ns'|'bytes'|'count', sampleTypes: [{ name, unit }], hue: <index> }, … }
profiledServices()                 ['payment-service', …]
profileRowsForWindow(win)          Row[], newest first; a capture belongs to a window when it STARTED in it
profileVolumeForWindow(win)        [{ …bucket, cpu, wall_time, …, total }], one per win.buckets
profileById(id)                    Profile | null
profileTree(profile, { sampleType, endpoints, traceId })   Node
profileEndpoints(profile, sampleType, traceId)             [{ value: route|'__none__', total }] | null (no labels)
allocatedTypes(profile, sampleType)                        [{ value, total }]
captureNear(profile, sec, { host })   Profile | null, within ±150 s
sameCapture(profile)                  Profile[], the other types of the upload
captureTrend(profile, sampleType, fromMs, toMs)   [{ id, ms, value }]
servedRequests(profile)               number
whyNoCapture(profile, sec, { host })  { reason: 'started'|'restarted'|'future'|'dropped', atMs }
measureOf(profile, sampleType)        what that sample type counts, in words
traceIdOf(profile)                    the capture's trace id, or ''; worked out once
knownTraceId(profile)                 the same when it needs no work, '' when there is none, null when not worked out yet
lookUpTraces(ids)                     works out only the captures these ids can belong to
fillTraceIds(win)                     a generator: one capture per step
profilesForTrace(trace, spanId?)      { rows: [{ profile, samples, inTrace }], pending: [{ service, uploadMs }], lost: [{ service, host, reason, atMs }], unprofiled: [service] }
Row  = { id, time: Date, dateStr, timeStr, tags: { service, 'profile.type', 'profile.runtime', 'profile.source', 'host.name',
         version, trace_id, sample_count, 'profile.value', 'profile.unit', 'profile.pprof_size', 'profile.duration_ns', … } }
Node = { name, value, self, children: Node[] }   children largest first, then by name
```
`trace_id`, `sample_count`, `profile.value` and `change` are lazy getters memoised on the row, so building a list computes no trees and no traces.

### 5.3 Instances, captures
The table and rules are Appendix B's `INSTANCES`, `capturesOf`, `runsOf`. Seeds 22000 to 22003 (payment hosts), 22010 to 22015; no seed in `src/data` uses this block. `BASE_SEC` comes from `BASE_TIME`. Versions: `v9.10.1` for all (errors.js's `STABLE`; section 10 says what that leaves out); runtimes `java 11.0.16`, `go1.22.4`, `nodejs v20.11.1`, `python 3.11.8`; agents `Datadog v1.38.0` (Java), `v1.64.1` (Go), `v5.12.0` (Node.js), `v2.8.5` (Python), `OpenTelemetry v0.9.0`. Hosts, containers and runtimes come from `data/serviceProcess.js`, which a trace's resource tags read too. A container id is made from how long before now its process started, so a reload keeps it.

### 5.4 Totals, for a capture starting at `t`
`mean5(profile)` samples `sampleAt` at the five minutes of the capture, each with its own incident weight; `w` is `incidentWeightOver` for the whole five minutes; `n` is requests served.

| Quantity | Formula |
|---|---|
| `n` | `round(mean5(rpm) × 5 × load share)`; load share over the payment hosts up during the capture |
| cpu, payment | `mean5(cpuPct) / 100 × 300 s × host load ÷ mean load of the hosts up` |
| cpu, others | `(n × CPU ms per request + background s) × (Java: 1 + 0.08 w) × (1 ± 3% noise)` |
| wall_time | `n × mean5(avg latency)` |
| lock_time | `wall_time × lockShare(w)`, to the same 10 ms unit, so it equals wall's lock stacks to the sample |
| alloc_space | payment `n × 1.05 MB × (1 + 0.55 w) + 360 MB`; others `n × 0.7 MB × (1 + 0.04 w) + 160 MB` (MB = 10^6 here) |
| heap, goroutine, block, mutex | Appendix B; no incident in them |

Then `leaves()` shares the total over the stacks by their weights (`lerp(quiet, peak, w)`, ±6% noise per stack) with `largestRemainder` in whole units: 10 ms for cpu, wall and lock, 1 byte, 1 µs for block and mutex, 1 goroutine. Payment's request stacks are first scaled so each endpoint gets its RED time share on wall and its request share on cpu (`shareOf`). The tree is the leaves merged by name; root = sum of children + self always holds.

**Endpoints.** Every stack that serves a request names one in `ep`, and every `ep` is in `endpointsOf(service)`: payment-service's five, `POST` and `GET /v1/order` (and shipment's pair), `POST /v1/notify` and `POST /v1/notify/bulk-sync`, `GET` and `POST /v1/search`, `POST` and `GET /v1/analytics`, `POST` and `GET /v1/cart`. Outside payment-service an endpoint's part of a profile comes from its stacks' weights, not from its request share: search's cpu is 73% `GET /v1/search`, 7% `POST /v1/search` and 20% outside a request; notify's is 57%, 20% and 23% (measured).

**Other sample types** come from the same leaves: `samples` = ns ÷ 10 ms; `alloc_samples` = max(1, round(bytes ÷ 512 KB)); Go `inuse_objects` = ceil(bytes ÷ `obj`), Node.js the same with 512 B; Go `alloc_space` = in-use bytes × 12 for request stacks and × 2 for background, `alloc_objects` = that ÷ `obj`; `contentions` = max(1, round(delay ÷ 47 µs)). For Go's heap, trailing `runtime.*` frames are dropped: a heap profile charges the caller.
**File size** = `(2,200 + 74 × frames of that service and type) × (1 ± 3%)` bytes, the noise `noiseAt(seed + 9, t)`.

### 5.5 Trace ids
Only `cpu` and `wall_time` rows carry one, the same for both.
- **payment-service:** the slowest `POST /v1/payments/:id/capture` that ran on this host in the capture, by `requestSample(endpointModel(…), window of the capture, { loNs }, 4000)`, kept where `requestHost(traceId)` is this host. Any age, since these ids decode. `loNs` is 0.95 × the endpoint's lowest p90 over the capture's minutes, so only the slowest tail is drawn; a host with nothing in it draws the rest. All 862 captures of a day get the same trace either way.
- **Others:** in the reference hour, the slowest seeded trace with a server span of the service in that capture; earlier, none (blank), because an older seeded id does not resolve to the same trace.

**No step reads an id for every row.** Working one out costs 0.11 ms: nothing for the 20 rows on screen, 94 ms for a day, 0.65 s for seven days. So:

| Who asks | What happens |
|---|---|
| a drawn cell | `col.render(row)` works out that capture's id |
| `trace_id:="<id>"`, `!=`, `in`, `not_in` | The id is decoded to its instant and its host, which name one capture. `source.extraRowsFor(win, appliedChips)`, the one place a source sees the applied query before any row is tested, hands the ids it names, in nested groups too, to `lookUpTraces`. It adds no rows and returns null |
| `trace_id:*` and its opposite | Nothing: whether a capture has a trace is known without knowing which |
| a pattern on `trace_id` (prefix, regex, word) | The same hook fills the window first |
| `getValue(row, 'trace_id')` for a capture not worked out | A stand-in that is present and equals nothing, so a filter that has named its ids gets the right answer |
| free text | Never sees it: a row's `_msg` is service, type, host, runtime and source |
| the rail and value lists | No facet; the field catalogue marks it `highCard`, so no list of values is built |
| the CSV | Once the list is drawn, `ProfilesView` steps `fillTraceIds` in slices of about 5 ms between frames, and stops when the window changes. A CSV pressed before it is done works out the rest at once, 0.7 s at most at seven days |

### 5.6 A profile narrowed to a trace
`trace = resolveTrace(id)`; `S` = the service's server spans in it; no overlap with the capture, not in this profile.
- **Split** the time of `S` by the child call open at each instant (shortest open child wins): `redis`, `mysql`, `postgresql`, `http`, else `app`.
- **wall:** `floor(time of S ÷ 10 ms)` samples, shared over the four layers by largest remainder, then within a layer over the stacks of that endpoint by weight.
- **cpu:** `floor(app time × 0.55 ÷ 10 ms)` samples over the endpoint's cpu stacks. So CPU is always inside the span (production's demo breaks this).
- **Endpoint** of a span: the exact route, else the service's first endpoint of the same verb, else its first. The seeded traces need the fallback: some carry `POST /v1/payment` or `GET /v1/notify`, which the catalogue does not list.
- **Which host** a trace ran on: its `host.name` when that is a host of the service with a capture then; otherwise a seeded pick among the service's hosts with one. Rows (5.5) and `profilesForTrace` use this one function, so a row's trace always lists that row.

### 5.7 Calibration at Last 1 hour (measured)
**Rows:** 334 at every load time (payment 136, search 55, order 44, shipment 44, notify 22, analytics 22, demo 11); by type cpu 100, wall_time 67, alloc_space 56, lock_time 56, heap 22, goroutine, block, mutex 11 each. **24 h:** 8,614. **7 d:** 60,442.

**Latest capture of each host against one hour earlier:**

| Profile | Now | 1 h earlier | | Function behind it |
|---|---|---|---|---|
| payment 142-133 cpu | 2.2 min, 44% of a core | 1.3 min | 1.7× | `PatternLayout.doLayout` 0.5% to 16.3% |
| … wall_time | 9.7 min, 1.9 in flight | 58 s | 10× | `JedisPool.getResource` 4.7% to 65.8% |
| … alloc_space | 1.3 GB, 4.5 MB/s | 1.1 GB | 1.24× | `PatternLayout.doLayout` 0.5% to 31.0% |
| … lock_time | 6.3 min, 1.3 waiting | 3.2 s | 118× | `SessionCache.get` 83% to 99.5% |
| payment 142-2 (restarted) cpu / wall | 2.1 / 8.5 min | 1.2 min / 56 s | 1.7× / 9.1× | the same |
| payment 143-40 cpu / wall | 2.0 / 8.4 min | 1.2 min / 54 s | 1.7× / 9.4× | the same |
| payment 130-150 cpu / wall | 2.1 / 8.7 min, one of 2 captures | none: payment-service started there during the incident | | |
| order cpu / wall | 1.1 / 7.8 min | 1.1 / 2.8 min | 1.09× / 2.8× | wall: `PaymentClient.charge` 33.6% to 70.8% |
| shipment cpu / wall | 1.0 / 5.7 min | 54 s / 2.5 min | 1.14× / 2.3× | wall: `PaymentClient.charge` 32.5% to 66.4% |
| notify cpu, heap | 34.4 s, 71.5 MB | 32.2 s, 79.4 MB | flat | none |
| search cpu, heap, goroutines | 33.1 s, 189 MB, 132 | 32.6 s, 186 MB, 125 | flat | none |
| analytics cpu, wall | 47.8 s, 2.1 min | 45.5 s, 2.1 min | +5%, +3% | none |
| demo cpu | 1.6 s, 0.5% of a core | 1.6 s | flat | none |

**Over the 40 load times**, for the newest capture of 142-133 unless said. Tests pin these, not the figures above:

| Figure | Range |
|---|---|
| cpu | 2.2 to 2.3 min, 44 to 46% of a core, 1.72× to 1.88× |
| wall_time | 8.7 to 10.2 min, 8.1× to 10.8× |
| lock_time, change, newest capture of the three hosts that have one | 87× to 129× |
| wall by endpoint (RED 38, 29, 21, 8, 4) | 36.7 to 39.6, 27.9 to 30.1, 20.3 to 21.7, 7.6 to 8.4, 3.8 to 4.2; here 38.3, 28.6, 21.4, 7.9, 3.8 |
| G1 frames in cpu | 6.2 to 6.8% |
| first function by self | `StringBuilder.append`, at least 1.6 s ahead of the second |
| requests served, an hour earlier and now | 723 to 848, 603 to 677; here 749 and 655 |
| change per request | 1.88× to 2.54×; here 1.98× |
| CPU by service, payment, 1 hour | 0.92 to 0.93 cores, +27 to 30% |
| search heap, goroutines | 165 to 190 MB, 120 to 136 |

**Against the Runtime tab**, 142-133, per capture: 24.6 to 25.6% here and 24.6 to 25.4% there in the quiet hour, 27.5 and 29.1 as it begins, then 42.7 and 43.7, 44.8 and 46.6, 44.3 and 45.2. Over all hosts and load times the mean gap is under 1 point and the largest 4.1; the first capture of a process that has just started is left out of both (up to 5.8), because the Runtime tab draws it warming up.
**CPU by endpoint:** 78% (1.7 min) outside a request.
**Payment cpu, self:** `StringBuilder.append` 21.6 s, 16.3% (0.4 s before); `TreeMap.getEntry` 17.9 s (16.7 s); `String.split` 11.7 s (10.0 s); `BigDecimal.compareTo` 10.7 s (10.3 s); `TraceMapperV0_5.map` 9.3 s (4.5 s). 96 functions. Request handling itself barely moves.
**Payment wall:** `JedisPool.getResource` 6.4 min, 65.8%, self 0; `SessionCache.get` 6.8 min, 70.4%; `Unsafe.park` 6.3 min, which is lock_time.
**Tree sizes** (frames, depth): payment cpu 249, 17; wall 266, 17; alloc 123, 14; lock 78, 16; order cpu 71, 16; search cpu 55, 11; notify cpu 33, 10; analytics cpu 32, 11.
**A slow capture request:** `e46f2399792ea701266f5ec2a82cb3ab`, 1.25 s on 142-133 at 13:53:59: wall 125 samples, 1.25 s; cpu 18 samples, 180 ms.

**CPU by service and range** (cores, change on the period before; measured for the strip that was removed, and still what the captures add up to):

| | payment | order | shipment | analytics | notify | search | demo |
|---|---|---|---|---|---|---|---|
| 15 min | 1.50 +55% | 0.24 +5% | 0.20 +8% | 0.16 | 0.12 +3% | 0.11 | 0.01 |
| **1 hour** | **0.93 +29%** | **0.22 +6%** | **0.19 +7%** | **0.16 +3%** | **0.11 +4%** | **0.11 +3%** | **0.01** |
| 24 hours | 0.73 | 0.18 | 0.16 | 0.13 | 0.09 | 0.09 | 0.00 |
| 7 days | 0.72 | 0.18 | 0.16 | 0.13 | 0.09 | 0.09 | 0.00 |

So the wider the range, the more the incident is diluted, as everywhere (`time-range-windowing.md`). A single profile never changes with the range: it is one moment. `cores` = cpu of all the service's captures in the range ÷ (300 s × the captures of its longest-running host).
**Cost at 7 days** (measured): rows 80 ms, a rail filter 9 ms, a value list 16 ms, the strip 22 ms, one tree 0.1 ms, a `trace_id:=` filter 8 ms, every trace id 0.65 s in slices.

### 5.8 Formats (`utils/profileFormat.js`)
The rule for time, as in every new section: **dates have the month first** (`Dec 27, 13:52:26`, `formatLocal(ms, 'MMM DD, HH:mm:ss')`), and **a length of clock time goes through `formatElapsed`** (a capture is `5m`). What a profile measured is not a length of clock time but a quantity with a unit, and keeps its own: ns, µs, ms, s with two decimals and trailing zeros dropped, then `2 min 12 s` from one minute to ten, `10.5 min` after that, then `1.4 h`. Bytes: 1,024, `19.9 KB`, `189.2 MB`, `1.3 GB`. Counts: separators. Shares: one decimal, whole in prose (`44%`). Ratios: `changeText`'s rule (`↑ 73%` under 2×, then `↑ 2.8×`, always one decimal); in a column without its `vs …`. Zero self is `0 ns` in the table, `0` in prose.

---

## 6. Component ledger

| On screen | Is |
|---|---|
| The list | `TracesView` (`src/pages/TracesView.jsx`) with `source={PROFILES_SOURCE}` |
| Auto-refresh on the list | `PageBar`'s own control, shown because `features.autoRefresh` is on |
| Rail groups, the flame graph's left column | `src/components/explorer/FacetGroup.jsx` |
| Trace bar, endpoint bar | `src/components/shared/ScopeBar.jsx` `{ label, detail, action, onClear, clearLabel }`, which Mobile and the Runtime tab use too. Its rule is made for one strip at the top of a scrolling column (sticky, with margins that cancel `--rt-pad-top`); here up to two sit under the head and scroll with it, so `profiles.css` sets `--rt-pad-top: 0px` and `position: static` on them: two sticky strips would cover each other |
| Info tips | `src/components/shared/InfoTip.jsx` |
| Bar, crumbs | `src/components/layout/PageBar.jsx` (`showTime={false}`, `actions`) over `.card-crumbs` + `.card-tab-strip` + `.svc-main` |
| Compare with | `src/components/alerts/shared/MenuButton.jsx`; a found time sits in the item's `label` node, right aligned |
| Total | `src/components/shared/ScoreFigure.jsx` |
| Selects | `src/components/shared/FilterSelect.jsx` |
| Tabs | `src/components/shared/ViewTabs.jsx` with `idPrefix="prof"`, icons `Flame`, `List`, `Layers` |
| Trend | `src/components/charts/TimeChart.jsx` with `onPick` (it returns the bucket's middle; the page takes the nearest capture), `SvcTooltip`, `nowLine` (`chartOverlays.jsx`) for the markers; the shape of `components/errors/ErrorSpark.jsx` |
| Top functions, largest changes | `src/components/shared/SortableTable.jsx` (`SortableTable`, `CellBar`), `SearchCount` |
| As recorded, Per request | `src/components/shared/ViewToggle.jsx` with `options` |
| Empty states | `src/components/shared/EmptyState.jsx` |
| Trace tab's table | the trace page's own `.tw-table` |
| Hues | `browserColor` (`src/utils/chartPalette.js`) |
| **NEW `FlameGraph`** | No existing component draws a nested tree by width: the waterfall places spans in time, the tree table shows no size, the charts plot series |
| **NEW `CaptureTrend`** | A `TimeChart` with one line, markers and two buttons, used by the profile and the diff |
| **NEW page sections** `ProfileFacts`, `FlameTab`, `TopFunctionsTab`, `SandwichTab`, `FlameControls`, `FlameSide`, `CompareMenu`, `TraceProfilesTab` | Compositions of the above, no new visual language |

**What the shared components take for this section.** All optional, all landed with the foundation, all absent on what exists today unless said:

| Component | Takes | Others who use the component |
|---|---|---|
| `TracesView`, props | `initial` `{ filters, chips, sort }`; `onApplied(state)`; `notice`, a line drawn above the volume | Traces, Mobile Traces |
| `TracesView`, keys of a `source` | `features` `{ pipes, live, alert, autoRefresh }`: the first three on when absent, `autoRefresh` off when absent and on here; `rowHref(row)` with `onOpenRow` (stretched link, no drawer, and the trace_id cell calls `onOpenTrace` instead of the drawer's Waterfall tab); `reveal` (20 at a time); `sortBy` on a column (sortable header); `emptyFor(state)` with a `Clear filters` button; `barColor(row)`; `color` on a band; `alertUnavailable` (the mobile source's sentence) | the same |
| `SpanCell` | `{ col, row, source, onShowTrace, onFilter, onOpenPage }`; `col.render(row, source)` is asked first, before duration, status code and links. Ours: Total, change, type, trace_id | the same |
| `FacetGroup` | `formatCount(n)`; `readOnly` (no checkboxes) | Traces, Logs, Errors, Mobile Traces, Alerts' rules table (twice) and Notifications |
| `FilterChips` | with no `active` among the options, the first is the Tab stop | none today |
| `ScopeBar` | new; `RuntimeScope`'s markup, lifted. Its `action` is a node | the service page's Runtime tab, Mobile |

---

## 7. Files

Two hands. The foundation goes first and its files are then closed: something missing or different in them is a request to the integrator, not an edit from here. When this file was finalised (Dec 28, 2026) the foundation was agreed but not yet in the tree, so the names below are its contract; where the source differs, the source is right and this file is corrected.

### Foundation, already landed

Nothing in this table is this section's to build.

| File | What Profiles takes from it |
|---|---|
| `src/utils/route.js` | views `profiles`, `profileDiff` and `profile` with `profileId` (section 4); `profileUrl(id)`, colon raw; `serviceUrl(id, tab, endpoint)` for `Open endpoint`; `canonicalUrl` keeps the query of all three |
| `src/App.jsx` | the three pages loaded lazily behind `Loading profiles…`, each given `goHome`, `timeRange`, `setTimeRange`, `setToast`, `onOpenLink` and `onOpenTrace` (`openTraceFrom`, called with the origin `{ view: 'profiles', label: 'Profiles', url }`), and **no `key` on the profile**: Next capture must not remount it; `openLink` for `{ view: 'profiles', service, host, type }`, which opens `/profiles?query=…` in the form of section 4, so the page reads only its address, and `{ view: 'profile', id, traceId, keepTab }`, which opens `profileUrl(id)` with `trace_id` (nothing here needs `keepTab`: the trace's entry already holds its tab); `openTraceFrom` through `traceUrl(id, origin?.datasource)`; and for `TraceDetail` `onOpenLink`, `initialTab={location.state?.traceTab}` and an `onTab` that replaces the entry with `{ ...location.state, traceTab: tab }`, so the crumb the trace was opened under survives |
| `src/components/layout/Sidebar.jsx` | Profiles enabled, and lit on all three views and on a trace opened from them |
| `src/pages/TracesView.jsx`, `src/utils/explorerSources.js` | section 6; without `rowHref`, `features` and the rest, Traces and Mobile Traces are as before |
| `src/pages/TraceDetail.jsx` | the lazy `TraceProfilesTab` in place of the empty tab, given the trace, the selected span and `onOpenLink`; `initialTab` when the trace offers that tab; `onTab` on every change of tab |
| `src/pages/ServiceOverview.jsx`, `src/components/runtime/RuntimeRail.jsx` | `RuntimeTab` knows its service and `onOpenLink`; its scope strip is a `ScopeBar` whose action is the link `Profiles of payment-service`, with the host when one is picked and the service is payment-service (the rail lists its hosts on every service) |
| `src/components/shared/ScopeBar.jsx`, `FilterChips.jsx`, `src/components/explorer/FacetGroup.jsx` | section 6 |
| `src/data/endpoints.js` | `endpointsOf(serviceId)`: `[{ service, endpoint, rpm, … }]`, `[]` for an unknown service |
| `src/data/requestLatency.js` | `requestHost(traceId)`: the first draw `requestTraceRows` already makes |
| `src/data/services.js` | `runtimeProfile(key)` |
| `src/data/traceDetail.js`, `src/index.css` | the unused `traceProfiles` and the `.tw-prof-*` rules are gone; the new tab's styles are in this section's own file |
| their tests | `route`, `explorerSources`, `sharedUi`, `ServiceOverview`, `endpoints` and the rest, updated to the new behaviour |

That the existing pages did not move was checked outside the repo, by a script: a build from before and one from after, the same frozen clock, compared page by page. The builder runs it once more at the end, against a build from before the first step. No existing page reaches this section's files except the trace page's Profiles tab, so identical is the pass.

### Started by the foundation, this section's from here

| File | Landed with | The builder adds | Lines in all |
|---|---|---|---|
| `src/pages/ProfilesView.jsx` | a stub | the list's wrapper: URL, `TracesView`, trace ids in slices | 140 |
| `src/pages/ProfileView.jsx` | a stub | one profile | 340 |
| `src/pages/ProfileDiffView.jsx` | a stub | the diff | 260 |
| `src/components/profiles/TraceProfilesTab.jsx` | a stub, lazy from the trace page | 3.8 | 140 |

### This section's builder, new

| File | Holds | Lines, about |
|---|---|---|
| `src/data/profileStacks.js` | Appendix A | 180 |
| `src/data/profiles.js` | Appendix B, ids, rows, traces | 460 |
| `src/utils/profilesSource.js` | `PROFILES_SOURCE`, field catalogue, columns, examples, `extraRowsFor` | 210 |
| `src/utils/profilesUrl.js` | the three query strings, `profilesUrl(state)`, `profileDiffUrl(baseline, head, state)`, `captureSearch`, `fromProductionQuery` | 200 |
| `src/utils/profileFormat.js` | 5.8 | 70 |
| `src/utils/flame.js`, `src/utils/frames.js` | tree maths; categories and names | 240, 140 |
| `src/components/shared/FlameGraph.jsx`, `flame-graph.css` | D9 | 260, 110 |
| `src/components/profiles/ProfileFacts.jsx`, `CaptureTrend.jsx`, `CompareMenu.jsx` | 3.2, 3.6 | 130, 130, 90 |
| `src/components/profiles/FlameTab.jsx` | 3.3, with `FlameControls` and `FlameSide` | 190 |
| `src/components/profiles/TopFunctionsTab.jsx`, `SandwichTab.jsx` | 3.4, 3.5 | 100, 110 |
| `src/components/profiles/profiles.css` | tokens only | 260 |
| the tests of section 9 marked "builder" | | |
| `docs/decisions/profiles-page.md` | D1 to D19 as built, section 10 | |

`profilesUrl.js` imports no data, so a page that only links to a profile does not pull the section in.

**Build order.** (1) `frames.js`, `flame.js` and tests; (2) `profileStacks.js`, `profiles.js` and tests; (3) `profilesUrl.js`, `profileFormat.js`; (4) the source and the list; (5) `FlameGraph`; (6) the profile; (7) the diff; (8) the trace tab; (9) the decision doc. The suite is green after each.

### Whoever closes the branch

`CLAUDE.md` (routes, sidebar list, decisions).

Not touched for Profiles: `src/utils/status.js`, `src/utils/alerts/store.js`, `src/data/alerts.js`, `src/data/alertsEngine.js`, `src/data/explore/metricsStore.js`, `src/pages/InfraView.jsx`, `src/components/alerts/**`.

---

## 8. Journeys

Range Last 1 hour unless said. "The payment CPU profile" is the newest `cpu` row of `ip-10-0-142-133`. Figures are 5.7's; a page loaded at another minute reads within its ranges.

| # | Steps here | Accept when |
|---|---|---|
| J1 why so much CPU | Sidebar Profiles; tick `payment-service` in the rail; click the payment CPU profile; Top functions | The rail has it ticked, the URL holds `query=service:="payment-service"`, every row is payment. The profile reads about `2 min 15 s`, `44% of a core`, `↑` between 70 and 90%, and names `PatternLayout.doLayout`. Top functions opens sorted by Self with `StringBuilder.append` first |
| J2 one slow request | Traces; open a payment trace at least 6 minutes old; Profiles tab; click `wall_time` | The tab lists rows without unticking anything. The profile shows the trace bar, a total equal to the span's duration rounded down to 10 ms, and `JedisPool.getResource` wide. Back returns to the trace **on its Profiles tab**. Open it again: `Show all samples` restores the total |
| J3 slower than yesterday | The payment CPU profile; Compare with; `Yesterday, same time` | The menu's time is yesterday at the profile's own time, within 2 min 30 s, dated month first. The diff's baseline is that profile, and violet frames sit under the logging worker. Swap: the same frames are cyan, the total reads `2 min 12 s → 1 min 16 s`, and every label on the page is still true |
| J4 bad hour, good hour | Diff; click a point before the incident on the trend; `Per request` | The baseline changes in place, Back leaves the diff in one step. The printed requests are about 750 and 655, and per request the total rises by more than it does as recorded (`↑ 98%` against `↑ 73%`) |
| J5 memory | Rail `heap`; open search-service; sample type `alloc_space`; Compare with 1 hour ago | Default is `inuse_space`, between 165 and 190 MB, `at the end of the capture`; the total changes with the type and `sample_type=alloc_space` is in the URL; the diff reads small and mostly grey |
| J6 waiting, not working | Rail `lock_time`; sort by `vs 1 hour earlier`; open the first | payment-service rows lead with changes above 80×; the profile's total equals the pool-wait time in the wall profile (`Also captured`, Wall time, Sandwich on `Unsafe.park`) |
| J7 leaking goroutines | Rail `goroutine`; open | The trend shows a flat line near 130 with a value axis; Previous capture opens the one 5 minutes before |
| J8 who calls it | Payment wall profile; click `JedisPool.getResource`; `Callers and callees` | Sandwich opens on it; callers read upward to `SessionCache.get`; callees down to `Unsafe.park`; picking `Unsafe.park` says `It calls nothing else in this profile.` |
| J9 which endpoint | Payment wall profile; Endpoints; tick `POST /v1/payments/:id/capture`; `Open endpoint` | Shares near 38, 29, 21, 8, 4; the tick cuts the total to that share and the bar says `Only POST /v1/payments/:id/capture`; `endpoint=` is in the URL and survives a reload; the link, also in a new tab, opens the Detail tab on the same endpoint |
| J10 a trace id in hand | Type `trace_id:="<id>"` from a row; Run. Again at Last 7 days | Exactly the cpu and wall_time rows of that capture, at once on both ranges; clicking the id opens that trace, whose Profiles tab lists the same rows |
| J11 one bad pod | The payment CPU profile; Compare with | `Same time on` the other three hosts is there; `ip-10-0-142-2` and `ip-10-0-143-40` each open a diff with small changes, labelled Baseline and Compared: it is all pods, not one |
| J12 garbage collection | Payment CPU profile; search `G1` | The G1 frames are outlined, the count says `3 matches`, and they total 6 to 7% of the profile. There is no JVM Health tab, and `?view=jvm-health` opens the flame graph |

**Also check.**
- A trace opened from the list's trace_id cell, then its Profiles tab, a profile, Back: the tab **and** the `Profiles` crumb are both still there, and Profiles is lit in the sidebar.
- payment-service on ip-10-0-130-150: `1 hour ago` is disabled, titled `payment-service started on this host at …`; notify-service's profiles on the same host go back the whole range.
- Every endpoint a profile names is one the service's Detail tab offers.
- Nothing on the page names Kafka.
- Keyboard only: Tab to the graph, Up three times, Enter, then Back. `Previous capture` pressed three times, then `Next capture` to the end: the focus never leaves the button, and at the end its title says why it stops.
- Auto-refresh is Off on arrival and its menu works; Traces and Mobile Traces show no such control.
- A pasted production link, `/profiles?query=profile.type:in("cpu","heap")`, ticks both. `/profiles/` is the list. `/profiles/nonsense` says `Profile not found`.
- A screen reader hears `payment-service, critical, 0.93 cores, up 29%`.
- Both themes; 900 px wide; no console errors.

---

## 9. Tests

The suite runs in node with no DOM, at the real time: tests pin structure (roles, labels, column ids) and the ranges of 5.7, never one build's markup against another's. What needs a browser (focus, Back) is in section 8.

**Builder**

- `data/profileStacks.test.js`: every weight pair is finite and not negative; types used by a service are the ones D6 lists; every `ep` is in `endpointsOf(service)`; **no frame name contains `kafka`**, whatever its case; no frame contains `|`.
- `data/profiles.test.js`: root = children + self for every service, type and three captures (quiet, ramp, peak); totals equal the leaves; lock_time = the wall profile's lock stacks; payment cpu against `runtimeMetricsForWindow` for the same host and minutes, the first capture of a process that has just started left out: within 5 points each and under 1.5 on average; wall endpoint shares within 2 points of Time consumed; cpu ÷ 10 ms = `sample_count`; every sample type adds up; captures never overlap, never end after now less 20 s, never span a restart; 334 rows at 1 h; the ranges of 5.7; the same input gives the same output twice; ids round-trip for every instance and type, a changed digit decodes to null; `whyNoCapture` gives each of its three reasons.
- Traces: for every seeded trace and 50 request ids, cpu ≤ wall ≤ span time; `profilesForTrace` lists the row that carries the id; a trace younger than the last upload is `pending`; `cubedemo-web` alone is `unprofiled`.
- `utils/profilesSource.test.js`: the source has every key the contract asks for; `extraRowsFor` called with exactly `(win, chips)` returns null; `trace_id:="<id>"` over 7 days gives the rows that reading every id gives, and **the filter, look-up included, takes under 100 ms** (8 measured); `!=`, `in`, `not_in` and a nested group find the same ids; `:*` works out none; a pattern works out the window; free text and the facets never call `traceIdOf`.
- `utils/flame.test.js`: callers and callees roots equal Top functions' total, recursion included; merge: no child wider than its parent, both roots kept; swapped sides give the same widths and opposite signs; the noise floor; `biggestMove` names the function 5.7 names for payment-service's four types and for order's and shipment's wall time, and is null for the other profiles; zoom hash finds its frame, and only it.
- `utils/frames.test.js`: every frame in Appendix A has a category that is not a fall-through surprise (a table of examples per runtime); short names and the three group levels per runtime.
- `utils/profilesUrl.test.js`: the printed address parses to itself; production's query examples of 4; older keys; unknown values; `captureSearch` keeps and drops what 4 says.
- `utils/profileFormat.test.js`: 5.8, with a date from yesterday (`Dec 27, 13:52:26`) and `5m`.
- `components/shared/flameGraph.test.js`: server render: one `tabindex="0"`, `role="tree"`, names with total and share, boxes under 2 px absent, legend present, nothing uses `--critical`, `--warning` or `--healthy`.
- `pages/profiles.test.js`: server render of the list (capsules' `sr-only` words, column ids, the auto-refresh control), a profile in each tab, filtered to a trace, to one endpoint and to both, not found, the ends of the trend (`aria-disabled` with a title, never `disabled`), a process that started during the incident, the diff in each state and swapped; no `joined`, no `Now` or `Gone` in the diff, no em dash in any of our strings, and dates month first.

**Foundation**, listed so nobody writes them twice

- `utils/route.test.js`: the three paths and their trailing slashes; an id with a colon through `parseRoute`, `profileUrl`, `routeUrl` and `canonicalUrl`; `diff` is not an id.
- `utils/explorerSources.test.js`: a band names a status **or**, for a source of kinds, a colour; the contract's optional keys; `features` absent means what it means today.
- `TracesView` with a source that sets `features.autoRefresh` draws the control; Traces and Mobile Traces do not.
- `ScopeBar`, `FacetGroup`, `FilterChips` and `SpanCell`'s order; `requestHost` agrees with the trace's own `host.name`; `endpointsOf`.

---

## 10. Differences from production, known gaps, and questions

**Differences.** No JVM Health (D13). No environment picker (one environment). No `Same in <service>` in the menu (that is other environments). Diff is not a tab, and its sides are Baseline and Compared, not BASELINE and HEAD. The search bar is the demo's chip builder, not a LogsQL editor, so `NOT` and `:in()` are translated on arrival. Rail counts are of the window, as in the demo's other explorers, not of the other groups' picks. A cell click does not open Include and Exclude; the row opens the profile, and filters are in the rail and the bar. A plain word does not search trace ids; `trace_id:=` does. Trace profiles open in the same browser tab. Six categories instead of fourteen. `cubedemo-web` has no profiles. Saved queries, Fields and CSV are the explorer's and have no counterpart in production's list. New here and not in production: the CPU strip, Total and change columns, the change sentence, Per request, Largest changes, other hosts in Compare with, capture buttons.

**Known gaps.**
- Errors and Explore show v9.11.0 on a fifth of payment-service's traffic, without tying it to a host. Profiles shows v9.10.1 on every host, so the two versions cannot be compared here.
- Only payment-service's profiles are split between endpoints by its own request and time shares. For the other services the split comes from the stacks' weights (5.4), so it follows the catalogue's names and not its request rates.
- Services other than payment-service carry a trace only on captures of the last hour (5.5).

**Questions for the user.** What is recommended is what will be built.
1. **Download the profile file?** Production shows its size and hash but has no download (R30). Recommended: leave it out; there is no file behind the demo, and offering one would invent a capability.
2. **Is the CPU by service strip welcome on the list?** It is the one element production has no trace of. Recommended: keep; without it the page still cannot answer its first question. **Answered 2026-12-29: no, removed.**
3. **Newest first in the table** although G6 asks for worst first in lists? Recommended: yes, as Traces, Logs and MTraces are; `vs 1 hour earlier` sorts worst first in one click.

---

## Appendix A. The stack seeds (`src/data/profileStacks.js`)

Each stack is one path from the thread's first frame to the leaf, frames split by `|`. `[quiet, peak]` are relative weights within a service and type; `lerp` by the incident's weight picks between them. `ep` is the request it serves, an endpoint of `endpointsOf(service)`; `layer` the Latency Drilldown layer its wall time belongs to; `lock` marks a wait for a pool; `type` the allocated type; `obj` the object size.

```js
// Each service: prefix aliases, then leaf stacks. A stack's weights are [quiet, peak]
// per type, relative within its service and type; `ep` ties it to a request.
const JREQ = 'java.lang.Thread.run|java.util.concurrent.ThreadPoolExecutor.runWorker|org.apache.tomcat.util.net.NioEndpoint$SocketProcessor.doRun|com.cubedemo.server.HttpServer.dispatch|com.cubedemo.service.RequestHandler.handle|org.springframework.web.servlet.DispatcherServlet.doDispatch|org.springframework.web.method.support.InvocableHandlerMethod.doInvoke|java.lang.reflect.Method.invoke'
const POOL = 'redis.clients.jedis.JedisPool.getResource|redis.clients.jedis.util.Pool.getResource|org.apache.commons.pool2.impl.GenericObjectPool.borrowObject'
const PARK = 'org.apache.commons.pool2.impl.LinkedBlockingDeque.pollFirst|java.util.concurrent.locks.AbstractQueuedSynchronizer$ConditionObject.awaitNanos|jdk.internal.misc.Unsafe.park'
const READ = 'sun.nio.ch.NioSocketImpl.implRead|sun.nio.ch.SocketDispatcher.read0'
const MYSQL = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeQuery|com.mysql.cj.jdbc.ClientPreparedStatement.executeQuery|com.mysql.cj.protocol.a.NativeProtocol.sendQueryPacket'
const POSTGRES = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeQuery|org.postgresql.jdbc.PgPreparedStatement.executeQuery|org.postgresql.core.v3.QueryExecutorImpl.execute|org.postgresql.core.v3.QueryExecutorImpl.processResults'
const MYSQLW = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeUpdate|com.mysql.cj.jdbc.ClientPreparedStatement.executeUpdate|com.mysql.cj.protocol.a.NativeProtocol.sendQueryPacket'
const OKHTTP = 'okhttp3.internal.connection.RealCall.execute|okhttp3.internal.http1.Http1ExchangeCodec.readResponseHeaders'
const TLS = 'okhttp3.internal.connection.RealCall.execute|okhttp3.internal.http1.Http1ExchangeCodec.writeRequest|sun.security.ssl.SSLSocketImpl$AppOutputStream.write|sun.security.ssl.SSLCipher$T13GcmWriteCipherGenerator$GcmWriteCipher.encrypt'
const JSONW = 'org.springframework.http.converter.json.AbstractJackson2HttpMessageConverter.writeInternal|com.fasterxml.jackson.databind.ObjectWriter.writeValue|com.fasterxml.jackson.databind.ser.BeanSerializer.serialize'
const JSONR = 'org.springframework.http.converter.json.AbstractJackson2HttpMessageConverter.read|com.fasterxml.jackson.databind.ObjectReader.readValue|com.fasterxml.jackson.databind.deser.BeanDeserializer.deserialize'
const EXC = 'redis.clients.jedis.exceptions.JedisPoolException.<init>|java.lang.Throwable.fillInStackTrace'
const LOGW = 'java.lang.Thread.run|ch.qos.logback.core.AsyncAppenderBase$Worker.run|ch.qos.logback.core.OutputStreamAppender.append'
const AGENT = 'java.lang.Thread.run|datadog.trace.common.writer.TraceProcessingWorker$SerializingHandler.run|datadog.trace.common.writer.PayloadDispatcherImpl.addTrace'
const GC = 'GangWorker::run|G1ParTask::work'
const JIT = 'CompileBroker::compiler_thread_loop|C2Compiler::compile_method'

/** The background stacks every JVM here runs, by service package. */
const HIKARI = 'com.zaxxer.hikari.HikariDataSource.getConnection|com.zaxxer.hikari.pool.HikariPool.getConnection|com.zaxxer.hikari.util.ConcurrentBag.borrow|java.util.concurrent.SynchronousQueue.poll|jdk.internal.misc.Unsafe.park'
const jvmBackground = (w) => [
  { p: `${GC}|G1ParScanThreadState::copy_to_survivor_space`, cpu: w.gc },
  { p: `${GC}|G1RemSet::scan_rem_set`, cpu: [w.gc[0] * 0.4, w.gc[1] * 0.5] },
  { p: `${JIT}|PhaseIdealLoop::build_and_optimize`, cpu: [w.jit[0] * 0.6, w.jit[1] * 0.6] },
  { p: `${JIT}|PhaseChaitin::Register_Allocate`, cpu: [w.jit[0] * 0.4, w.jit[1] * 0.4] },
  { p: `${AGENT}|datadog.trace.common.writer.ddagent.TraceMapperV0_5.map`, cpu: w.agent, alloc: [w.agentAlloc[0], w.agentAlloc[1]], type: 'byte[]' },
  { p: `${LOGW}|ch.qos.logback.classic.PatternLayout.doLayout|ch.qos.logback.classic.pattern.ThrowableProxyConverter.throwableProxyToString|java.lang.StringBuilder.append`, cpu: w.logTrace, alloc: w.logTraceAlloc, type: 'char[]' },
  { p: `${LOGW}|ch.qos.logback.core.recovery.ResilientOutputStreamBase.write`, cpu: w.log, alloc: [w.logTraceAlloc[0] * 0.2, w.logTraceAlloc[1] * 0.1], type: 'byte[]' },
]

/* ---------- payment-service ---------- */
const C = 'com.cubedemo.payment.PaymentsController'
// endpoint: its controller method. How much of the traffic and of the time each takes is data/profiles.js's to look up.
const PAYMENT_ENDPOINTS = [
  ['POST /v1/payments/:id/capture', 'capture'],
  ['GET /v1/payments/:id', 'get'],
  ['POST /v1/payments', 'create'],
  ['PATCH /v1/payments/:id', 'update'],
  ['GET /v1/payments/:id/status', 'status'],
]
const PAY = 'com.cubedemo.payment'
// one request's work. `on` = the endpoints that do it. `layer` = the Latency Drilldown layer its wall time belongs to.
const PAYMENT_WORK = [
  { on: 'cgnus', p: `${PAY}.cache.SessionCache.get|${POOL}|${PARK}`, layer: 'redis', wall: [2.4, 200], lock: true },
  { on: 'cgnus', p: `${PAY}.cache.SessionCache.get|redis.clients.jedis.Jedis.get|redis.clients.jedis.Protocol.read|${READ}`, layer: 'redis', wall: [5.6, 10], cpu: [0.5, 0.5] },
  { on: 'cgnu', p: `${PAY}.cache.SessionCache.get|${POOL}|org.apache.commons.pool2.impl.GenericObjectPool.create|redis.clients.jedis.JedisFactory.makeObject|redis.clients.jedis.Connection.connect|sun.security.ssl.SSLSocketImpl.startHandshake`, layer: 'redis', wall: [0.1, 4], cpu: [0.1, 6.5] },
  { on: 'cgnu', p: `${PAY}.cache.SessionCache.get|redis.clients.jedis.util.Pool.getResource|${EXC}`, layer: 'app', wall: [0.02, 3], cpu: [0.02, 6], alloc: [0.2, 90], type: 'java.lang.Object[]' },
  { on: 'gn', p: `${PAY}.cache.SessionCache.get|${PAY}.session.SessionCodec.decode|com.fasterxml.jackson.databind.ObjectMapper.readValue|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextToken`, layer: 'app', wall: [2, 3], cpu: [2.2, 2.2], alloc: [140, 140], type: 'java.lang.String' },
  { on: 'gs', p: `${PAY}.dao.TransactionDao.findById|${MYSQL}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [15, 22], cpu: [0.4, 0.4] },
  { on: 'gs', p: `${PAY}.dao.TransactionDao.findById|com.mysql.cj.jdbc.result.ResultSetImpl.getObject|com.mysql.cj.result.SqlTimestampValueFactory.createFromTimestamp`, layer: 'app', wall: [1, 1.4], cpu: [1.4, 1.4], alloc: [60, 60], type: 'java.time.LocalDateTime' },
  { on: 'cnu', p: `${PAY}.dao.TransactionDao.save|${MYSQLW}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [26, 40], cpu: [0.5, 0.5] },
  { on: 'cnu', p: `${PAY}.dao.TransactionDao.save|org.springframework.transaction.interceptor.TransactionInterceptor.invoke|com.mysql.cj.jdbc.ConnectionImpl.commit|com.mysql.cj.protocol.a.NativeProtocol.sendCommand|${READ}`, layer: 'mysql', wall: [8, 12], cpu: [0.3, 0.3] },
  { on: 'cgnus', p: `${PAY}.dao.TransactionDao.findById|${HIKARI}`, layer: 'mysql', wall: [0.5, 0.9], lock: true },
  { on: 'cn', p: `${PAY}.gateway.StripeGateway.charge|${OKHTTP}|${READ}`, layer: 'http', wall: [24, 44], cpu: [0.5, 0.5] },
  { on: 'cn', p: `${PAY}.gateway.StripeGateway.charge|${TLS}`, layer: 'app', wall: [1.4, 1.6], cpu: [2.2, 2.2], alloc: [90, 90], type: 'byte[]' },
  { on: 'cn', p: `${PAY}.sms.SmsSender.send|com.twilio.rest.api.v2010.account.MessageCreator.create|com.twilio.http.TwilioRestClient.request|${OKHTTP}|${READ}`, layer: 'http', wall: [18, 32], cpu: [0.4, 0.4] },
  { on: 'cn', p: `${PAY}.risk.RiskScorer.score|${PAY}.risk.FeatureVector.build|java.util.HashMap.resize`, layer: 'app', wall: [2.6, 4], cpu: [3.2, 3.4], alloc: [210, 210], type: 'java.util.HashMap$Node[]' },
  { on: 'cn', p: `${PAY}.risk.RiskScorer.score|${PAY}.risk.GradientModel.predict`, layer: 'app', wall: [3, 4.6], cpu: [4.2, 4.4], alloc: [12, 12], type: 'double[]' },
  { on: 'cgnus', p: `${JSONW}|com.fasterxml.jackson.core.json.UTF8JsonGenerator.writeString`, layer: 'app', wall: [2.4, 4], cpu: [2.6, 2.8], alloc: [160, 170], type: 'byte[]' },
  { on: 'cnu', p: `${JSONR}|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextFieldName`, layer: 'app', wall: [1.6, 2.4], cpu: [1.8, 1.8], alloc: [110, 110], type: 'java.lang.String' },
  { on: 'cgnu', p: `${PAY}.audit.AuditTrail.record|java.security.MessageDigest.digest|sun.security.provider.SHA2.implCompress0`, layer: 'app', wall: [1.2, 1.8], cpu: [1.6, 1.6], alloc: [18, 18], type: 'byte[]' },
]
const EPKEY = { capture: 'c', get: 'g', create: 'n', update: 'u', status: 's' }
const PAYMENT_BG = [
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.LedgerReconciler.match|java.util.TreeMap.getEntry`, cpu: [13.5, 14], alloc: [40, 40], type: 'java.util.TreeMap$Entry' },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.LedgerReconciler.match|java.math.BigDecimal.compareTo`, cpu: [8, 8.2] },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.StatementParser.parse|java.lang.String.split`, cpu: [8.4, 8.8], alloc: [362, 362], type: 'java.lang.String[]' },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.events.WebhookDispatcher.deliver|javax.crypto.Mac.doFinal|com.sun.crypto.provider.HmacCore.engineDoFinal`, cpu: [5.2, 5.6], alloc: [36, 36], type: 'byte[]' },
  { p: `java.lang.Thread.run|io.micrometer.core.instrument.push.PushMeterRegistry.publishSafely|io.micrometer.core.instrument.distribution.TimeWindowPercentileHistogram.accumulate`, cpu: [2.6, 2.7], alloc: [14, 14], type: 'long[]' },
  ...jvmBackground({ gc: [1.5, 4.4], jit: [5, 4.2], agent: [3.4, 7.5], agentAlloc: [46, 90], logTrace: [0.3, 17], logTraceAlloc: [4, 520], log: [1.2, 5.5] }),
]

/* ---------- order-service, shipment-service: one shape, their own classes ---------- */
const jvmService = (o) => {
  const B = `${JREQ}|com.cubedemo.${o.pkg}.${o.ctrl}`
  const work = [
    { m: 'create', p: `com.cubedemo.${o.pkg}.client.PaymentClient.charge|org.springframework.web.client.RestTemplate.doExecute|${OKHTTP}|${READ}`, layer: 'http', wall: o.pay, cpu: [0.5, 0.5] },
    { m: 'create', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.save|${MYSQLW}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [o.db, o.db], cpu: [0.5, 0.5] },
    { m: 'create', p: `${o.hot[0]}`, layer: 'app', wall: [4, 4], cpu: [o.hot[1], o.hot[1]], alloc: [o.hot[2], o.hot[2]], type: o.hot[3] },
    { m: 'create', p: `${JSONR}|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextFieldName`, layer: 'app', wall: [2, 2], cpu: [2.4, 2.4], alloc: [120, 120], type: 'java.lang.String' },
    { m: 'create', p: `com.cubedemo.${o.pkg}.client.PaymentClient.charge|com.cubedemo.${o.pkg}.client.RetryPolicy.onFailure|java.lang.Throwable.fillInStackTrace`, layer: 'app', wall: [0.05, 0.6], cpu: [0.05, 1.4], alloc: [0.5, 26], type: 'java.lang.Object[]' },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|${MYSQL}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [o.db * 0.7, o.db * 0.7], cpu: [0.4, 0.4] },
    { m: 'create', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.save|${HIKARI}`, layer: 'mysql', wall: [0.9, 1.1], lock: true },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|${HIKARI}`, layer: 'mysql', wall: [0.6, 0.7], lock: true },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.CommerceDao.find|${POSTGRES}|${READ}`, layer: 'postgresql', wall: [3, 3], cpu: [0.4, 0.4] },
    { m: 'get', p: `${JSONW}|com.fasterxml.jackson.core.json.UTF8JsonGenerator.writeString`, layer: 'app', wall: [3, 3], cpu: [3.4, 3.4], alloc: [180, 180], type: 'byte[]' },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|org.hibernate.loader.Loader.doQuery|org.hibernate.type.descriptor.java.JavaTypeDescriptor.wrap`, layer: 'app', wall: [2, 2], cpu: [2.8, 2.8], alloc: [95, 95], type: 'java.lang.Object[]' },
  ]
  const eps = { create: `POST ${o.route}`, get: `GET ${o.route}` }
  return [
    ...work.map(({ m, p, ...rest }) => ({ ...rest, p: `${B}.${m}|${p}`, ep: eps[m] })),
    { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${o.job}`, cpu: [o.jobCpu, o.jobCpu], alloc: [114, 114], type: 'java.util.ArrayList' },
    ...jvmBackground({ gc: [0.6, 0.7], jit: [1.6, 1.6], agent: [1.6, 1.8], agentAlloc: [40, 44], logTrace: [0.1, 0.9], logTraceAlloc: [2, 24], log: [0.6, 0.8] }),
  ]
}

/* ---------- node: notify-service, demo-nodejs-service ---------- */
const NREQ = 'processTicksAndRejections (node:internal/process/task_queues)|parserOnIncoming (node:_http_server)|app (express/lib/express.js)|handle (express/lib/router/index.js)|next (express/lib/router/index.js)|handle_request (express/lib/router/layer.js)'
const nodeService = (o) => [
  { p: `${NREQ}|${o.h1}|${o.tpl}`, ep: o.ep1, cpu: [o.w[0], o.w[0]], heap: [9, 9] },
  { p: `${NREQ}|${o.h1}|${o.lib}`, ep: o.ep1, cpu: [o.w[1], o.w[1]], heap: [6, 6] },
  { p: `${NREQ}|${o.h1}|json (express/lib/response.js)|stringify (express/lib/response.js)|JSON.stringify`, ep: o.ep1, cpu: [o.w[2], o.w[2]], heap: [3, 3] },
  { p: `${NREQ}|${o.h2}|${o.db}`, ep: o.ep2, cpu: [o.w[3], o.w[3]], heap: [14, 14] },
  { p: `${NREQ}|${o.h2}|json (express/lib/response.js)|stringify (express/lib/response.js)|JSON.stringify`, ep: o.ep2, cpu: [o.w[4], o.w[4]], heap: [2, 2] },
  { p: `${NREQ}|jsonParser (body-parser/lib/types/json.js)|read (body-parser/lib/read.js)|JSON.parse`, ep: o.ep1, cpu: [o.w[5], o.w[5]], heap: [5, 5] },
  { p: 'processTicksAndRejections (node:internal/process/task_queues)|_flush (dd-trace/packages/dd-trace/src/exporters/agent/writer.js)|encode (dd-trace/packages/dd-trace/src/encode/0.4.js)|_encodeMap (dd-trace/packages/dd-trace/src/encode/0.4.js)', cpu: [o.w[6], o.w[6]], heap: [7, 7] },
  { p: 'Garbage Collection|Scavenge', cpu: [o.w[7], o.w[7]] },
  { p: 'Garbage Collection|Mark-Compact', cpu: [o.w[8], o.w[8]] },
  { p: 'processTimers (node:internal/timers)|listOnTimeout (node:internal/timers)|' + o.timer, cpu: [o.w[9], o.w[9]], heap: [o.cache, o.cache] },
  { p: 'Module._load (node:internal/modules/cjs/loader)|Module._compile (node:internal/modules/cjs/loader)', heap: [22, 22] },
]

/* ---------- go: search-service ---------- */
const G = 'github.com/cubedemo/search-service'
const GREQ = `net/http.(*conn).serve|net/http.serverHandler.ServeHTTP|github.com/go-chi/chi/v5.(*Mux).ServeHTTP|${G}/middleware.Auth.func1|${G}/server.(*Server).ServeHTTP`
const goService = [
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.(*Catalog).score|${G}/index.bm25`, ep: 'GET /v1/search', cpu: [21, 21], heap: [3, 3], obj: 96 },
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.(*Catalog).score|sort.Slice|sort.insertionSort_func`, ep: 'GET /v1/search', cpu: [9, 9], heap: [2, 2], obj: 48 },
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.tokenize|strings.FieldsFunc|unicode/utf8.DecodeRuneInString`, ep: 'GET /v1/search', cpu: [8, 8], heap: [2.4, 2.4], obj: 32 },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/mongo.(*Collection).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*connection).readWireMessage|internal/poll.(*FD).Read|syscall.Syscall`, ep: 'GET /v1/search', cpu: [9, 9], heap: [4, 4], obj: 4096 },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/mongo.(*Collection).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*connection).readWireMessage|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark`, ep: 'GET /v1/search', goroutine: [3, 3] },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*pool).checkOut|runtime.selectgo`, ep: 'GET /v1/search', cpu: [0.6, 0.6], block: [26, 26] },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/bson.Unmarshal|go.mongodb.org/mongo-driver/bson/bsoncodec.(*StructCodec).DecodeValue|reflect.Value.Set`, ep: 'GET /v1/search', cpu: [12, 12], heap: [9, 9], obj: 256 },
  { p: `${GREQ}|${G}/handler.Search|encoding/json.Marshal|encoding/json.structEncoder.encode|runtime.mallocgc`, ep: 'GET /v1/search', cpu: [7, 7], heap: [5, 5], obj: 1024 },
  { p: `${GREQ}|${G}/handler.Search|compress/gzip.(*Writer).Write|compress/flate.(*compressor).deflate`, ep: 'GET /v1/search', cpu: [6, 6], heap: [16, 16], obj: 65536 },
  { p: `${GREQ}|${G}/handler.Search|${G}/cache.(*LRU).Put|sync.(*Mutex).Unlock`, ep: 'GET /v1/search', cpu: [0.8, 0.8], mutex: [34, 34] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/index.(*Trie).Walk|${G}/index.(*Trie).Walk|${G}/index.(*node).child`, ep: 'POST /v1/search', cpu: [6, 6], heap: [1, 1], obj: 64 },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|sync.(*Mutex).Lock|sync.(*Mutex).lockSlow`, ep: 'POST /v1/search', cpu: [1.2, 1.2], block: [38, 38] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|sync.(*Mutex).Unlock`, ep: 'POST /v1/search', cpu: [0.4, 0.4], mutex: [58, 58] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|${G}/cache.(*LRU).entry`, ep: 'POST /v1/search', heap: [28, 28], obj: 512 },
  { p: `${G}/index.(*Refresher).Run|${G}/index.(*Refresher).rebuild|${G}/index.(*Catalog).Add|runtime.growslice|runtime.mallocgc`, cpu: [6, 6], heap: [74, 74], obj: 2048 },
  { p: `${G}/index.(*Refresher).Run|${G}/index.(*Refresher).rebuild|${G}/index.(*Catalog).Add|sync.(*RWMutex).Unlock`, cpu: [0.2, 0.2], mutex: [8, 8] },
  { p: `${G}/index.(*Refresher).Run|runtime.selectgo|runtime.gopark`, goroutine: [1, 1], block: [9, 9] },
  { p: 'runtime.gcBgMarkWorker|runtime.gcDrain|runtime.scanobject', cpu: [9, 9] },
  { p: 'runtime.gcBgMarkWorker|runtime.gopark', goroutine: [4, 4] },
  { p: 'runtime.mstart|runtime.schedule|runtime.findRunnable|runtime.netpoll', cpu: [3, 3] },
  { p: 'gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*tracer).worker|gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*payload).push|github.com/tinylib/msgp/msgp.(*Writer).WriteMapStrStr', cpu: [1.7, 1.7], heap: [3, 3], obj: 256 },
  { p: 'gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*tracer).worker|runtime.selectgo|runtime.gopark', goroutine: [6, 6], block: [14, 14] },
  { p: 'net/http.(*conn).serve|net/http.(*connReader).backgroundRead|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark', goroutine: [64, 64] },
  { p: 'net/http.(*conn).serve|bufio.(*Reader).Peek|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark', goroutine: [41, 41], heap: [5, 5], obj: 4096 },
  { p: 'go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*Server).update|runtime.selectgo|runtime.gopark', goroutine: [9, 9], block: [13, 13] },
]

/* ---------- python: analytics-service ---------- */
const P = 'run (threading.py)|_worker (concurrent/futures/thread.py)|handle (gunicorn/workers/gthread.py)|wsgi_app (flask/app.py)|full_dispatch_request (flask/app.py)|dispatch_request (flask/app.py)'
const pyService = [
  { p: `${P}|track (analytics/api/events.py)|validate (analytics/schema.py)|iter_errors (jsonschema/validators.py)|descend (jsonschema/validators.py)`, ep: 'POST /v1/analytics', cpu: [19, 19], layer: 'app', wall: [2.0, 2.0] },
  { p: `${P}|track (analytics/api/events.py)|loads (json/__init__.py)|raw_decode (json/decoder.py)`, ep: 'POST /v1/analytics', cpu: [9, 9], layer: 'app', wall: [0.9, 0.9] },
  { p: `${P}|track (analytics/api/events.py)|insert_batch (analytics/store.py)|execute (pymysql/cursors.py)|_read_bytes (pymysql/connections.py)|readinto (socket.py)`, ep: 'POST /v1/analytics', cpu: [4, 4], layer: 'mysql', wall: [6.4, 6.4] },
  { p: `${P}|track (analytics/api/events.py)|insert_batch (analytics/store.py)|mogrify (pymysql/cursors.py)|escape_string (pymysql/converters.py)`, ep: 'POST /v1/analytics', cpu: [13, 13], layer: 'app', wall: [1.3, 1.3] },
  { p: `${P}|report (analytics/api/reports.py)|rollup (analytics/aggregates.py)|groupby (pandas/core/frame.py)|agg (pandas/core/groupby/generic.py)|_cython_agg_general (pandas/core/groupby/groupby.py)`, ep: 'GET /v1/analytics', cpu: [17, 17], layer: 'app', wall: [1.7, 1.7] },
  { p: `${P}|report (analytics/api/reports.py)|rollup (analytics/aggregates.py)|read_sql (pandas/io/sql.py)|_read_bytes (pymysql/connections.py)|readinto (socket.py)`, ep: 'GET /v1/analytics', cpu: [3, 3], layer: 'mysql', wall: [3.1, 3.1] },
  { p: `${P}|report (analytics/api/reports.py)|jsonify (flask/json/__init__.py)|iterencode (json/encoder.py)`, ep: 'GET /v1/analytics', cpu: [9, 9], layer: 'app', wall: [0.9, 0.9] },
  { p: 'run (threading.py)|flush (analytics/buffer.py)|compress (gzip.py)', cpu: [7, 7] },
  { p: 'run (threading.py)|periodic (ddtrace/internal/periodic.py)|_encode (ddtrace/internal/writer/writer.py)', cpu: [5, 5] },
]

export const STACKS = {
  'payment-service': () => {
    const out = []
    for (const [ep, m] of PAYMENT_ENDPOINTS) {
      const k = EPKEY[m]
      for (const w of PAYMENT_WORK) {
        if (!w.on.includes(k)) continue
        out.push({ ...w, on: undefined, p: `${JREQ}|${C}.${m}|${w.p}`, ep })
      }
    }
    return [...out, ...PAYMENT_BG]
  },
  'order-service': () => jvmService({ pkg: 'order', ctrl: 'OrderController', dao: 'OrderDao', route: '/v1/order', pay: [30, 142], db: 26, hot: ['com.cubedemo.order.pricing.PriceEngine.quote|com.cubedemo.order.pricing.RuleSet.apply|java.util.stream.ReferencePipeline.collect', 5.5, 150, 'java.util.ArrayList'], job: 'com.cubedemo.order.sync.InventorySync.run|com.cubedemo.order.sync.InventorySync.reconcile|java.util.HashMap.putVal', jobCpu: 5.9 }),
  'shipment-service': () => jvmService({ pkg: 'shipment', ctrl: 'ShipmentController', dao: 'ShipmentDao', route: '/v1/shipment', pay: [26, 100], db: 22, hot: ['com.cubedemo.shipment.route.RoutePlanner.plan|com.cubedemo.shipment.route.RoutePlanner.relax|java.util.PriorityQueue.siftDown', 7, 90, 'java.util.PriorityQueue'], job: 'com.cubedemo.shipment.track.CarrierPoller.run|com.cubedemo.shipment.track.CarrierPoller.parse|java.util.regex.Pattern$Loop.match', jobCpu: 4.6 }),
  'notify-service': () => nodeService({ h1: 'send (notify-service/routes/notify.js)', h2: 'bulkSync (notify-service/routes/notify.js)', ep1: 'POST /v1/notify', ep2: 'POST /v1/notify/bulk-sync', tpl: 'render (notify-service/templates/render.js)|compile (handlebars/dist/cjs/handlebars/compiler/compiler.js)', lib: 'sign (notify-service/lib/webhook.js)|Hmac.update (node:internal/crypto/hash)', db: 'find (mongodb/lib/collection.js)|deserialize (bson/lib/bson.cjs)|deserializeObject (bson/lib/bson.cjs)', timer: 'drain (notify-service/queue/outbox.js)', cache: 11, w: [24, 13, 11, 14, 6, 9, 7, 6, 3, 7] }),
  'demo-nodejs-service': () => nodeService({ h1: 'addItem (demo-nodejs-service/routes/cart.js)', h2: 'getCart (demo-nodejs-service/routes/cart.js)', ep1: 'POST /v1/cart', ep2: 'GET /v1/cart', tpl: 'totals (demo-nodejs-service/lib/totals.js)|reduce (demo-nodejs-service/lib/totals.js)', lib: 'log (console.js)|formatWithOptions (node:internal/util/inspect)', db: 'query (mysql2/lib/connection.js)|parse (mysql2/lib/packets/packet.js)', timer: 'heartbeat (demo-nodejs-service/server.js)', cache: 4, w: [12, 16, 9, 15, 7, 8, 14, 6, 3, 10] }),
  'search-service': () => goService,
  'analytics-service': () => pyService,
}
```

## Appendix B. The reference model

This is what the measured figures were computed with, run against the repo's modules. Port it: the maths and constants are the design, the terse style is not. Fold in the exports of 5.2 (they take a profile where the model takes an instance and a start) and memoise trees by id and sample type.

`data/profiles.js`, the model:

```js
import { BASE_TIME, REFERENCE_WINDOW, incidentWeightOver, noiseAt, sampleAt } from '@/data/timeWindow'
import { redEndpointsForWindow, runtimeProfile, serviceProfile } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { RUNTIME_HOSTS, livesOf } from '@/data/runtimeHosts'
import { largestRemainder } from '@/utils/apportion'
import { STACKS } from '@/data/profileStacks'

export const BASE_SEC = Math.floor(BASE_TIME.getTime() / 1000)
export const CAPTURE_SEC = 300
export const UPLOAD_SEC = 20

// ms of CPU per request, and CPU seconds a capture spends outside requests.
export const INSTANCES = [
  ...RUNTIME_HOSTS.map((h, i) => ({ service: 'payment-service', host: h.id, runtime: 'java', seed: 22000 + i, phase: [47, 131, 203, 0][i], rt: h })),
  { service: 'order-service', host: 'ip-10-0-143-40', runtime: 'java', seed: 22010, phase: 88, cpuMs: 17, bgSec: 24 },
  { service: 'shipment-service', host: 'ip-10-0-143-40', runtime: 'java', seed: 22011, phase: 166, cpuMs: 15, bgSec: 19 },
  { service: 'notify-service', host: 'ip-10-0-130-150', runtime: 'nodejs', seed: 22012, phase: 112, cpuMs: 3.1, bgSec: 4.5 },
  { service: 'search-service', host: 'ip-10-0-144-12', runtime: 'go', seed: 22013, phase: 219, cpuMs: 11.5, bgSec: 5.5 },
  { service: 'analytics-service', host: 'ip-10-0-129-151', runtime: 'python', seed: 22014, phase: 64, cpuMs: 4.6, bgSec: 5.8 },
  { service: 'demo-nodejs-service', host: 'minikube', runtime: 'nodejs', source: 'opentelemetry', seed: 22015, phase: 251, cpuMs: 3.6, bgSec: 1.1 },
]
export const typesOf = inst => (inst.source === 'opentelemetry' ? ['cpu'] : TYPES[inst.runtime])
export const TYPES = { java: ['cpu', 'wall_time', 'alloc_space', 'lock_time'], go: ['cpu', 'heap', 'goroutine', 'block', 'mutex'], nodejs: ['cpu', 'heap'], python: ['cpu', 'wall_time'] }

export const at = t => { const m = (BASE_SEC - t) / 60; return { t, ms: t * 1000, m, durMin: 5, w: incidentWeightOver(m, 5) } }
const mean5 = (profile, t) => { let s = 0; for (let k = 0; k < 5; k++) { const tt = t + k * 60; const m = (BASE_SEC - tt) / 60; s += sampleAt(profile, { t: tt, ms: tt * 1000, m, durMin: 1, w: incidentWeightOver(m, 1) }) } return s / 5 }

const runsOf = inst => inst.rt ? livesOf(inst.rt, BASE_SEC) : [{ from: -Infinity, to: BASE_SEC, running: true }]
// every capture start of an instance in [from, to): finite runs count from the process start; an older run is phased.
export function capturesOf(inst, from, to) {
  const out = []
  for (const r of runsOf(inst)) {
    const origin = Number.isFinite(r.from) ? r.from : (r.running ? BASE_SEC : r.to) - inst.phase - UPLOAD_SEC
    const end = r.running ? BASE_SEC - UPLOAD_SEC : r.to
    const lo = Math.max(from, Number.isFinite(r.from) ? r.from : -1e15)
    let k = Math.ceil((lo - origin) / CAPTURE_SEC)
    for (let t = origin + k * CAPTURE_SEC; t < to && t + CAPTURE_SEC <= end; t += CAPTURE_SEC) out.push(t)
  }
  return out
}
const loadShare = (inst, t) => {
  if (!inst.rt) return 1
  let sum = 0
  for (const h of RUNTIME_HOSTS) { const up = livesOf(h, BASE_SEC).reduce((s, l) => s + Math.max(0, Math.min(t + 300, l.to) - Math.max(t, l.from)), 0) / 300; sum += h.load * up }
  return inst.rt.load / sum
}
export const requestsOf = (inst, t) => Math.round(mean5(serviceProfile(inst.service).rpm, t) * 5 * loadShare(inst, t))
export const avgMsOf = (inst, t) => mean5(serviceProfile(inst.service).avg, t)

const stackMemo = new Map()
const stacksOf = svc => { if (!stackMemo.has(svc)) stackMemo.set(svc, STACKS[svc]()); return stackMemo.get(svc) }
// payment-service's traffic and time by endpoint, as the catalogue and the Overview's Time consumed give them. Looked up on
// first use: services.js hands out jitter seeds in the order its tables are built.
let shares = null
const shareOf = ep => {
  if (!shares) {
    const list = endpointsOf('payment-service'); const all = list.reduce((s, e) => s + e.rpm.baseline, 0)
    const time = new Map(redEndpointsForWindow(REFERENCE_WINDOW).map(r => [r.endpoint, r.timeConsumedPct]))
    shares = new Map(list.map(e => [e.endpoint, { requests: e.rpm.baseline / all, time: time.get(e.endpoint) }]))
  }
  return shares.get(ep)
}
const lerp = (qp, w) => qp[0] + (qp[1] - qp[0]) * w
const KEY = { cpu: 'cpu', wall_time: 'wall', alloc_space: 'alloc', heap: 'heap', goroutine: 'goroutine', block: 'block', mutex: 'mutex' }

// weights of each stack of a type at weight w, request stacks scaled by endpoint
export function weightsOf(inst, type, t) {
  const w = at(t).w
  const list = stacksOf(inst.service)
  if (type === 'lock_time') return weightsOf(inst, 'wall_time', t).map((v, i) => (list[i].lock ? v : 0))
  const k = KEY[type]
  // endpoint scaling for payment-service
  const isPay = inst.service === 'payment-service'
  const epSum = {}
  if (isPay && type === 'wall_time') for (const s of list) if (s.ep && s.wall) epSum[s.ep] = (epSum[s.ep] ?? 0) + lerp(s.wall, w)
  return list.map((s, i) => {
    if (!s[k]) return 0
    let v = lerp(s[k], w)
    if (isPay && s.ep) v *= type === 'wall_time' ? shareOf(s.ep).time / epSum[s.ep] : shareOf(s.ep).requests
    return v * (1 + (noiseAt(inst.seed * 131 + i, t) - 0.5) * 0.12)
  })
}
export function totalOf(inst, type, t) {
  const n = requestsOf(inst, t)
  const w = at(t).w
  switch (type) {
    case 'cpu': {
      if (inst.rt) {
        // Runtime tab: fleet cpuPct x host factor
        let sum = 0, c = 0
        for (const h of RUNTIME_HOSTS) if (livesOf(h, BASE_SEC).some(l => l.from <= t && l.to >= t + 300)) { sum += h.load; c++ }
        return mean5(runtimeProfile('cpuPct'), t) / 100 * 300e9 * inst.rt.load / (sum / c)
      }
      const grow = inst.runtime === 'java' ? 1 + 0.08 * w : 1
      return (n * inst.cpuMs * 1e6 + inst.bgSec * 1e9) * grow * (1 + (noiseAt(inst.seed, t) - 0.5) * 0.06)
    }
    case 'wall_time': return n * avgMsOf(inst, t) * 1e6
    case 'lock_time': return null
    case 'alloc_space': return n * (inst.rt ? 1.05e6 : 0.7e6) * (inst.rt ? 1 + 0.55 * w : 1 + 0.04 * w) + (inst.rt ? 3.6e8 : 1.6e8)
    case 'heap': return (inst.runtime === 'go' ? 186e6 : inst.service === 'notify-service' ? 78e6 : 41e6) * (1 + (noiseAt(inst.seed + 5, t) - 0.5) * 0.14)
    case 'goroutine': return Math.round(128 * (1 + (noiseAt(inst.seed + 6, t) - 0.5) * 0.12))
    case 'block': return n * 0.21e6 * (1 + (noiseAt(inst.seed + 7, t) - 0.5) * 0.2)
    case 'mutex': return n * 0.038e6 * (1 + (noiseAt(inst.seed + 8, t) - 0.5) * 0.25)
  }
}
const UNIT = { cpu: 1e7, wall_time: 1e7, lock_time: 1e7, alloc_space: 1, heap: 1, goroutine: 1, block: 1e3, mutex: 1e3 }
export function lockShare(inst, t) {
  const w = at(t).w; const list = stacksOf(inst.service); const isPay = inst.service === 'payment-service'
  const ep = {}; let lock = 0, all = 0
  for (const s of list) if (s.wall) { const k = s.ep ?? ''; (ep[k] ??= { all: 0, lock: 0 }); const v = lerp(s.wall, w); ep[k].all += v; if (s.lock) ep[k].lock += v }
  for (const [name, e] of Object.entries(ep)) { const k = isPay ? shareOf(name).time / e.all : 1; lock += e.lock * k; all += e.all * k }
  return lock / all
}
export const totalFor = (inst, type, t) => {
  const u = UNIT[type]
  if (type === 'lock_time') return Math.round(totalFor(inst, 'wall_time', t) / u * lockShare(inst, t)) * u
  return Math.round(totalOf(inst, type, t) / u) * u
}
export function leaves(inst, type, t) {
  const list = stacksOf(inst.service); const u = UNIT[type]
  if (type === 'wall_time' || type === 'lock_time') {
    const ws = weightsOf(inst, 'wall_time', t)
    const L = totalFor(inst, 'lock_time', t) / u
    const lock = largestRemainder(ws.map((v, i) => (list[i].lock ? v : 0)), L)
    if (type === 'lock_time') return lock.map(v => v * u)
    const rest = largestRemainder(ws.map((v, i) => (list[i].lock ? 0 : v)), totalFor(inst, 'wall_time', t) / u - L)
    return lock.map((v, i) => (v + rest[i]) * u)
  }
  return largestRemainder(weightsOf(inst, type, t), totalFor(inst, type, t) / u).map(v => v * u)
}
export function tree(inst, type, t, vals = leaves(inst, type, t), keep = () => true) {
  const root = { name: 'root', value: 0, self: 0, children: new Map() }
  stacksOf(inst.service).forEach((s, i) => {
    const v = vals[i]
    if (!v || !keep(s, i)) return
    let n = root; root.value += v
    let path = s.p.split('|')
    if (type === 'heap' && inst.runtime === 'go') while (path.at(-1).startsWith('runtime.')) path = path.slice(0, -1)
    for (const f of path) { if (!n.children.has(f)) n.children.set(f, { name: f, value: 0, self: 0, children: new Map() }); n = n.children.get(f); n.value += v }
    n.self += v
  })
  return root
}
```

`data/profiles.js`, trace ids (5.5):

```js
import { decodeRequestId, endpointModel, requestHost, requestSample } from '@/data/requestLatency'
import { spanRows } from '@/data/tracesExplorer'

const CAPTURE_EP = 'POST /v1/payments/:id/capture'
const captureKey = (inst, t) => inst.seed + ':' + t
const minute = t => { const m = (BASE_SEC - t) / 60; return { t, ms: t * 1000, m, durMin: 1, w: incidentWeightOver(m, 1) } }
const captureAt = (inst, sec) => capturesOf(inst, sec - CAPTURE_SEC, sec + 1).find(t => t <= sec && sec < t + CAPTURE_SEC)
let captureModel = null
const model = () => (captureModel ??= endpointModel('payment-service', CAPTURE_EP))

// Only the slowest tail can hold a host's slowest request, and it is a fraction of the requests to draw.
const tailNs = t => { let low = Infinity; for (let k = -1; k < 6; k++) low = Math.min(low, sampleAt(model().p90, minute(t + k * 60))); return low * 0.95e6 }
const slowestOn = (host, t, loNs) => {
  let best = null
  for (const r of requestSample(model(), { start: t, end: t + CAPTURE_SEC }, loNs ? { loNs } : {}, 4000)) if ((!best || r.durationNs > best.durationNs) && requestHost(r.traceId) === host) best = r
  return best?.traceId ?? null
}

// The other services: the slowest seeded trace of the reference hour in each capture, built once.
let seededIds = null
const seeded = () => {
  if (seededIds) return seededIds
  const slowest = new Map()
  for (const r of spanRows) {
    const inst = r.spanKind === 'server' && INSTANCES.find(i => i.service === r.service && !i.rt); const sec = r.time.getTime() / 1000
    const t = inst && sec >= BASE_SEC - 3600 ? captureAt(inst, sec) : null
    if (t == null) continue
    const was = slowest.get(captureKey(inst, t)); if (!was || r.durationNs > was.ns) slowest.set(captureKey(inst, t), { id: r.traceId, ns: r.durationNs })
  }
  return (seededIds = new Map([...slowest].map(([k, v]) => [k, v.id])))
}

const found = new Map()
export function traceIdOf(inst, t) {
  const k = captureKey(inst, t)
  if (!inst.rt) return seeded().get(k) ?? ''
  if (!found.has(k)) found.set(k, slowestOn(inst.host, t, tailNs(t)) ?? slowestOn(inst.host, t, 0) ?? '')
  return found.get(k)
}
/** Without working anything out: '' for a capture with no trace, null for one that has a trace nobody has asked for yet. */
export const knownTraceId = (inst, t) => (inst.rt ? found.get(captureKey(inst, t)) ?? null : seeded().get(captureKey(inst, t)) ?? '')
/** An id says when its request ran and on which host, so it can only belong to one capture. */
export function lookUpTraces(ids) {
  for (const id of ids) {
    const ref = decodeRequestId(id)
    if (ref?.serviceId !== 'payment-service' || ref.endpoint !== CAPTURE_EP) continue
    const inst = INSTANCES.find(i => i.rt && i.host === requestHost(id)); const t = captureAt(inst, ref.timeMs / 1000)
    if (t != null) traceIdOf(inst, t)
  }
}
export function* fillTraceIds(from, to) { for (const inst of INSTANCES) if (inst.rt) for (const t of capturesOf(inst, from, to)) yield traceIdOf(inst, t) }
```

`utils/frames.js` and `utils/flame.js`:

```js
const starts = (s, list) => list.some(p => s.startsWith(p))
export function categoryOf(name, rt) {
  if (rt === 'java') {
    if (!name.includes('.') || /^(GangWorker|G1|CompileBroker|C2|Phase)/.test(name)) return 'runtime'
    if (starts(name, ['com.cubedemo.'])) return 'app'
    if (starts(name, ['java.', 'javax.', 'jdk.', 'sun.', 'com.sun.'])) return 'runtime'
    if (starts(name, ['org.springframework.', 'org.apache.tomcat.', 'org.apache.catalina.', 'org.hibernate.'])) return 'framework'
    if (starts(name, ['redis.clients.', 'org.apache.commons.pool2.', 'com.mysql.', 'org.postgresql.', 'com.zaxxer.', 'okhttp3.', 'com.twilio.'])) return 'client'
    if (starts(name, ['datadog.', 'io.micrometer.', 'ch.qos.logback.'])) return 'telemetry'
    return 'library'
  }
  if (rt === 'go') {
    if (name.startsWith('github.com/cubedemo/')) return 'app'
    if (starts(name, ['gopkg.in/DataDog/', 'github.com/tinylib/msgp'])) return 'telemetry'
    if (starts(name, ['go.mongodb.org/'])) return 'client'
    if (starts(name, ['github.com/go-chi/', 'net/http.'])) return 'framework'
    if (!name.split('/')[0].includes('.') || /^[a-z]+(\/[a-z0-9]+)*\./.test(name)) return 'runtime'
    return 'library'
  }
  const file = name.match(/\(([^()]*)\)$/)?.[1] ?? ''
  if (rt === 'nodejs') {
    if (!file || file.startsWith('node:') || file === 'console.js') return 'runtime'
    if (/^(notify-service|demo-nodejs-service)\//.test(file)) return 'app'
    if (file.startsWith('dd-trace/')) return 'telemetry'
    if (/^(express|body-parser)\//.test(file)) return 'framework'
    if (/^(mongodb|mysql2|bson)\//.test(file)) return 'client'
    return 'library'
  }
  if (file.startsWith('analytics/')) return 'app'
  if (file.startsWith('ddtrace/')) return 'telemetry'
  if (/^(flask|gunicorn)\//.test(file)) return 'framework'
  if (/^pymysql\//.test(file)) return 'client'
  if (/^(pandas|jsonschema)\//.test(file)) return 'library'
  return 'runtime'
}
export const topOf = tr => { const m = new Map(); const w = (n, seen, d) => { const e = m.get(n.name) ?? { self: 0, total: 0, depth: d }; e.self += n.self; if (!seen.has(n.name)) e.total += n.value; e.depth = Math.min(e.depth, d); m.set(n.name, e); const s2 = new Set(seen).add(n.name); n.children.forEach(c => w(c, s2, d + 1)) }; w(tr, new Set(), 0); m.delete('root'); return m }
/** The function that says where the difference went, or null when nothing stands out from the noise. */
export function biggestMove(A, B, rt) {
  const a = topOf(A), b = topOf(B); const base = Math.max(A.value, B.value)
  const rows = [...new Set([...a.keys(), ...b.keys()])].map(name => ({ name, now: a.get(name)?.total ?? 0, was: b.get(name)?.total ?? 0, depth: (a.get(name) ?? b.get(name)).depth }))
    .map(r => ({ ...r, d: r.now - r.was, pts: (A.value ? r.now / A.value : 0) * 100 - (B.value ? r.was / B.value : 0) * 100 }))
    .filter(r => !['runtime', 'framework'].includes(categoryOf(r.name, rt)) && Math.abs(r.pts) >= 8 && Math.sign(r.pts) === Math.sign(r.d))
  const most = (list, key) => Math.max(0, ...list.map(r => Math.abs(r[key])))
  if (!rows.length || most(rows, 'd') < 0.08 * base) return null
  // What carries the change and stands out by it: a controller around it grew by as much, and barely moved in share.
  const c = rows.filter(r => Math.abs(r.d) >= 0.6 * most(rows, 'd')); const near = c.filter(r => Math.abs(r.pts) >= 0.7 * most(c, 'pts'))
  // One call path explains it equally all the way down: the function whose share moved most, and of equals the one nearest the thread's start.
  const least = Math.min(...near.map(r => Math.abs(r.d))); const same = near.filter(r => Math.abs(r.d) <= least * 1.05)
  const pick = same.filter(r => Math.abs(r.pts) >= most(same, 'pts') - 1).sort((x, y) => x.depth - y.depth)[0]
  return { ...pick, nowPct: pick.now / A.value * 100, wasPct: pick.was / B.value * 100 }
}
export function merge(A, B) { // baseline B, head A
  const node = (name, b, h) => { const names = new Set([...(b?.children.keys() ?? []), ...(h?.children.keys() ?? [])]); const kids = [...names].map(n => node(n, b?.children.get(n), h?.children.get(n))); const width = Math.max(b?.self ?? 0, h?.self ?? 0) + kids.reduce((s, k) => s + k.width, 0); return { name, baseline: b?.value ?? 0, head: h?.value ?? 0, width, kids } }
  return node('root', B, A)
}
```
