# Profiles: what production does

Production CubeAPM's continuous profiling section as it stood on **2026-12-28** (chunks `Profiles-DYIiu2Sr.js`, `ProfileDetail-BdSXDLG8.js`, `ProfileDiff-D99rZiCC.js`): the list (`/profiles`), a profile (`/profiles/:id`), the diff (`/profiles/diff`) and the Profiles tab of a trace. It records what production *does*, not what we should build.

**How it was studied.** Three sources, cross-checked:

- **Driving the live section** at `https://playground.cubeapm.com/profiles`, read-only, at 1440 × 1000, in IST (UTC+5:30).
- **The page's own code**, read for the states the demo data cannot reach.
- **The public docs**, `docs.cubeapm.com/profiling` and its `explore`, `datadog`, `newrelic` and `opentelemetry` pages.

**Not observed.** The trace page's Profiles tab loads through a POST (`/api/v1/profiles/for-trace`). The study's read-only guard aborts POSTs it does not know, so that tab's filled state is read from code. The demo holds one service, one source and one runtime, so everything about Java, New Relic, OpenTelemetry, endpoints and allocated types is also read from code and docs.

Conventions: quoted strings are exact copy. **(code)** means read in the code, not seen on screen. **(inferred)** means deduced. Defects are numbered R1–R40 so a design can cite them.

---

## 1. Screens

### 1.1 Place and header

- Sidebar: flame icon, caption `Profiles`, tooltip `Profiles`, between MTraces and Errors.
- Header of the list: title `Profiles`; environment picker (hidden while `UNSET` is the only environment); time range (`Last 1 hour`); refresh; auto-refresh (`Off`).
- Header of a profile: back arrow, title `Profile`, and `Compare with ⌄` at the right. No time range, no refresh.
- Header of the diff: back arrow, title `Diff: <service>`, or `Profile diff` before a baseline is chosen.

### 1.2 The list, `/profiles`

Top to bottom: filter rail on the left (resizable); search bar; timeline; table.

**Filter rail.** Head `FILTERS` with an × (`clear all`). Four groups, in this order: `service`, `profile.source`, `profile.runtime`, `profile.type`. Each group has:

- its name, which folds it;
- `1 total, 0 selected`. Both are buttons: `selected` shows only the ticked values, `total` shows all;
- an × (`clear`);
- a `search` field once the group is long (code);
- values alphabetical, each with a checkbox and a blue count (raw number: `10075`).

The counts of a group ignore that group's own picks and respect the others. Empty group: `nothing to show`; no search match: `no match for "<text>"`.

**Search bar.** A LogsQL editor holding `*` by default, a clock button, and `🔍 Search`.

- Rail ticks are written into the query: one value gives `profile.type:="cpu"`, two give `profile.type:in("cpu","heap")`. Unticking the last value restores `*`.
- Typing suggests field names, then values after `:="`.
- Enter or `Search` runs it.
- The clock opens the last 10 queries for this environment, newest first, each with its age (`less than a minute ago`). Tooltip: `Search history`, or `No recent searches for this env` (disabled). Rail ticks are not recorded; typed queries are.

**Timeline.** A 112 px card, `Total 55` centred over blue bars; y ticks 0 and 4. Tooltip: date and time, `42 minutes ago`, `profiles  5 profiles`. Dragging zooms the page's time range. Large totals shorten: `Total 10.07K`.

**Table.** Newest first. No column sorts.

| Column | Width | Content |
|---|---|---|
| (edge) | 2 px | The profile type's colour |
| (button) | 22 px | A 12 px list icon, tooltip `Open profile`; the only way to open a row |
| `Time` | 112 | `2026-12-28` over `13:19:51.272` |
| `service` | 160 | Name; below it, when sent, the process: `<container id, 12 chars> · pid 7`, `runtime 1a2b3c4d`, or `java · pid 7` (code) |
| `source` | 120 | Chip: `Datadog`, `New Relic`, `OpenTelemetry` |
| `runtime` | 90 | `go` |
| `type` | 130 | Coloured chip |
| `host` | 120 | Wraps onto three lines |
| `samples` | 90, right | `150` |
| `size` | 80, right | `6.9 KB` |
| `trace_id` | 250 | 32 hex characters in link blue, or `-` in link blue |

- **Clicking a cell** in service, source, runtime, type, host or trace_id opens a menu: `Include in Query`, `Exclude from Query`, `Copy Text`. It appends `field:="value"` or `NOT field:="value"`.
- **Clicking** Time, samples or size does nothing.
- 200 rows load, then 200 more as the end scrolls near, with `loading` under the table.
- On a refresh, rows newer than the last newest one flash blue for one second.

**Type chip and edge colours:** cpu `#ef4444`, alloc_space `#f97316`, jfr-source `#a855f7`, heap `#14b8a6`, goroutine `#22c55e`, mutex `#3b82f6`, block `#ec4899`, lock_time `#6366f1`, wall_time `#06b6d4`, gc_time `#64748b`, anything else `#9ca3af`.
**Source chips:** Datadog violet, New Relic emerald, OpenTelemetry yellow.

### 1.3 A profile, `/profiles/:id`

**Title row.** Service, type chip, and under them `total 5.14 s`. At the right, `sample-type [cpu (nanoseconds) ⌄]`.

**Facts card,** six columns:

| Label | Example |
|---|---|
| `service` | `analytics-service v1.135.7` |
| `env` | `-` |
| `host` | `cubedemo-prod-eks-5b8c9d2e1f-v41zx` |
| `runtime` | `go go1.24.2` |
| `agent` | chip `Datadog`, then `v1.75.0` |
| `profile_type` | chip `cpu` |
| `time` | `Dec 28, 13:19:51.272 - 13:24:51.272 (300 s)` |
| `samples` | `150` |
| `pprof_size` | `6.9 KB` |
| `sha256` | `be8c8ca6…` with a copy button and the full value on hover |

Shown only when sent (code): `profiler` (when it differs from the library version), `container.id`, `process.pid`, `process.executable.name`, `profile.runtime_id`; for New Relic `entity.guid`, `instrumentation.name`, `instrumentation.provider`, `collector`. The trace id is **not** shown.

**Tabs:** `Flame`, `Top 50`, `Sandwich`, `Diff`. New Relic adds `JVM Health` before Diff (code). `Diff` is not a tab: it leaves for the diff page with this profile as the baseline.

#### Flame

1. **Trend strip**, 56 px, no axes: an orange line. Left caption `cpu samples per minute, 30m either side`; right caption `click a point to open that capture; the vertical line is this profile`. A dashed green line reads `you are here`. Tooltip: `150 samples, 1 capture`. A click opens the capture with the most samples in that minute.
2. **Controls:**
   - `Search frames (regex)`, with `2 matches`, `press Enter`, `invalid regex` and `clear`. Escape clears it;
   - `view`: `Full Stack`, `Only My Code`, `Libraries`, `Infrastructure`. The frames outside the choice are dimmed;
   - `color by`: `Library category`, `Value heatmap`, `Function name`;
   - `group by`: `Method`, `Class`, `Package`.
3. **Left column**, 248 px:
   - `Endpoints` (tick to limit the profile to some HTTP routes; a verb chip, the path, its value, copy);
   - `Method` (100 rows by self value; tick to highlight), or `Allocated Type` when the sample type is `alloc_space`. Each has a filter field: `Filter endpoints`, `Filter methods`, `Filter types`. Row tooltip: `total 2.75 s, self 2.75 s, 53.5% of profile`.
4. **Flame graph.** Caption row: sample type and unit, `total 5.14 s`, `wider = bigger contribution; rows above = callees` (tooltip), `click a frame to zoom`, then `search active`, `back (1)` and `reset`.
   - Root at the bottom, 18 px rows, frames under 2 px left out. Children run largest first.
   - Hover: the browser's own tooltip, `net/http.(*conn).serve (4.13 s 80.4%)`.
   - Click zooms to that frame **and** writes its name into the search. Matches turn magenta `#E600E6`.
   - `reset` zooms out and clears the search.
   - With `Library category`, a legend of the categories present sits under it.

**Library categories (code)** are Java package prefixes: Application (everything unmatched), Spring, Tomcat, JDK, JSON, ORM, Netty, Messaging, gRPC, Tracing, Cloud SDK, Logging, Reactive, Other. `Only My Code` keeps Application; `Infrastructure` keeps JDK, Tomcat and Netty; `Libraries` keeps the rest, except Other.
**Value heatmap** steps by share of the root: under 20% `#fde68a`, 40% `#fcd34d`, 60% `#fb923c`, 80% `#f87171`, above `#dc2626`.

#### Top 50

- Caption: `cpu (nanoseconds)`, `total 5.14 s`, `self = exclusive, total = inclusive (self + callees)`. Then the same frame search, `showing 14`, and `click a column header to sort`.
- Columns: `FUNCTION`, `SELF`, `TOTAL`, `SELF %`, `TOTAL %` (over a bar).
- Sorted by **total**, descending. The server returns the 50 functions with the highest **self**.

#### Sandwich

- `focus function [Pick a function from the Top-50 list ⌄]` and `callers above, callees below`.
- Two flame graphs: `callers, paths into <function>` and `callees, paths from <function>`.
- Before a pick: `Pick a function from the dropdown above to render the caller (incoming paths) + callee (outgoing paths) flames around it. The dropdown is populated from the Top-50 list for the active sample-type column.`

#### JVM Health (code)

New Relic Java only. Six charts over the page's time range: CPU load, Heap memory, Garbage collection, Thread allocation (bytes / sec), Metaspace, Thread context switches. They are metrics (`jfr.*`), not profile data.

### 1.4 Compare with, and the diff

**Menu.** `1 hour ago  12:28`, `Yesterday, same time  2026-12-27 07:49`, `Last week, same time  2026-12-21 07:49`, then `Same in <service>` for the same service in other environments (code), then `Pick another record manually`. While looking: `resolving`; nothing found: `no match`.

- A time choice makes the found profile the **baseline** and the open one the **head**.
- `Pick another record manually` makes the open one the **baseline**.

**Diff page.**
- `BASELINE [picker]  swap  HEAD [picker]`. The pickers list the last 7 days' 50 newest profiles, searched by service, each as service, type chip, `12-28 13:19:51`. Once one side is set, only its type is offered.
- `root delta +290 ms (+6.0%), 4.85 s to 5.14 s` (red up, blue down) or `no change at root, 5.14 s to 5.14 s`, and the sample-type picker.
- A flame graph with a legend: blue `faster / removed`, grey `unchanged`, red `slower / new`, then `widths preserved, colours encode delta`. A frame's width is the larger of the two values. Hover: `runtime.gcBgMarkWorker  [340 ms to 500 ms, +160 ms (+47.1%)]`; also `(new)`, `(removed)`, `unchanged`.

### 1.5 The trace's Profiles tab, `/apm/inspect/:traceId`

Fourth tab above the waterfall: `Summary`, `Database`, `Errors`, `Profiles`. It exists only on the full trace page, not in the Traces drawer. Contents (code, except the first two lines and the error state):

- `☑ narrow to selected span (GET /v1/shipments)`, ticked on arrival; at the right the count by runtime, in the form `<n> records · <n> go, <n> java`.
- Table: `Service` (with the waterfall's colour), `Env`, `Profile Type`, `Samples`, `Duration`, `Time`. Newest first.
- A row opens the profile **in a new tab**. A Datadog profile opens whole. Only the other sources carry the trace id along.
- Traces over 10,000 spans: `This trace has <n> spans; profiles can be looked up for traces of up to 10000.`

---

## 2. URL dialect

| Path | Parameter | Values, default |
|---|---|---|
| `/profiles` | `query` | LogsQL filter; absent means `*` |
| | `services`, `runtimes`, `profile_types`, `trace_id` | Older links: comma-separated, turned into a `query` (code) |
| | `time`, `refresh`, `env`, `account` | App-wide. `time` is a preset (`24h`, `7d`) or `<iso>~<iso>` |
| `/profiles/:id` | `sample_type` | A name from the profile's `sample_types`; default its `default_sample_type` |
| | `view` | `flame` (default, not written), `top`, `sandwich`, `jvm-health` |
| | `function_search` | Regex; also written by a frame click and by Method ticks |
| | `flame_view` | `full` (default), `only-my-code`, `libraries`, `infrastructure` |
| | `flame_color` | `library` (default), `heatmap`, `function` |
| | `group_by` | `method` (default), `class`, `package` |
| | `focus` | Sandwich's function |
| | `endpoint` | Comma-separated routes; `__none__` for none |
| | `trace_id` | Keeps only that trace's samples |
| `/profiles/diff` | `baseline`, `head` | Profile ids |
| | `sample_type`, `trace_id` | As above; nothing on the page writes `trace_id` |

- **A profile id** is `<start in ns>:<sha256>`, so it is long: `1798444191272504785:be8c8ca6…9ba4`.
- **Defaults are left out** of the URL. Zoom depth is not in it.
- **Leaving a profile** drops its parameters, except `group_by`, which stays on the diff's URL.
- **Remembered in the browser:** `profiles-recent-filters` (10 queries, by environment), `profiles-filter-rail-width`, `facetpanel.collapse.profiles`, and `trace-tables-height` for the trace tab.

### Query syntax

LogsQL filters over profile fields, no pipes (`pipes are not supported in the profiles query`). Tried on an hour of 55 profiles:

| Query | Rows |
|---|---|
| `service:analytics*` | 55 |
| `NOT profile.type:="cpu"` | 44 |
| `(profile.type:="cpu" OR profile.type:="heap") version:="v1.135.7"` | 22 |
| `profile.pprof_size:>5000` | 11 |
| `trace_id:*` | 11 |
| `host.name:~"v41zx$"` | 55 |
| `cpu`, `analytics-service` | 0: a bare word matches nothing |
| `profile.type:=CPU` | 0: case-sensitive |

Fields that suggest values: `service`, `env`, `profile.type`, `profile.runtime`, `profile.source`, `profile.format`, `host.name`, `process.executable.name`, `version`, `profile.library_version`, `profile.profiler_version`, `profile.runtime_version`. Without: `container.id`, `process.pid`, `process.executable.path`, `profile.runtime_id`, `trace_id`, `span_id`, `sample_count`, `profile.duration_ns`, `profile.pprof_size`, `profile.sha256`.

---

## 3. Data

All under `/api/v1/profiles/`, all GET but the last.

| Call | Feeds | Parameters |
|---|---|---|
| `fields` | Field suggestions | |
| `field_values` | Rail, value suggestions, environments | `field`, `query`, `env`, `start`, `end`, `limit=200` |
| `list` | Table, pickers, comparison lookup | `query`, `env`, `start`, `end`, `limit=200`, `cursor`; also `service`, `profile_type` |
| `sparkline` | Timeline, trend strip | as `list`, plus `bucket` (seconds) and `anchor_ts_nanos` |
| `detail` | Facts card | `id` |
| `flamegraph` | Flame, Sandwich, totals | `id`, `sample_type`, `trace_id`, `endpoint` |
| `top` | Top 50 (`k=50`), Method (`k=100`) | the same |
| `endpoint-breakdown` | Endpoints | `id`, `sample_type` |
| `label-breakdown` | Allocated Type | `id`, `sample_type`, `label=alloc.type`, `method_filter` |
| `diff` | Diff | `baseline`, `head`, `sample_type`, `trace_id` |
| `for-trace` (POST) | Trace tab | `trace_id`, `span_ids`, `runtime_ids`, `services`, `start`, `end`, `span_id` when narrowed |

Timeline bucket: range ÷ 60, from 1 s to 1 h (60 s for an hour, 360 s for 6 h, 1,440 s for a day, 3,600 s from two and a half days up).

### Record

```json
{ "id": "1798444191272504785:be8c8ca6…", "start_nanos": 1798444191272504785, "duration_nanos": 300000000000,
  "service": "analytics-service", "version": "v1.135.7", "host": "cubedemo-prod-eks-5b8c9d2e1f-v41zx",
  "source": "datadog", "runtime": "go", "profile_type": "cpu", "format": "pprof-gzip",
  "sample_count": 150, "pprof_size": 7115, "pprof_sha256": "be8c8ca6…",
  "trace_id": "09096e8bfab7b3e614e9c95a5f0bf83d", "span_id": "315e5b78522ef87c",
  "library_version": "v1.75.0", "profiler_version": "v1.75.0", "runtime_version": "go1.24.2" }
```

`detail` adds `sample_types: [{name, unit}]` and `default_sample_type`. Optional fields (code): `env`, `container_id`, `process_pid`, `process_executable_name`, `process_executable_path`, `runtime_id`, and New Relic's four.

### The demo's workload

- One Go service, one host. **Every 5 minutes, five profiles** (block, cpu, goroutine, heap, mutex) with the same start and a 300 s duration: 55 an hour, 10,075 in 7 days. `version` steps about once an hour.
- `sample_count` is **always 150**. It is not the total of the `samples` type (514 in the example); it looks like the number of sample records in the file (inferred).
- Only cpu rows carry `trace_id` and `span_id`: a real trace inside the window, and in it an `analytics-service` server span.
- No endpoint labels: `{"endpoints":[{"endpoint":"","value":5140000000,"percent":100}]}`.

### Types, units, magnitudes

Three captures each. Default sample type in bold.

| Type | Sample types | Root totals | File size |
|---|---|---|---|
| cpu | `samples` count; **`cpu`** ns | 498–548; 4.98–5.48 s (each sample is 10 ms, about 1.7% of one core) | 5.8–6.9 KB |
| heap | `alloc_objects` count; `alloc_space` bytes; `inuse_objects` count; **`inuse_space`** bytes | 26.9k–31.4k; 7.3–8.9 MB; 13.4k–15.7k; 838–979 KB | 4.1–4.2 KB |
| block | `contentions` count; **`delay`** ns | 351–375; 16.7–18.2 ms | 3.5–3.6 KB |
| mutex | `contentions` count; **`delay`** ns | 368–394; 17.0–17.2 ms | 3.5–3.6 KB |
| goroutine | **`goroutine`** count | 618–696 | 2.9–3.0 KB |

Other sources (docs): Datadog Java sends cpu, alloc_space, wall_time, gc_time, lock_time and an unreadable `jfr-source` row per upload. Python, PHP, Ruby, .NET and native come as one combined row holding all types. New Relic Java is CPU as sample counts. OpenTelemetry eBPF is CPU, one profile per process every few seconds.

### The tree

`flamegraph` returns `{name, value, self?, children?}`; `value` is inclusive, `self` is present only on leaves here. Every type has the **same 15 frames, 6 levels deep**; only the shares move, by a few points per capture. `~` is `github.com/cubedemo/analytics-service`.

| Frame | cpu | heap in use | block delay | goroutine |
|---|---|---|---|---|
| root | 5.14 s | 1,002,432 B | 18.19 ms | 696 |
| `net/http.(*conn).serve` | 80.4% | 79.8% | 83.2% | 81.8% |
| › `~/server.(*Server).ServeHTTP` | 80.4% | 79.8% | 83.2% | 81.8% |
| › › `~/handler.Create` | 59.7% | 60.7% | 66.7% | 62.2% |
| › › › `~/store.(*MySQL).Insert` › `database/sql.(*DB).ExecContext` | 53.5% | 50.5% | 53.4% | 52.9% |
| › › › `encoding/json.Marshal` › `runtime.mallocgc` | 6.2% | 10.2% | 13.3% | 9.3% |
| › › `~/handler.Query` | 20.6% | 19.1% | 16.5% | 19.5% |
| › › › `~/store.(*Redis).Get` › `internal/poll.(*FD).Read` | 13.6% | 11.2% | 9.3% | 10.8% |
| › › › `compress/gzip.(*Writer).Write` | 7.0% | 7.9% | 7.2% | 8.8% |
| `~/worker.(*Pool).run` › `runtime.selectgo` | 9.9% | 8.0% | 10.4% | 11.9% |
| `runtime.gcBgMarkWorker` | 9.7% | 12.1% | 6.5% | 6.3% |

- `top`: `[{name, self, total}]`, self descending; 14 rows here (root left out).
- `diff`: `{name, baseline, head, baseline_self?, head_self?, children?}`.
- **Filtered to its trace**, the example cpu profile falls from 5.14 s to **50 ms**, one path ending in `~/handler.Query` › `~/store.(*Redis).Get` › `internal/poll.(*FD).Read`. A trace with no samples gives `{"name":"root","value":0}`.
- An empty list is `{"records":null}`.
- `start_nanos` is a JSON number too large for JavaScript: the browser reads …504785 as …504800. The id, a string, is exact.

### Formatting

- **Time:** ns, μs, ms, s in steps of 1,000, up to two decimals with trailing zeros dropped: `5.14 s`, `700 ms`, `18.19 ms`, `1.7 ms`. It never reaches minutes: 5 minutes is `300 s`.
- **Bytes:** steps of 1,024, one decimal, two from GB: `978.9 KB`.
- **Counts:** thousands separators, `31,395`. **Shares:** one decimal.

---

## 4. Journeys

| # | Who, why | Path today |
|---|---|---|
| J1 | A service owner: *why is this service using so much CPU?* | Sidebar › Profiles › tick service and `cpu` › the row's icon › read the widest top frames › Top 50 › click `SELF` |
| J2 | On call: *this request was slow; which code was it in?* | Traces › trace page › Profiles tab › untick `narrow to selected span`, or click `widen to the whole trace` › row (new tab) › the whole 5 minutes, not the request |
| J3 | After a deploy: *did it get slower?* | A cpu profile › Compare with › `Yesterday, same time` › read red frames |
| J4 | *What changed between the bad hour and a good one?* | Compare with › `Pick another record manually` › find one among 50 rows by time |
| J5 | *Memory keeps growing* | Tick `heap` › open › `inuse_space` › diff against an hour ago. `alloc_space` shows churn instead |
| J6 | *Requests wait but CPU is low* | Tick `block` or `mutex` › open › `delay` |
| J7 | *Are goroutines leaking?* | Tick `goroutine` › open captures one by one; no chart shows the count over time |
| J8 | *Who calls this hot function?* | Profile › Sandwich › pick the function |
| J9 | *Which endpoint burns the CPU?* | Profile › Endpoints › tick a route. Needs endpoint labels |
| J10 | *Find the profile for a trace id I have* | Search `trace_id:="…"`, or Include in Query on a cell |
| J11 | *Is it one bad pod?* | Tick by `host.name` in the query (no rail group), open one per host; no merge |
| J12 | A JVM owner: *is it garbage collection?* | New Relic profile › JVM Health |

**Links in:** the sidebar and the trace page's Profiles tab. Nothing from a service page, Errors, Alerts, Logs, Infrastructure or Explore.
**Links out:** other profiles (trend strip, diff). Nothing to a trace, a service page, a host or logs. There is no download and no Create Alert.

---

## 5. States

| State | What shows |
|---|---|
| First load, list | `loading` in the middle; a spinner in the timeline |
| No profiles in range | `No profiles in the selected time range`, nothing else. No link to the setup docs |
| Filters match nothing | `No profiles match the current filters` / `The list endpoint returned zero records for the active env / service / runtime / type / trace_id selections within this time window. Try widening the time range or clearing a filter below.` / `clear filters` |
| Bad query | Two red cards, `Failed to load profiles` and `Timeline unavailable`, each with the raw `HTTP 400: … {"error":"invalid query: …"}` and `Retry`, plus a toast with the same text |
| Refresh fails with rows up | The card turns amber: `Showing the last successful result. Retry to refresh it.` (code) |
| Profile loading | A large spinner, then `loading flame graph`, `loading top functions`; `refetching` pulses while a sample type changes |
| Unknown id | `Profile not found`, the raw 404, `Retry`, and a toast |
| No samples | `No samples for this sample-type column. Try another from the dropdown above, or clear the trace_id filter if one is applied.` |
| No endpoints, Datadog | `No endpoint labels on this profile. Either the DD agent did not bind any requests to samples in this capture, or its trace integration was not active. For Java JFRs, this also depends on the agent emitting datadog.Endpoint events alongside the samples.` New Relic and OpenTelemetry have their own wording (code) |
| No methods | `No methods to show. The profile has no samples for this sample type yet.` |
| Search matches nothing, Top 50 | `No functions match the active frame-search regex. Clear the search or adjust the pattern to see the full top-N.` |
| Filtered to a trace | Amber bar: `Filtered to trace <id>` · `show all samples` |
| `jfr-source` row (code) | `JFR-source records carry the original JFR bytes for provenance.` and advice to open the cpu or alloc_space row |
| Trend strip empty (code) | `Not enough nearby captures to draw a trend strip.` |
| Diff, nothing chosen | `Pick a baseline and a head record above to render the diff flame. Search the dropdowns by service. Both records must share a profile_type (the picker hides records of a different type once one side has been chosen).` |
| Diff, types differ | `Profile types do not match` / `Baseline is cpu and head is heap. A meaningful diff requires both records to share a profile type. Pick a different baseline or head from the dropdowns above.` |
| Trace tab, none (code) | `No profile records overlap this span. widen to the whole trace to see what was captured around it.` or `No profile records overlap this trace.` |
| Trace tab, error | `Failed to load profiles`, the message, `Retry` |

**Permissions:** none specific to Profiles. Nothing in the section writes anything.

---

## 6. Defects and UX problems

### The list

| # | Defect | Evidence |
|---|---|---|
| R1 | A row does not open when clicked; only a 12 px icon does. The docs say "Click a row to open it." | Clicks on Time and samples left the URL unchanged |
| R2 | The list is a log of uploads, not an answer: nothing says which service burns CPU or whether it rose | 55 rows that differ only in type and time |
| R3 | `samples` is 150 on every row, and no column shows the profile's own total (5.14 s) | 150 in every capture over 24 h |
| R4 | One upload fills five rows of the same moment | Five types every 5 minutes |
| R5 | No column sorts | Headers have no handler |
| R6 | A trace id looks like a link but opens a filter menu; the empty `-` is link blue too | Cell menu: Include, Exclude, Copy |
| R7 | Red for cpu, green for goroutine: severity colours used for identity | Type palette |
| R8 | A plain word finds nothing, and the empty state blames the filters | `cpu` returns 0 of 55 |
| R9 | Error text is raw JSON, shown three times | Bad query |
| R10 | Copy speaks of the API: "The list endpoint returned zero records", "clearing a filter below" with none below | Filtered empty state |
| R11 | "No profiles" does not say how to turn profiling on | Empty state |
| R12 | Host and version have no rail group; the host wraps onto three lines | Rail has four groups |
| R13 | Rail ticks never enter the search history | Clock still disabled after two ticks |

### A profile

| # | Defect | Evidence |
|---|---|---|
| R14 | The trend strip plots sample records, so it is a flat line; it should plot the profile's value | 150 at every point, no axis |
| R15 | `samples 150` sits beside `total 5.14 s`, while the `samples` type totals 514 | Facts card |
| R16 | Totals have no context: 5.14 s of CPU over 300 s is about 1.7% of a core, and nothing says so, or how it compares with before | Title row |
| R17 | Library categories know only Java. In Go every frame is Application: one flat blue, `Only My Code` dims only the root, `Libraries` and `Infrastructure` dim everything until the labels cannot be read | Screenshots |
| R18 | `view` does nothing with `color by: Function name` | Infrastructure left every frame lit |
| R19 | `group by: Package` breaks Go names: `~/handler.Create` becomes `github` | Package view |
| R20 | Clicking a frame to zoom also writes a regex into the search, turns the frame magenta and dims the Method list | `function_search=github%5C.com…` |
| R21 | Clicking `root` zooms out but leaves `back (1)` and the search | After a root click |
| R22 | Frame labels are cut from the right, so most read `github.com/cubed…`; the useful end is lost | Flame graph |
| R23 | Frame details are only in the browser's slow tooltip, without self time; frames cannot be reached by keyboard | SVG `<title>` |
| R24 | An empty Endpoints panel takes the best part of the left column and pushes Method below | 310 px of explanation |
| R25 | Top 50 is chosen by self but sorted by total, so the first rows have self 0 | `ServeHTTP` 0 · 4.13 s |
| R26 | Sandwich says `rows above = callees` over the callers graph, where they are callers | Caption is shared |
| R27 | Sandwich on a leaf draws its frame and then says `No samples for this sample-type column`; the right message exists but never shows | `runtime.mallocgc` |
| R28 | `Diff` looks like a tab but leaves the page | Tab row |
| R29 | The profile never shows its trace id, and there is no way from a profile to its trace | Facts card |
| R30 | No download, though the file, its size and its hash are all shown | No control or call for it |
| R31 | Five minutes reads `300 s` | `time` |

### Compare

| # | Defect | Evidence |
|---|---|---|
| R32 | `1 hour ago` finds the newest profile in a 60-minute window around that time, so it lands about 25 minutes late | Wanted 12:19:51, got 12:44:51; a day and a week are off by the same |
| R33 | The menu's hints are wrong: `1 hour ago` counts from now, not from the profile, and the other two are in UTC on a page in local time | `12:28`; `07:49` for a 13:19 profile |
| R34 | The button's tooltip lies over the menu and takes the click | `1 hour ago` could not be clicked until the pointer moved away |
| R35 | The tooltip says "with this record as the baseline"; the time choices make it the head | URL after a choice |
| R36 | Child frames can be wider than their parent, and the graph runs off the right edge | Widths use the larger value; `handler.Query` + `handler.Create` exceed `ServeHTTP` |
| R37 | Raw values are compared, so more traffic looks like slower code. The docs warn of it; the page does not | Docs, "Diff" |
| R38 | Two captures always differ by a few percent, and the biggest change is always full red | +6.0% draws a solid red root |

### Trace and profile

| # | Defect | Evidence |
|---|---|---|
| R39 | The trace's tab opens a Datadog profile whole, although `trace_id` narrows it correctly; the sources that cannot be narrowed are the ones given the trace id | 5.14 s against 50 ms; link code |
| R40 | The tab starts narrowed to the root span, but samples belong to the profiled service's own span, so it can open empty (inferred; the docs list it under Troubleshooting). And with another trace's id in the URL the profile reads `total 0` with no banner | The cpu row's span is `analytics-service POST /v1/search`, not the root; `total 0` |

**In the demo data only:** the example's span lasts 14.98 ms but its samples add up to 50 ms of CPU. Our mock data should keep a request's CPU within its span.

---

## 7. For the mock data

- Captures every 5 minutes per service and type, 300 s long, aligned within one upload.
- Give each service its own tree. Production's single 15-frame tree is too small to need a flame graph; real Go and Java profiles run to hundreds of frames and 20–60 levels (inferred).
- Keep the identities: root = sum of children + self; cpu ns = samples × 10 ms; `top.total` ≤ root unless recursive; diff = two trees merged by name.
- cpu rows carry the id of a trace in the window whose span belongs to that service, with CPU no longer than the span.
