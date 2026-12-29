# Mobile: design

The Mobile section (`/mobile`), app monitoring for the Cubedemo Shop phone app. Production is
described in `docs/mobile/reference/production.md`; R1 to R40 are its defects and J1 to J13 its
journeys. "Production" below means that page. Data comes from the generator behind Mobile Traces
(`src/data/mobileTracesExplorer.js`), called **MTraces** here.

Every figure here was measured at 13:30 on December 28, 2026, by a prototype of section 5 run against
the repo's real modules, on the default range, Last 1 hour ("1h") unless a range is named. The demo's
data is drawn back from the moment the page loads, so 5.8 also gives how far each figure moves over
twelve load times. Tests pin those ranges, never the 13:30 value.

Section 7 separates what the **foundation** has landed before this section starts (shared files, closed
to this section's builder) from what the builder writes.

---

## 1. The section in one paragraph

Mobile answers, in this order: **Is the app healthy on people's phones, and compared with the hour
before?** (Overview: crash rate, ANR rate and HTTP error rate, each with its change.)
**Which call is failing or slow, and whose is it?** (External, Errors: the endpoint, its paths, the
backend service that answers, the failed requests themselves.) **Which crash or freeze is worst, whom
does it hit, what happened just before?** (Crashes, ANR: the list, then one page with counts,
breakdown, stack, trail and the request that led to it.) **Is it one phone, one OS or one release?**
(Devices, OS, Release Versions, and the same six filters on every tab.) Every answer leads on: to the
failed requests in MTraces, to one request's trace, or to the backend endpoint that answered.

Two things are true in the demo's last hour, and the page must say both: payments and orders have been
failing on phones for 22 minutes (the shared incident), and release 4.2.8 crashes about twice as often
as 4.2.1 because of one crash that exists only in it.

---

## 2. Decisions

**D1. The Browser page's frame, tab for tab.** Production: a page titled with its tab's name, a joined
radio group top right, no page name. We: `PageBar` with the crumb `CubeAPM / Mobile`, the app picker
and filters in `.card-tab-strip`, `ViewTabs` with production's eight labels and ids, one `.svc-main`
panel. Cost: none; it is `BrowserView` with other bodies. Fixes R32, R38.

**D2. The first app opens.** Production asks for the app on every visit and accepts a backend service's
name as an app. We open `Cubedemo Shop`; an unknown `service` in the URL is corrected to it. The
sidebar reopens the screen Mobile was left on, never another page's query string. Fixes R6, R31.

**D3. One population, so every tab agrees.** Production computes each tab with its own query and gets
three crash rates for one hour. Here one session generator already exists, with exactly 4,096 natural
session identities. We build them twice, once on a quiet day and once inside the incident (about 100 ms
together, on first use), and every figure on every tab is "this share of that population, times the
bucket's sessions", mixing the two by how much of the incident the bucket holds. A filter is a subset of
the same population, so any phone field filters any tab and a table's rows add up to its card. It also
means a failing payment has its real consequence: the checkout stops, so fewer orders are sent. Cost:
the page's figures move if the generator's odds are edited; tests pin the ones that matter. Fixes R3,
R4, R10.

**D4. Volume is MTraces' own.** `mobileVolumeForWindow` (the MTraces histogram) sets sessions,
failures and refusals per bucket. **Failed requests + crashes + ANRs = that histogram's `fail` + `warn`
bands, exactly, in every bucket.** The two mobile pages cannot disagree. Cost: figures sit a little
above production's (3,427 launches an hour against 2,410), because the histogram was calibrated to
production's record count, not its session count.

**D5. One definition each, said on screen.**
Crash rate = sessions that crashed ÷ sessions. ANR rate = Android sessions that froze ÷ Android
sessions (iOS has no ANR). HTTP error rate = failed requests ÷ requests. A user is a device.
Crash-free users = devices with no crash in the range ÷ devices active in the range, over the **whole
range**, not a mean of minutes. So it falls as the range grows (96.3% at an hour, 95% to 96% over a
day, 84% to 91% over a week, depending on when the page was loaded), the card says why, and its line is
the running figure, which ends on the card's number. Production's "Error rate", which counts ANRs, is
called ANR rate. With nothing measured a figure reads `—`, never 0% or 100%. Fixes R3, R5, R12, R28, R30.

**D6. Three figures are judged, with their own thresholds.** Production judges nothing. `status.js`
holds a frozen `MOBILE_THRESHOLDS` beside `PG_THRESHOLDS`: crash rate warns at 1% and is critical at
4%; ANR rate 0.5% and 2.5%; HTTP error rate 3% and 8%. The backend's 1% and 3% would paint nearly
every row red: a phone loses 2% to 3% of its calls in a quiet hour. Crash-free users gets no status,
because it depends on the length of the range. Cost: a third threshold table. Fixes R25.

**D7. A verdict, only when there is one.** **Removed on review, 2026-12-29** (the user's decision): Overview
opens on its cards, and `mobileFindings` is gone. What follows is the record of what was tried. Overview opened with the shared `Nudge` listing at most three
findings: a call that is critical and at least twice as bad as the period before (it names the backend
service, says how that service itself is doing, and opens its endpoint, D17), and a newest release that
crashes at least 1.3 times as often as the one before it (it opens the crash). Nothing to say, nothing
drawn. Fixes J1, R16.

**D8. Six named filters on every tab, and a filter we cannot apply is said out loud.** Production has a
`+ Add` popover over raw field names on three tabs, a hidden `sv` key for the release, and silently
ignores both elsewhere. We show six `FilterSelect`s beside the app picker: Release, Platform, OS,
Device, Country, Connection. They read and write production's `sv` and `filters`. The selects set "is";
`!=`, `in` and `!in` arriving in a link are honoured, shown in words ("Not Pixel 8") and can be cleared.
A pasted link may filter by a field Mobile has no select for (production offers every field of the
stream). It opens without that filter and a toast names it, with a way to the same query in MTraces,
so nobody reads the whole app's figures as filtered ones (section 4). Cost: no way to *build* a "not" or
a list here; that belongs in MTraces, one click away. Fixes R8, R10, R11, R28, R29, R35.

**D9. Picking a row narrows the cards above it.** Production puts a table beside three to five charts
and shrinks them on selection. We use the Browser page's arrangement: three cards, then one panel with
Table | Graph. In table view a picked row narrows the three cards to it; in graph view it isolates its
line in every chart. A strip above the cards (`ScopeBar`, the Runtime tab's) says what is picked,
clears it, and leads on. The pick is in the URL. Cost: the table and all five charts are not on screen
together. Fixes R4, R24, R27.

**D10. External's request paths open under their endpoint.** Production draws a second table, whose rows
are dead links. We use `SortableTable`'s `tree`: an endpoint opens to its paths, with the same columns.
A path names the backend service that answers it, where the demo has one, and opens it on that endpoint
(D17). A pasted `tab=detail&endpoint=/v1/tokens` opens External with that path picked. Fixes R2, R7,
R21.

**D11. Crash and ANR pages are one page.** `FatalDetail` serves both: how many, how much of the total,
how many devices, which releases, since when; a chart of this one against all; a breakdown by device,
OS or release as counts with bars; then one sample, labelled "1 of 40", with Newer and Older. The stack
is on the page, not behind a link, with the app's own frames standing out. Fixes R16, R22, R23, R13.

**D12. The trail names the request that led to the crash.** Each event shows its gap before the crash;
a request shows method, address, status and time, and opens its trace. The failed request the crash
followed is called out above the trail. This works because a sample is a real generated session, so
its requests have trace ids that decode. Fixes R17, J4.

**D13. An ANR's dump is read for you.** Threads are split; the blocked main thread comes first, the
thread holding its lock second, the rest closed. One sentence says who waits for whom, taken from the
dump's own text. Cost: a small parser. Fixes R23, J7.

**D14. A handoff never lands on nothing.** MTraces shows a sample of about 450 rows, so a link to
"payments that failed with 503" could find none. As the Traces page does for Errors, a query that
*names* a crash, an ANR, a session, a path, a status or a phone has matching sessions merged in
(`extraRowsFor`). They are built from the same identities, so every row counted on Mobile has at least
one real session behind it. *Since extended:* a link's query is now counted, not sampled, so the list,
the count and the histogram are the figure that was pressed (5.7).

**D15. Failures are explained, not coded.** Status 0 reads `No answer`, with the reason ("timed out",
"connection lost", "offline"). The chart whose legend ate its plot becomes a small chart per row
(`ErrorGroupsPanel`). Fixes R19, R20, R36, R7.

**D16. Small edits to the generator**, so its records can support this page: the four Android
crashes production has, one iOS crash found only in 4.2.8, ANRs that group (three kinds, a fixed wait,
dumps that include the lock holder), and a session record whose `timeSinceLoad` is the whole session's
length, as production's is. Two Android phones join the vocabulary. MTraces' rows change with it; its
volume does not. Section 5.2.

**D17. A backend link opens the endpoint, and says why the two pages differ.** At 1h phones fail 23.7%
of their calls to `/v1/payments`, and payment-service's own page says 5.8% for the same endpoint. Both
are right: the gateway answers 502 and 503 for calls the service never handles. Left unsaid, the link
would end in doubt. So a call with a backend carries one sentence wherever the reader can leave for it:
`payment-service itself failed 5.8% of the calls it handled. Phones also count calls that never reached
it.` It is on screen in External's strip above the cards, and is the link's title and
description in the tables. The figure is `endpointFiguresForWindow` in `src/data/endpoints.js`, the
Error % card the link lands on. (The SLO section counts the same hour's requests instead of averaging
its minutes, and reads 6.2%; `docs/slo/DESIGN.md` 5.5 says why.) Every such link is
`/service/payment-service?tab=detail&endpoint=POST /v1/payments`: a real address, so a new tab, a copy
or a reload shows the same endpoint. It goes to the Detail tab because the Errors tab cannot be
narrowed to an endpoint. Cost: two figures for one endpoint on one screen, with the reason beside them.

---

## 3. Screens

Common to all tabs.

- **Figures.** Counts `fmtCompact` in cards ("3.4k") and `toLocaleString()` in tables ("3,427");
  percentages two decimals (`fmtPct2`), one in a sentence; `—` for nothing measured.
- **Dates** put the month first: `Dec 28, 13:29` in a table, with the time to the second as its title;
  `Dec 28, 13:29:26` where the second matters; `Dec 13` where the day does.
- **Durations.** How long something has lasted is `formatElapsed` (`utils/alerts/describe.js`), as
  everywhere in the demo: `21m`, `2h 5m`. Session length is `fmtSession`, new in `mobileLabels.js`:
  `formatElapsed` with the seconds kept under an hour (`4m 55s`), because the mean stays under five
  minutes in every range and the minute alone would hide every change. A measured time, such as a
  response, is `fmtLoadTime` (`336 ms`, `1.28 s`). A gap in a trail is `fmtLoadTime` under a minute and
  `formatElapsed` from there.
- **Verbs.** A link into MTraces says `View ... in Mobile Traces`; every other link says `Open ...`.
- **Comparisons.** `prevText` is `previousPeriodText(timeRange)` ("the previous hour").
- **Backend links** go to `serviceUrl(service, 'detail', endpoint)` with a plain click handed to
  `onOpenLink`, and carry D17's sentence.

**Refresh** dims the panel for 280 ms as Browser does. **First load** of the chunk shows
`MobilePageSkeleton`. **Card menus** list production's items. `Create Alert` toasts `Create Alert ·
<card> - mobile alerts aren't available yet.`, the reason Mobile Traces gives for the same item;
`Explore` toasts `Explore · <card> - Explore has no Mobile source yet. The events are in Mobile
Traces.`; `Download CSV` downloads. `Compare` and Expand work on every chart.

**States shared by every tab**

| State | What is shown |
|---|---|
| Nothing measured in the range (it is all in the future) | `EmptyState`, phone icon, `No mobile data in this time range`, `Pick a range that has started.` |
| Filters match no phone (iOS with Pixel 8) | `EmptyState`, `No devices match these filters`, `The app has no sessions from phones like that.`, button `Clear filters` |
| A search matches nothing | The table's own row: `No endpoints match "xyz"` (noun per table) |
| A crash or ANR count of 0 | Rate `0.00%`, table row `No crashes in this time range` / `No ANRs in this time range` |
| Only iOS in scope | ANR rate `—`; the ANR tab shows `EmptyState` `iOS has no ANRs`, `Android reports an app that stops responding. Choose Android, or clear the Platform filter.`, button `Show Android` |
| The page's chunk fails | Nothing new: the app's existing behaviour for a lazy page |

### 3.1 The frame

```
+----------------------------------------------------------------------------------------------------+
| CubeAPM / Mobile                                            [Auto Off v] [Refresh] [Last 1 hour v] |
+----------------------------------------------------------------------------------------------------+
| Service [Cubedemo Shop v]   Release All  Platform All  OS All  Device All  Country All  Connection All
|                                                                                      Clear filters |
| Overview | External | Crashes | Errors | ANR | Devices | OS | Release Versions                     |
+----------------------------------------------------------------------------------------------------+
```

- The bar's order is `PageBar`'s; the sketch does not change it.
- Crumb `CubeAPM` is a real link home. No settings button: Mobile has no settings here, and passing
  `showSettings` would open another service's drawer.
- Picker: `label="Service"`, `noun="app"`, one item, its dot the worst of the three judged figures.
- Filters: each `placeholder="All"`, `clearLabel="All"`. Options: Release `4.2.8`, `4.2.1`, `4.2.0`
  (newest first); Platform `iOS`, `Android`; OS `iOS 18.0`, `iOS 17.6`, `Android 14`, `13`, `12`
  (written in full); Device the seven models by sessions; Country `United States`, `India`, `Canada`,
  `Germany`, `United Kingdom`; Connection `WiFi`, `4G`, `5G`, `3G`. `Clear filters` (a text button)
  appears when any is set. At 900 px the group wraps under the picker.
- Tab icons (lucide): `LayoutDashboard`, `Globe`, `Zap`, `Bug`, `Hourglass`, `Smartphone`, `Cpu`, `Tag`.
- Pressing the lit tab from a crash or ANR page returns to its list.

### 3.2 Overview

```
| [Crash rate      i  ^ :] [ANR rate          i  ^ :] [HTTP error rate   i  ^ :]                     |
|  3.65% ↑0.4%  Warning    2.21% ↓15%    Warning      3.96% ↑38%    Warning                          |
|  ~~~~ chart ~~~~         ~~~~ chart ~~~~            ~~~~ chart ~~~~                                |
| [Crashes 125 ↑12%]       [ANRs 32 ↓5.9%]            [Failed requests 2.1k ↑51%]                    |
| [Response time (avg)]    [Interaction time (avg)]   [Session duration (avg)]                       |
|  359 ms ↑18%              568 ms                     4m 55s                                        |
| [App launches 3.4k]      [App installs 102]         [Requests 53.2k]                               |
```

Four `.charts-row`s of three `SummaryCard`s: production's eight cards and nine charts in twelve cards,
because each card here carries its own chart. The ninth, memory, is on Crashes, where it means
something (R15).

| Card | Title links to | Info text |
|---|---|---|
| Crash rate | Crashes | `Sessions that ended in a crash, out of all sessions. Warning from 1%, critical from 4%.` |
| ANR rate | ANR | `Android sessions in which the app stopped responding, out of all Android sessions. iOS does not report this. Warning from 0.5%, critical from 2.5%.` |
| HTTP error rate | Errors | `Requests that failed, out of all requests the app made: a 4xx or 5xx answer, or no answer at all. A phone loses about 3% in a quiet hour. Warning from 3%, critical from 8%.` |
| Crashes / ANRs / Failed requests | Crashes / ANR / Errors | `How many times the app crashed.` / `How many times the app stopped responding.` / `Requests answered with an error, or not answered.` |
| Response time (avg) | External | `The mean time a request took, as the phone measured it. Requests that timed out count with the time they waited.` |
| Interaction time (avg) | none | `The mean time a screen took to show after it was asked for.` |
| Session duration (avg) | none | `From opening the app to leaving it. Half of all sessions are shorter than 3m 13s.` (the median, computed) |
| App launches | Release Versions | `Sessions started: one each time the app is opened.` |
| App installs | none | `First launches after an install.` |
| Requests | External | `Every request the app made, failed ones included.` |

Rating chip: `STATUS_LABELS[status]`, shown only for warning and critical, title the threshold
sentence. Session duration's figure, axis and tooltip print `fmtSession`; `SummaryCard` prints its last
`s` small, as the unit, which needs no change.

**Clicks.** A card's title opens its tab, keeping the filters. Drag on any chart: the page's
range.

### 3.3 External

```
| Showing POST api.cubedemo.com/v1/payments                                      [Show all endpoints] |
|   payment-service itself failed 5.8% of the calls it handled. Phones also count calls that never    |
|   reached it.                                                                                       |
|   Open payment-service   Open its failed requests   View these requests in Mobile Traces            |
| [Requests 1.3k]           [Response time (avg) 1.04 s]    [HTTP error rate 23.73% ↑9.6×  Critical]  |
| +------------------------------------------------------------------------------------------------+ |
| | [Table | Graph]                                                                              : | |
| | (search) Search endpoints...                                                                   | |
| | ENDPOINT                             REQUESTS  RESPONSE TIME (AVG)  ERRORS  ERROR %  ANSWERED BY  | |
| | v POST api.cubedemo.com                 5,365  546 ms                  541  10.08%             ->| |
| |     /v1/payments                        1,315  1.04 s                  312  23.73% payment-service ->
| |     /v1/orders                          1,011  792 ms                  123  12.17% order-service ->
| |     /v1/cart                            2,387  270 ms                   85  3.56%  -             ->
| | > GET api.cubedemo.com                 12,839  337 ms                  500  3.89%              ->| |
| | > GET cdn.cubedemo.com                 15,648  151 ms                  217  1.39%              ->| |
```

- With nothing picked the strip is absent and the cards are the whole app's. The strip is `ScopeBar`:
  `label` the pick, `detail` D17's sentence (paths with a backend only), `action` the links, `clearLabel`
  `Show all endpoints`. `Open its failed requests` is the Errors tab by path, searched for this one.
- **Columns:** `Endpoint` (left, mono; production's `HTTP POST api.stripe.com` shown without `HTTP `),
  `Requests`, `Response time (avg)`, `Errors`, `Error %` (`CellBar`, fill ×5, with a `StatusDot` when
  warning or critical), `Answered by` (path rows only: the service as a link, otherwise `—`), and an
  unlabelled last column with an `ArrowUpRight` button, `title` and `aria-label`
  `View these requests in Mobile Traces: <endpoint>`.
- **Default sort** Errors, descending; paths inside an endpoint too. Production's Requests order buries
  the failing call under the CDN.
- **Info tips.** Endpoint: `Who the app called: the method and the host. Open one to see its paths.`
  Answered by: `The backend service in CubeAPM that serves this path. It can fail fewer calls than
  phones do, because phones also count calls that never reached it. Third parties have none.`
- **Graph:** `Requests`, `Response time (avg)`, `Errors`, one line per endpoint, legend beside.
- **Clicks.** An endpoint (its name is a button; the row and chevron do the same) opens its paths and
  picks it (`section`); again, it closes and clears. A path picks itself (`endpoint`). The service link
  opens that service's Detail tab on the endpoint; its title is `Open payment-service on POST
  /v1/payments.` and D17's sentence. The arrow opens MTraces filtered to method, domain and path, with
  the page's filters.
- **Menu:** `Create Alert - …` and `Explore - …` for Requests, Response time (avg), Errors, then
  `Download CSV`: endpoint and path rows, raw numbers, `cubeapm_mobile-external_<time>.csv`.
- **Empty:** `No requests in this time range`.

### 3.4 Crashes

```
| [Crash rate 3.65% ↑0.4% Warning] [Crash-free users 96.32%] [Memory when it crashed (avg) 541 MB]   |
| | Crash locations                                                                              : | |
| | (search) Search locations or exceptions...                                                     | |
| | CRASH LOCATION                                    COUNT      DEVICES  RELEASES  FIRST SEEN    LAST SEEN
| | ImageCache.swift line 133   [New in 4.2.8]        40 ↑18%    40       4.2.8     Dec 13, 09:12 Dec 28, 13:29
| |   SIGSEGV · iOS                                                                                | |
| | CheckoutViewController.swift line 96              29 ↑16%    29       3         Sep 08, 11:40 Dec 28, 13:27
| |   NSInvalidArgumentException · iOS                                                             | |
| | CheckoutViewModel.kt line 142                     27 ↓3.6%   27       3         Sep 08, 11:52 Dec 28, 13:29
```

- **Cards.** `Crash rate` as on Overview. `Crash-free users`: `Devices with no crash in this range, out
  of all devices that used the app in it. It falls as the range grows, because a device that crashed
  once stays counted. The line is the running figure.` Under it, one muted line: `125 of 3,395 devices
  crashed`. `Memory when it crashed (avg)`: `Memory in use at the moment of a crash. Phones report it
  only when they crash, so this says nothing about the ones that did not.`
- **Columns:** `Crash location` (left; the short form `file line n` as the button, the whole location as
  its title; the exception's short class and platform muted beneath), `Count` with its change chip,
  `Devices`, `Releases` (the one release, or how many), `First seen`, `Last seen`. Default sort Count,
  descending. `First seen` info: `When this location was first reported, in any time range.` `Last
  seen`: `The latest crash here in the time range.`
- **Chip** `New in 4.2.8` when the location was first seen in the newest release (`.kpi-chip`, neutral).
- **Clicks.** A row opens the crash's page. Menu: `Download CSV`.

### 3.5 A crash's page

```
| <- All crashes                                                                                     |
| ImageCache.swift line 133 in Cubedemo.ImageCache.evict                  [View in Mobile Traces]    |
| SIGSEGV: Attempted to dereference garbage pointer 0x0                                              |
| 40 crashes ↑18%  ·  32% of all crashes  ·  40 devices  ·  only 4.2.8  ·  first seen Dec 13 in 4.2.8|
|                                                                                                    |
| | Crashes at this location             ^ : |  | Who it hits        [Device] [OS] [Release]        | |
| |  ~~ this location ~~  -- all crashes --  |  | DEVICE              CRASHES  SHARE    CRASH RATE   | |
| |                                          |  | Apple iPad Air      15       38% ===  2.31%        | |
|                                                                                                    |
| | Sample       Dec 28, 13:29:26 · session 3ea8…637a (copy)            [< Newer]  1 of 40  [Older >]| |
| | Device Apple iPad Air · iOS 18.0 · arm64      App 4.2.8 · com.cubedemo.shop                     | |
| | Connection 3G · United States                 Memory 467 MB · Portrait                          | |
| |--------------------------------------------------------------------------------------------------| |
| | What came before it                                                                             | |
| | GET cdn.cubedemo.com/img/product/:sku/large.webp got no answer (connection lost) after 554 ms,  | |
| | 366 ms before the crash.   Open trace ->                                                        | |
| |--------------------------------------------------------------------------------------------------| |
| | Stack trace                                                                             [Copy]  | |
| |   SIGSEGV: Attempted to dereference garbage pointer 0x0                                         | |
| |   at Cubedemo.ImageCache.evict(ImageCache.swift:133)            <- app frames at full strength  | |
| |--------------------------------------------------------------------------------------------------| |
| | Event trail                                             [Newest first | Oldest first]           | |
| |  crash    Crash      SIGSEGV: Attempted to dereference garbage pointer 0x0                    v | |
| |  -366 ms  Request    GET cdn.cubedemo.com/img/… · No answer · 554 ms   [Open trace]           v | |
| |  -530 ms  Request    GET api.cubedemo.com/v1/products/:sku · 200 · 75 ms  [Open trace]        v | |
| |  -738 ms  Screen     ProductDetail                                                            v | |
| |  -6.49 s  Request    POST app-measurement.com/a · 200 · 104 ms         [Open trace]           v | |
```

- **Head.** Back link `All crashes`. Button `View in Mobile Traces` (every crash here, filtered).
- **Chart** `Crashes at this location`: `LegendLineChart`, two series, `This location` and `All
  crashes`, whole numbers.
- **Who it hits:** `TabBar` `Device`, `OS`, `Release`; a `SortableTable` with `Crashes`, `Share`
  (`CellBar`), `Crash rate` (crashes here ÷ that group's sessions). Default sort Crashes. A row's name
  is a button that sets the matching filter.
- **Sample.** The newest first; `Newer` and `Older` are disabled at the ends; `aria-live` position.
  Session id with a copy button (`Copy session ID`) and a link `View this session in Mobile Traces`.
- **What came before it** is the last failed request in the trail. An event is timed when it was
  recorded, so a request's gap runs from when it ended, and the tap that sent it stands the request's
  own length before that. When the request has a backend, the service
  opens from here too, with D17's sentence. No failed request: the block is left out.
- **Stack trace:** `StackTraceView`, app frames `Cubedemo.` and `com.cubedemo.`; Copy toasts
  `Stack trace copied`. Empty: `No stack trace was recorded for this crash.`
- **Event trail:** the crash and the eight events before it. Kinds and text: `Crash`, `Request`
  (`METHOD host/path · 200 · 219 ms`, or `No answer`), `Screen` and `Tap` (names without `Display `,
  `Tap ` and the `ViewController`/`Activity` suffix), `Breadcrumb`, `App event` (`CheckoutStep:
  payment`), `App launch`, `Session start`, `Install`. The chevron opens the event as JSON (`Show
  details of <text>`).
- **No sample.** Three different causes, three messages:
  - in range but filtered out: `No crash at this location matches the filters`, button `Clear filters`;
  - none in the range: `No crash at this location in this time range`, `Try a longer range.`, button
    `All crashes`;
  - a location the app has never reported: `No such crash location`, the text from the URL beneath,
    button `All crashes`.

### 3.6 Errors

```
| [Failed requests 2.1k ↑51%]  [HTTP error rate 3.96% ↑38% Warning]  [No answer 478  22.7% of failures]
| | Failed requests by kind of call                                                            ^ : | |
| |  ~~~~ api, attribution, cdn, maps, analytics, captcha, payments, push ~~~~        [legend]     | |
| | [By status | By path | By kind]                                        2,106 failed requests    | |
| | (search) Search endpoints or errors...                                                         | |
| | ENDPOINT                             ERROR                       COUNT                          | |
| | POST api.cubedemo.com/v1/payments    503 Service Unavailable     126 ↑21×  ~~ spark ~~    ^ ->  | |
| |   payment-service                    App API                                                   | |
| | GET cdn.cubedemo.com/img/product/…   No answer                   77 ↑6.9%  ~~ spark ~~    ^ ->  | |
| |                                      Connection lost 55, timed out 15, offline 7               | |
```

- **Cards.** `Failed requests` and `HTTP error rate` as on Overview. `No answer`: `Requests that ended
  without a response: timed out, connection lost or phone offline. Recorded as status 0.` with a muted
  line `22.7% of failures`.
- **Chart:** one line per kind. Kinds in words: `App API`, `CDN`, `Maps`, `Analytics`, `Attribution`,
  `Captcha`, `Payment providers`, `Push`.
- **Panel:** `ErrorGroupsPanel`. The toggle is production's group-by: `By status` (domain, path,
  status, category; about 90 rows at 1h), `By path` (23), `By kind` (status and category; 28). `By path`
  lists the answers in the Error cell (`503 126, 502 112, 500 58, no answer 9, 404 7`). Sorted by count.
  Search matches endpoint, status, reason, kind.
- **Why there was no answer**, from the phone's own error text (kept as the title): `Connection lost`
  (`NetworkConnectionLost`, `Connection reset`), `timed out` (`TimedOut`, `SocketTimeoutException`),
  `offline` (`NotConnectedToInternet`, `UnknownHostException`); anything else is printed as it came.
- **Clicks.** A row or its arrow (`openTitle` `View these requests in Mobile Traces`, `openVerb` `View
  requests to`) opens MTraces filtered to the row. The service name under an endpoint opens that
  endpoint on the service's Detail tab, with the title 3.3 gives it. The square icon expands the row's
  chart.
- **Empty:** `No failed requests in Last 1 hour`; search: `No errors match "xyz"`.

### 3.7 ANR

Same shape as Crashes, under a line in muted text: `ANR means application not responding: Android
reports it when the app's main thread is stuck for 5 seconds. iOS has no such report.`

- **Cards:** `ANR rate by sessions` 2.21%; `ANR rate by users` (`Android devices on which the app froze,
  out of all Android devices active in the range.`), 2.23%; `ANRs` 32.
- **Table** `ANRs`: `Description` (left, two lines at most, whole text as title), `Count` with change,
  `Unique devices`, `Last seen`. Sorted by count. Search `Search descriptions…`.

| Description | 1h |
|---|---|
| `Input dispatching timed out (com.cubedemo.shop/com.cubedemo.shop.checkout.CheckoutActivity is not responding. Waited 5000ms for MotionEvent)` | 21 |
| `executing service com.cubedemo.shop/.sync.CartSyncService` | 7 |
| `Broadcast of Intent { act=android.net.conn.CONNECTIVITY_CHANGE flg=0x4200010 cmp=com.cubedemo.shop/.sync.NetworkChangeReceiver }` | 4 |

### 3.8 An ANR's page

3.5 with these changes. Back link `All ANRs`. No event trail: the agent does not send one with an ANR;
the session link is there instead. Sample facts add `Process com.cubedemo.shop · foreground`. The stack
becomes **Thread dump**:

```
| Thread dump                                                                               [Copy]   |
| The main thread is waiting for a lock held by "payment-retry" (thread 23), which is in             |
| PaymentRepository.fetchPreferences (PaymentRepository.kt:61).                                      |
| v main · thread 1 · Blocked                                                                        |
|     at com.cubedemo.shop.checkout.PaymentRepository.awaitPreferences(PaymentRepository.kt:88)      |
|     - waiting to lock <0x0c3f2a91> (a java.lang.Object) held by thread 23                          |
| v payment-retry · thread 23 · Native · holds the lock                                              |
| > 1 other thread                                                                                   |
```

Without a lock in the dump the sentence is `The main thread is in <first app frame>.` Without a
readable dump, the text as it came. Messages for no sample as in 3.5, with `ANR` for `crash`.

### 3.9 Devices and OS

```
| Showing Apple iPhone 16                                                        [Show all devices]  |
|   Open its crashes   Open its failed requests   View its events in Mobile Traces                   |
| [Crash rate 4.14% Critical]  [HTTP error rate 4.25% Warning]  [Response time (avg) 343 ms]         |
| | [Table | Graph]                                                                              : | |
| | (search) Search devices...                                                                     | |
| | DEVICE MODEL          CRASH RATE  APP LAUNCHES  REQUESTS  RESPONSE TIME  ERROR %  INTERACTION    | |
| | Apple iPad Air        4.48%       648           10,283    385 ms         3.98%    568 ms         | |
| | Apple iPhone 16       4.14%       652           10,036    343 ms         4.25%    563 ms         | |
```

- Production's columns plus `Crash rate` first, which is what the question is about. It and `Error %`
  carry a `StatusDot`, as their cards carry a chip. **Default sort** Crash rate, descending. Headers: `Device model`, `Crash rate`, `App launches`,
  `Requests`, `Response time (avg)`, `Error %`, `Interaction (avg)`. OS: `OS version`, the same.
- **Graph:** production's five: `App launches`, `Response time (avg)`, `Error %`, `Interaction (avg)`,
  `Requests`.
- **Clicks.** A row picks it (`pick`); again, it clears. The strip is `ScopeBar`, with `Show all
  devices` or `Show all OS versions`. `Open its crashes` opens Crashes and `Open its failed requests`
  opens Errors, each with that phone as the filter. `View its events in Mobile Traces` opens MTraces.
- Search `Search devices…` / `Search OS versions…`. Menu columns: all six; `Download CSV`.

### 3.10 Release Versions

3.9 with cards `Crash rate`, `Crash-free users`, `HTTP error rate` and columns `Release` (chip `Newest`
on the highest), `Crash rate`, `Crash-free users`, `Unique sessions`, `Unique devices`, `Devices with
crashes`, `Adoption` (`This release's share of the devices active in the range. The column adds up to
100%.`, `CellBar`). Default sort Crash rate, descending. Graph: `Unique sessions`, `Unique devices`,
`Devices with crashes`. A picked release has the same strip, with `Show all releases`; its links set the
Release filter.

---

## 4. URL

`/mobile`, view name `mobile`. The query string is the only copy of the page's state, parsed on every
render and corrected in place when it is not spelled our way (`src/utils/mobileUrl.js`, on the model of
`browserUrl.js`). Keys are written in this order; a default is left out.

| Key | Values | Default | Written by |
|---|---|---|---|
| `service` | app id | first app, always written | push |
| `tab` | `overview`, `external`, `crashes`, `errors`, `anr`, `devices`, `os`, `release-versions` | `overview`, always written | push |
| `sv` | a release | none | replace |
| `filters` | JSON `[{"field","operator","values"}]`; fields `os_name`, `os_version`, `device_model`, `countryCode`, `connectionType`; operators `=`, `!=`, `in`, `!in` | none | replace |
| `section` | External endpoint, `HTTP POST api.stripe.com` | none | push |
| `endpoint` | External path, `/v1/tokens`; needs `section` | none | push |
| `crash_location` | on `crashes` | none | push |
| `anr_description` | on `anr` | none | push |
| `view` **new** | `table`, `graph` | `table` | replace |
| `pick` **new** | the picked row on Devices, OS, Release Versions | none | push |
| `group` **new** | Errors: `status`, `path`, `kind` | `status` | replace |
| `by` **new** | crash and ANR page breakdown: `device`, `os`, `release` | `device` | replace |
| `sample` **new** | a sample's record id, `mob_<offset>_<word>_<index>`, the id its row has in MTraces | newest | replace |
| `trail` **new** | `newest`, `oldest` | `newest` | replace |
| `q` **new** | the tab's search | none | replace, 300 ms after typing stops |

- **Read, never written:** `time` (a preset, applied once on arrival); `tab=detail` with `endpoint=<path>`
  becomes `tab=external` with the endpoint that serves the path (most requests wins). `country_code`
  and `service.version` in `filters` become `countryCode` and `sv`.
- **Dropped in silence,** because nothing on screen depends on them: `env`, `refresh`, `account`,
  `section2`, `host` and unknown keys.
- **Dropped and said:** a filter Mobile cannot apply, that is one on another field, with another operator,
  or with a value that is not a string. `parseMobileSearch` returns the rest as `state` and these as
  `dropped`; the page raises one toast before it corrects the address, so it is said once per link:
  - `This link also filtered by requestDomain, which Mobile cannot filter by, so it was left out.` Two or
    more: `... by requestDomain and statusCode, which Mobile cannot filter by, so they were left out.`
    With the button `Open in Mobile Traces`, which carries the link's whole filter, `sv` included, as
    `mtraces` filters (`=` is `eq`, `!=` `neq`, `in`, `!in` `not_in`).
  - `filters` that is not readable JSON: `This link's filters could not be read, so Mobile opened without
    them.` No button.
- **Changing tab** keeps `service`, `sv`, `filters`, `view` and clears everything else (R9).
- A table's sort is not in the URL, as nowhere else in the demo; every table opens worst first, so a
  shared link shows the same order.
- Values are looked up with `includes` on lists or in a `Map`, never on a plain object.

---

## 5. Data

### 5.1 Modules

- `src/data/mobileTracesExplorer.js`: edited, 5.2 (foundation). It stays the only place a session is
  described.
- `src/data/mobileSamples.js`: the two populations and the crash and ANR events (5.3, 5.4), what a list
  of MTraces records counts as (`mobileEventsOf`), and `mobileFatalSample(recordId)`.
- `src/data/mobile.js`: every figure (below), built on `mobileSamples.js`, and MTraces' answer to any
  query, `mobileExactFor` (5.7).

App imports MTraces' source eagerly, and that source imports both, so both are in the main bundle.
`mobileSamples.js` imports neither `explorerSources` nor `mobileTraceFields`, which would be a cycle.

Seeds: **23010 to 23069**, and 23110 to 23112. Memo per window on a `WeakMap`, then by scope key, as
`browser.js` does. Nothing is computed at import: the population is built on first call.

### 5.2 Edits to the generator

Foundation, listed here because the figures rest on them.

1. **Exports:** `MOBILE_SCENARIO`, `MOBILE_TARGETS`, `MOBILE_CRASHES`, `MOBILE_ANRS`,
   `mobileWord(scenario, slot)`, `mobileIdentity(word, atMs)` (today's `sessionContext`),
   `buildMobileSession(word, startMs)` (`buildSession`), `mobileRecordAt(session, idx)` (`recordOf`).
2. **Phones.** `PLATFORMS.android.models` gains `Galaxy S23` (Samsung, Android 13) and `Redmi Note 12`
   (Xiaomi, Android 12). Their maker and OS follow the model; the OS draw is still made, so later
   draws do not move. `OS_BUILDS`: 13 `TP1A.220624.014`, 12 `SP1A.210812.016`. Resolutions `1080x2340`,
   `1080x2400`.
3. **Crashes** carry `platform`, `weight`, `firstSeenDays`, `firstSeenIn`, and optionally `build`. The
   one existing draw picks by weight; the platform follows from the crash (draw `rp` first, then the
   crash, then derive). `crashFail` reads `NETWORK_ERRORS[s.platform]`. A crash with `build` sets the
   session's `app_build` after its draw. "First seen" is `firstSeenDays` before today, at a seeded time
   of day (23060).

| Location | Weight | Journey, trigger, network error | First seen |
|---|---|---|---|
| `ImageCache.swift line 133 …` (existing) | 26, `build: '4.2.8'` | unchanged | 15 days, 4.2.8 |
| `CheckoutViewController.swift line 96 …` (existing) | 19 | unchanged | 111 days, 4.1.0 |
| `CatalogDataSource.swift line 58 …` (existing) | 6 | unchanged | 111 days, 4.1.0 |
| `CheckoutViewModel.kt line 142 in com.cubedemo.shop.checkout.CheckoutViewModel.submitOrder` | 22 | checkout, `captcha`, 0 (timed out) | 111 days, 4.1.0 |
| `CartFragment.kt line 119 in com.cubedemo.shop.cart.CartFragment.requireContext` | 6 | checkout, `cartGet`, 2 (reset) | 64 days, 4.2.0 |
| `CatalogAdapter.kt line 71 in com.cubedemo.shop.catalog.CatalogAdapter.onBindViewHolder` | 5 | search, `search`, 1 (unknown host) | 64 days, 4.2.0 |
| `OrderCache.kt line 54 in com.cubedemo.shop.data.OrderCache.persist` | 3 | checkout, `geocode`, 1 | 41 days, 4.2.1 |

   Exceptions and causes, from production: `java.lang.NullPointerException`, `Attempt to invoke virtual
   method 'double com.cubedemo.shop.data.Order.getTotal()' on a null object reference`;
   `java.lang.IllegalStateException`, `Fragment CartFragment not attached to a context`;
   `java.lang.IndexOutOfBoundsException`, `Index 12 out of bounds for length 8`;
   `android.database.sqlite.SQLiteFullException`, `database or disk is full (code 13 SQLITE_FULL)`. Six
   frames each: the location's frame, one caller in `com.cubedemo.shop.*`, then `androidx.*` or
   `android.*` and `android.os.Looper.loop`, `android.app.ActivityThread.main`. A trigger must come
   before the payment call, or the incident could end the visit before the crash.
4. **ANRs.** `MOBILE_ANRS`, picked by the same draw a crash uses: the three descriptions of 3.7, weights
   13, 4 (service), 4 (broadcast), each with `importance` (`FOREGROUND`, `SERVICE`, `SERVICE`),
   `app_state` (`foreground`, `background`, `background`) and a dump. The wait is always 5000 ms. The
   first dump is today's `ANR_THREAD_DUMP`, then a blank line, then:

   ```
   "payment-retry" prio=5 tid=23 Native
     | group="main" sCount=1 ucsCount=0 flags=1 obj=0x13c409b8 self=0xb400007a1c3d12f0
     at libcore.io.Linux.recvfrom(Native method)
     at okhttp3.internal.http1.Http1ExchangeCodec.readResponseHeaders(Http1ExchangeCodec.kt:180)
     at com.cubedemo.shop.checkout.PaymentRepository.fetchPreferences(PaymentRepository.kt:61)
     - locked <0x0c3f2a91> (a java.lang.Object)
     at java.lang.Thread.run(Thread.java:1012)
   ```

   Broadcast: main (`Waiting`) in `android.app.SharedPreferencesImpl$EditorImpl.commit` under
   `com.cubedemo.shop.sync.PendingCartStore.markOnline(PendingCartStore.kt:41)`, and `queued-work-looper`
   tid 19 in `libcore.io.Linux.fsync`. Service: main (`Waiting`) in
   `kotlinx.coroutines.BuildersKt.runBlocking` under
   `com.cubedemo.shop.sync.CartSyncService.onStartCommand(CartSyncService.kt:37)`, and `OkHttp
   Dispatcher` tid 26. Neither says `held by`, so their sentence is the plain one.
5. **Session length.** The Session record's `timeSinceLoad` is the last event's offset plus time spent
   reading: `25 * 40 ** u` seconds, `u` being the draw that makes today's value. A crash or an ANR ends
   the session, so it adds nothing. The field stays a string with three decimals, as it is today. Mean
   295.7 s, median 193 s, longest 1,063 s.
6. **A request's length.** In a session that ends in a crash or an ANR the clock advances by each
   request's own duration before it is recorded, and the session meets none of the outage, so its
   timeline is the same wherever it is placed. In any other session a duration moves nothing.
7. **The outage, settled.** Scenarios `calm` and `outage` are the slot's natural session with none of
   the outage or all of it, at any start. The two populations of 5.3 are built of them, so a record that
   was counted can be built again from its id at any moment.

Total draws per session are unchanged, so unaffected sessions keep their content. The volume bands, the
trace id encoding and `mobileRecordForTraceId` are untouched.

### 5.3 The maths

```js
// The same 4,096 identities, built twice on first use
QUIET = 4,096 of buildMobileSession(mobileWord(natural, i), BASE_TIME - 26 h)    // no incident
HOT   = the same identities,                              BASE_TIME - 10 min     // incident at its peak
  // each kept as { phone fields, lengthSec, okRecords, okCalls: [key, ms], failed: [key, code, network, ms],
  //               screens, screenMs, install, crash, anr }

mix(pop, scope) = over the identities in scope, divided by 4,096: sessions, ok calls and their ms per target,
                  failures and their ms per (target, code, network), installs, length, screens and their ms

// One elapsed bucket b; volume = mobileVolumeForWindow(win)[i]
all(b)      = volume.ok / 25.175                              // okRecords per QUIET session
sessions(b) = round(all(b) * mix(QUIET, scope).sessions)
calls(b)    = all(b) * ((1 - b.w) * mix(QUIET).okCalls + b.w * mix(HOT).okCalls)          // and their ms alike
crashes(b), anrs(b) = the events of 5.4 that fall in b
warn = volume.warn                                            // every 4xx
fail = volume.fail - crashes(b) - anrs(b)                     // every 5xx and every "no answer" (D4)
weight(b, failure) = (1 - b.w) * mix(QUIET).failures + b.w * mix(HOT).failures
failures(b) = split(warn, the 4xx weights, noiseAt(23030, b.t)), split(fail, the others, noiseAt(23031, b.t))
installs(b) = floor(all(b) * mix(QUIET).installs + noiseAt(23040, b.t))

// Whole numbers that add up to `total` and do not lean: differences of floor(total * cum / sum + phi).
split(total, weights, phi)
```

The population-level rates are the generator's own, checked by placing 16,384 of its sessions across the
range: payments fail on 23.8% of calls at 1h there and 23.7% here, orders on 12.0% and 12.2%; over the
last 15 minutes payments on 60.6% and 66.7%.

- A **scope** (filters and release) takes its weights' share of `warn` and `fail`; **groups** (devices,
  OS, releases, endpoints, statuses, kinds) `split` the scope's whole number, so rows sum to their card.
- **Response time** = (ok ms + each failure's own ms) ÷ requests. Timeouts wait 30 to 60 s, so a few move
  the mean: true of phones, and the card says so.
- **Session duration, interaction, ok response ms** per bucket: the mix's mean × (1 + 8% seeded jitter);
  the figure is the session-weighted mean of its own buckets, so figure and chart agree (R18).
- **Devices** active in a window with `n` sessions from a fleet of `N`: `N * (1 - e^(-n / N))`. The app
  has **180,000** installed devices (`MOBILE_FLEET`), a scope its share of them. The same formula gives
  crashed devices from crashes. It reproduces production's own 1,347 devices for 2,239 sessions on 2,000
  phones. Crash-free users = 1 - crashed ÷ active, both whole devices as the card writes them, so "2 of 4
  devices crashed" is 50%; the running line applies it to cumulative counts.
- **Previous period:** the same functions over `previousWindow(win)`. **Compare:** over the window the
  modal hands in (`forWindow`).
- **Every crash and ANR has its own launch.** One session is set aside for it, in its bucket and on its
  kind of phone, and the rest are dealt from what is left. So no bucket has more crashes than launches.
- A window with `pastMinutes` 0 returns `null` and empty rows; a scope with neither launches nor
  requests returns `{ empty: 'filters' }`, and an address the app never calls `{ empty: 'call' }`. A
  phone with requests and no launch (its launch was before a short range) keeps its row, crash rate `—`.

### 5.4 Crashes and ANRs are events, not rates

For each whole minute `k` before now that the window covers: `count = floor(rate * wave + noiseAt(23110,
k))`, where `rate` is the population's crash share × sessions a minute in the reference hour, and `wave`
the shared daily wave. Each event gets a second (`23111`) and an identity (`23112`) out of the 4,096 of
the forced-crash scenario. ANRs use 23020 to 23022. An event before its crash's `firstSeenDays` is
dropped. Because the grid counts back from now, the same crashes appear on every load and in every range
that covers them.

A sample is that identity's session, placed so its crash falls on the event's second: `start = t -
crash.at`. It is a normal session: its row id, trail and trace ids decode anywhere, after a reload too.

### 5.5 Exports of `mobile.js`

```js
MOBILE_APPS                    // [{ id: 'Cubedemo Shop', name: 'Cubedemo Shop' }]
mobileAppsForWindow(win)       // adds { status }
mobileFilterOptions()          // { release, platform, os, device, country, connection }: string[]
mobileScope({ sv, filters })   // { key, test(identity) }; EVERYONE without filters

mobileSummaryForWindow(win, scope, at)      // at: { endpoint?, path?, dim?, value? }, a picked row
  // null | { launches, installs, sessionMs, sessionMedianMs, interactionMs, crashes, crashRate, crashFree,
  //   crashedDevices, devices, memoryMb, anrs, anrRate, anrUserRate, requests, failed, httpErrPct,
  //   responseMs, noAnswer, noAnswerPct, prev: { same figures }, series: { same keys: points } }
mobileExternalForWindow(win, scope)
  // { rows: [{ endpoint, requests, responseMs, errors, errPct, prev, paths: [{ path, …, backend }] }],
  //   series: { requests, responseMs, errors } }          // index-aligned, LegendLineChart's shape
  // backend, here and below: null | { service, endpoint, errPct }, errPct the service's own (D17)
mobileErrorGroupsForWindow(win, scope, group)
  // { total, prevTotal, groups: [{ id, endpoint, exception, message, count, prevCount, series, backend, filters }] }
mobileErrorKindsForWindow(win, scope)       // { rows: [{ endpoint: 'App API', errors }], series }
mobileCrashesForWindow(win, scope)          // { total, rows: [{ location, short, exception, platform, count,
                                            //   prevCount, devices, releases, isNew, firstSeen, lastSeen }] }
mobileAnrsForWindow(win, scope)             // { total, rows: [{ description, count, prevCount, devices, lastSeen }] }
mobileFatalForWindow(win, scope, kind, id)  // { known, inRange, count, prevCount, share, devices, releases, firstSeen,
                                            //   series: { here, all }, breakdown: { device, os, release }, events }
mobileGroupsForWindow(win, scope, dim)      // dim 'device' | 'os' | 'release': { rows, series }
MOBILE_BACKENDS                             // Map 'METHOD path' -> { service, endpoint }
```

`MOBILE_BACKENDS` is mapped by hand as `browser.js` maps Ajax calls, to names out of the one endpoint
catalogue, `endpointsOf(service)` in `src/data/endpoints.js`; a test looks each one up. `backend.errPct`
is `endpointFiguresForWindow(service, endpoint, win).errPct`.

| Phones call | Backend | Phones fail, 1h | The service fails | Phones' calls of the service's |
|---|---|---|---|---|
| `POST /v1/payments` | payment-service `POST /v1/payments` | 23.7% | 5.8% | 1,315 of 2,436 |
| `POST /v1/orders` | order-service `POST /v1/order` | 12.2% | 0.6% | 1,011 of 14,891 |
| `GET /v1/shipments` | shipment-service `GET /v1/shipment` | 2.4% | 0.4% | 1,003 of 9,077 |
| `GET /v1/search` | search-service `GET /v1/search` | 5.6% | 0.1% | 1,327 of 17,659 |

D17's sentence is `backendSentence(backend, errPct)` in `mobileLabels.js`. Its second half is left out
when phones do not fail more often than the service, which happens only in windows of a few minutes; with
no figure for the service there is no sentence. The filters on Mobile do not change the service's figure.

The other API paths have no service in the demo and say `—`. That includes `/v1/cart`: the catalogue
gives demo-nodejs-service a `/v1/cart`, but it is a sandbox handling about 1,630 requests an hour, and
phones alone make 3,785 cart calls.

### 5.6 Findings

Removed with D7's verdict, 2026-12-29.

### 5.7 What a link shows in MTraces

`mobileExactFor(win, chips, ticks)` in `mobile.js`, MTraces' `exactFor`: `{ total, volume, rows, extra }`
for any query, `null` only for a range nothing has happened in. (As first built it answered this page's
links alone and left other queries to an estimate, so a record could vanish when filtered by its own
values.)

- **One set.** `eventsOf(win)` lays out every event of the window without knowing the query: MTraces' own
  list and the crashes and ANRs of 5.4 record by record, and for the rest the dealt numbers of 5.3, per
  kind of event, kind of phone and bucket. Screens, taps, breadcrumbs and custom events, which no figure
  here counts, are dealt out of the rest of `ok` and `none`, by the population's shares. Bucket by
  bucket and band by band, the set is `mobileVolumeForWindow`.
- **A query picks among them.** So the count of a link is the figure that was pressed, one more condition
  can only narrow it, and the same address gives the same answer anywhere.
- **Rows** are every match in MTraces' own list, made up to 50 with the newest of the rest, each placed
  inside the bucket it was counted in: a failure is the session it was dealt from, an answered request one
  from a phone of the kind it was dealt to, a crash itself. `extra` is the ones the page does not have.
- **MTraces' own list is seated in the figures** (`seatPlain`): each request, failure and launch in it
  takes the place of a dealt one of its kind, on its own kind of phone or the most like it.
- **An id** (`session_id`, `device_id`, `span_id`, `trace_id`) is read back into its visit, which is then
  listed whole.
- **`ticks`** are the rail's, more conditions on the same set.

### 5.8 Expected figures

At 13:30 on December 28, 2026, the reference clock:

| Overview | 1h | previous | 15m | 24h | 7d |
|---|---|---|---|---|---|
| App launches | 3,427 | 3,082 | 849 | 64.2k | 464k |
| Crash rate | 3.65% (125) | 3.63% (112) | 3.65% | 3.60% | 3.57% |
| Crash-free users | 96.32% | 96.34% | 96.34% | 95.74% | 90.50% |
| ANR rate (Android) | 2.21% (32) | 2.61% (34) | 1.95% | 2.28% | 2.34% |
| Requests | 53,202 | 48,655 | 12.9k | 1.02M | 7.34M |
| HTTP error rate | 3.96% (2,106) | 2.87% (1,397) | 6.99% | 3.29% | 3.30% |
| Response time | 359 ms | 303 ms | 518 ms | 337 ms | 343 ms |

Session duration 294.6 s, interaction 568 ms, installs 102, devices 3,395 of which 125 crashed, memory
541 MB, no answer 478 (previous 409). D4 at 1h: 2,106 + 125 + 32 = 2,263 = `warn` + `fail`.

| Endpoint | Requests | Avg | Errors | Error % | previous |
|---|---|---|---|---|---|
| POST api.cubedemo.com | 5,365 | 546 ms | 541 | 10.08% | 2.4% |
| GET api.cubedemo.com | 12,839 | 337 ms | 500 | 3.89% | 2.5% |
| GET cdn.cubedemo.com | 15,648 | 151 ms | 217 | 1.39% | 1.4% |
| POST api2.branch.io | 3,434 | 512 ms | 196 | 5.71% | 5.9% |
| GET maps.googleapis.com | 2,853 | 321 ms | 183 | 6.41% | 6.0% |
| POST app-measurement.com | 6,819 | 191 ms | 125 | 1.83% | 2.1% |
| POST www.recaptcha.net | 1,418 | 1.15 s | 116 | 8.18% | 6.5% |
| POST api.stripe.com | 2,423 | 1.26 s | 113 | 4.66% | 5.0% |
| POST fcmregistrations.googleapis.com | 1,094 | 236 ms | 60 | 5.48% | 6.1% |
| POST graph.facebook.com | 1,171 | 386 ms | 46 | 3.93% | 4.2% |
| POST api.razorpay.com | 136 | 612 ms | 9 | 6.62% | 16.2% |

Paths: `/v1/payments` 1,315, 1.04 s, 312, 23.73% (2.5% before); `/v1/orders` 1,011, 792 ms, 123, 12.17%
(2.6% before). Failures by status: 0 478, 503 451, 429 292, 502 291, 404 216, 500 192, 400 186.

Crashes by location: ImageCache 40 (previous 34), CheckoutViewController 29 (25), CheckoutViewModel 27
(28), CartFragment 11 (5), CatalogDataSource 9 (9), CatalogAdapter 5 (5), OrderCache 4 (6).

| Group | Sessions | Crash rate | Crash-free | Error % | Adoption |
|---|---|---|---|---|---|
| 4.2.8 | 1,778 | 4.78% (85) | 95.18% | 4.06% | 51.9% |
| 4.2.1 | 1,106 | 2.17% (24) | 97.81% | 3.93% | 32.3% |
| 4.2.0 | 545 | 2.94% (16) | 97.04% | 3.92% | 15.9% |
| iOS 18.0 / 17.6 | 960 / 1,014 | 4.79% / 3.16% | | 4.07% / 3.87% | |
| Android 14 / 13 / 12 | 717 / 377 / 357 | 3.35% / 2.92% / 3.36% | | 4.01% / 3.92% / 4.27% | |

Devices, sessions and crash rate: iPad Air 648, 4.48%; iPhone 16 652, 4.14%; Pixel 7a 376, 3.72%; Redmi
Note 12 357, 3.36%; iPhone 15 Pro 670, 3.28%; Pixel 8 338, 2.96%; Galaxy S23 377, 2.92%.

**What holds at any load time.** Checked at twelve, from 00:10 to 22:45 and on three days. The last hour
is pinned, so it barely moves; everything wider is drawn back from it along the daily wave, so a day or a
week seen at night is up to twice the size of the same one seen at noon.

| 1h | Range | 1h | Range |
|---|---|---|---|
| App launches | 3,418 to 3,428 | `/v1/payments` fails | 23.1% to 24.6% |
| Crashes, crash rate | 123 to 126, 3.59% to 3.68% | `/v1/payments`, the hour before | 1.4% to 3.5% |
| Crash-free users | 96.29% to 96.38% | `/v1/payments` response | 1.00 to 1.08 s |
| ANRs, ANR rate | 31 to 32, 2.14% to 2.22% | `/v1/orders` fails | 10.8% to 12.2% |
| Requests | 53.1k to 53.3k | `/v1/orders` response | 591 to 833 ms |
| Failed, HTTP error rate | 2,100 to 2,112, 3.95% to 3.97% | 4.2.8 / 4.2.1 / 4.2.0 crash rate | 4.67 to 4.79 / 2.2 / 2.9 to 3.1% |
| Response time | 329 to 368 ms | ImageCache crashes | 38 to 40 |
| No answer | 445 to 504 | Rows of the Errors tab by status | 89 to 91 |

Also true at all twelve: the services' own figures at 1h (payment 5.8%, order 0.6%, shipment 0.4%, search
0.1% or less); `/v1/payments` 503 and 502 are the first two failures; the two halves of
`api.cubedemo.com` have the most errors, in either order, and `POST` fails far more often; Stripe and
reCAPTCHA are the two slowest endpoints, both over a second, in either order; ImageCache is the first crash; the iPad Air and
then the iPhone 16 are the first two devices; crash-free users falls from 1h to 24h (95.0% to 95.8%) to
7d (83.6% to 91.1%).

A test may pin a range above, widened by a tenth of the figure, or a statement in the paragraph above. It
may not pin a 13:30 value, a "previous" value or any figure of 24h or 7d.

**Wider ranges.** The incident is 22 minutes long, so it thins out as the range grows. At 13:30:

| Fails on | 15m | 1h | 3h | 6h | 24h | 7d |
|---|---|---|---|---|---|---|
| `/v1/payments` | 67% | 24% | 10% | 6.8% | 4.3% | 3.0% |
| `/v1/orders` | 63% | 12% | 5.4% | 4.5% | 3.3% | 3.0% |

Third parties, crashes and ANRs do not move with the incident.

**Speed.** First open about 100 ms, both populations included; then 10 to 20 ms a window.

---

## 6. Component ledger

| On screen | Component | Notes |
|---|---|---|
| Page bar, tabs, picker, selects | `PageBar`, `ViewTabs` (`idPrefix="mob"`), `ServicePicker`, `FilterSelect` | as `BrowserView.jsx:302-372` |
| Every figure card | `browser/SummaryCard` | with the foundation's two props: `link: { href, onClick, title }` makes the title a link; `note` prints a muted line under the figure |
| What is picked | `shared/ScopeBar` `{ label, detail, action, onClear, clearLabel }` | the foundation's, lifted from the Runtime tab's `RuntimeScope`. `mobile.css` sets `--rt-pad-top: var(--svc-pad-top)` on the panel, which the strip's rule reads to sit flush under the tabs, and lets the strip wrap inside this panel: it is one row on the Runtime tab, and D17's sentence with three links does not fit one |
| Table or graph panels | `browser/MetricPanel` | without `graph` (the foundation's change) it draws `title` where the switch is, and always the table: Crashes, ANR |
| Tables | `shared/SortableTable`, `CellBar`; `tree` on External; `selectedKey` for a pick | no change. `onRowClick` is mouse only, so each first cell is a `<button className="mob-link">` (a rule in `mobile.css`, the look of `.pg-link`) |
| Graph view | `charts/LegendLineChart` (`colorFor={browserColor}`, `legendSort="valueDesc"`, `legendScroll`, `selected`/`onSelect`) | as `AjaxCallsTab`; its legend names are buttons already, so a line isolates from the keyboard |
| Errors list | `errors/ErrorGroupsPanel` | with the foundation's `openTitle`, `openVerb`, `search` and `onSearch`, so the search can live in the URL |
| Breakdown tabs | `shared/TabBar` with `SortableTable` | |
| Stack, one thread of a dump | `errors/StackTraceView` (`isApp`) | |
| Sample stepper | the `.log-detail-nav`, `.errd-pos` markup of `ErrorDetailsDrawer.jsx:297-331` | |
| Empty states, dots, tips, counts, menus | `EmptyState`, `StatusDot`, `InfoTip`, `SearchCount`, `CardMenu` | |
| CSV | `csvCell`, `downloadCsv` (`utils/explore/csv.js`) | |

**New components**, each because nothing fits:

- `EventTrail`: a session's events timed back from its crash. The app's other timelines are waterfalls
  of spans with durations; these are points with none.
- `ThreadDump`: several threads of one process, ordered by who blocks whom. `StackTraceView` reads one
  stack; this arranges several of them.
- `MobileFilters` and `FatalDetail` are compositions of the components above, not new looks.

---

## 7. Files

### 7.1 Foundation, already landed

One integrator lands these for all the new sections, with the test suite green, before any section's
builder starts. They are closed to this section's builder: a further change to one of them is a request
to the integrator. Check that each is in the tree before starting.

| File | What Mobile relies on |
|---|---|
| `src/utils/route.js` | `mobile: '/mobile'` in `VIEW_PATHS`, and `/mobile/` read as the same view. `/service/:id?tab=detail&endpoint=<endpoint>`: `serviceUrl(id, tab, endpoint)` writes it, `parseRoute` returns `serviceEndpoint`; an endpoint the service does not have becomes its default in place |
| `src/App.jsx` | `MobileView` lazy, `isMobile` and its `Suspense` branch with `MobilePageSkeleton`; `onOpenTrace={openTraceFrom}`, `onOpenLink={openLink}`. `openLink` reads `{ view: 'mobile', ...state }` through `mobileUrl`, `{ view: 'mtraces', filters }`, and `{ view: 'service', serviceId, subTab: 'detail', endpoint }`. `openTraceFrom(id, origin)` passes `origin.datasource` to `traceUrl`, so a trace opened with `{ view: 'mobile', label: 'Mobile', url, datasource: 'mobile' }` is looked up among the phones' requests and its crumb leads back. `lastMobileSearch`, so the sidebar reopens the screen Mobile was left on. `mtracesQuery` as the MTraces instance's `incomingChip` |
| `src/components/layout/Sidebar.jsx` | the `mobile` item enabled, and lit for the view and for a trace opened from it |
| `src/utils/status.js` | `MOBILE_THRESHOLDS` (`crashRatePct` 1 and 4, `anrRatePct` 0.5 and 2.5, `httpErrorPct` 3 and 8), `statusForCrashRate`, `statusForAnrRate`, `statusForMobileHttpErrors` |
| `src/data/endpoints.js` | `endpointsOf(serviceId)`, `findEndpoint`, `endpointFiguresForWindow(service, endpoint, win)` |
| `src/data/mobileTracesExplorer.js` + test | 5.2, with its exports `MOBILE_SCENARIO`, `MOBILE_TARGETS`, `MOBILE_CRASHES`, `MOBILE_ANRS`, `mobileWord`, `mobileIdentity`, `buildMobileSession`, `mobileRecordAt`; the test that said every crash is on iOS now says it is on the crash's own platform |
| `src/utils/explorerSources.js`, `mobileTraceFields.js` + tests | the MTraces source's `exactFor: mobileExactFor`, `extraRowsFor` (its `extra`), `mergeExtraRows: mergeErrorSpans`, `alertUnavailable`; the `crash_location` column as `link: 'page'`, `linkTitle: 'Open this crash in Mobile'`, `linkFor: v => ({ view: 'mobile', tab: 'crashes', crash_location: v })` |
| `src/pages/TracesView.jsx` | `SpanCell`'s `'page'` link, which calls `onOpenPage(col.linkFor(raw))` |
| `src/components/shared/ScopeBar.jsx` | the strip of section 6 |
| `src/components/browser/SummaryCard.jsx`, `MetricPanel.jsx`, `src/components/errors/ErrorGroupsPanel.jsx` | the props of section 6, each defaulting to today's markup |

**Stubs the foundation leaves for this section**, so the app builds. The builder replaces their insides
and keeps the names: `src/pages/MobileView.jsx`; `src/components/mobile/MobilePageSkeleton.jsx`;
`src/utils/mobileUrl.js` (`MOBILE_PATH`, `mobileUrl(state)`); `src/data/mobileSamples.js`.

The integrator also writes `CLAUDE.md`'s route, sidebar and decision lines for Mobile at the end.

### 7.2 This section's builder

| File | Holds | Lines |
|---|---|---|
| `src/pages/MobileView.jsx` | frame, URL, the dropped-filter toast, refresh, focus, card actions, links out | 400 |
| `src/utils/mobileUrl.js` + test | parse (`{ state, dropped }`) and write the dialect; `MOBILE_PATH`, `MOBILE_TABS`, `mobileUrl(state)` | 240 + 220 |
| `src/data/mobileSamples.js` + test | populations and events (5.3, 5.4), 5.7, `mobileFatalSample` | 330 + 180 |
| `src/data/mobile.js` + test | the rest of section 5 | 560 + 380 |
| `src/components/mobile/OverviewTab.jsx` | the cards | 30 |
| `src/components/mobile/ExternalTab.jsx` | 3.3 | 200 |
| `src/components/mobile/CrashesTab.jsx`, `AnrTab.jsx` | the two lists | 130, 110 |
| `src/components/mobile/FatalDetail.jsx` | 3.5 and 3.8 | 300 |
| `src/components/mobile/MobileErrorsTab.jsx` | 3.6 | 140 |
| `src/components/mobile/PhonesTab.jsx` | Devices, OS, Release Versions from one config | 230 |
| `src/components/mobile/MobileFilters.jsx`, `EventTrail.jsx`, `ThreadDump.jsx` | as named | 80, 150, 90 |
| `src/components/mobile/threadDump.js` + test | dump → threads, who holds the lock, the sentence | 80 + 70 |
| `src/components/mobile/mobileLabels.js` + test | `fmtSession`, `fmtGap`, `backendSentence`, the dropped-filter words, status and kind words, stack text, event words, MTraces filters from a row and the scope | 200 + 150 |
| `src/components/mobile/MobilePageSkeleton.jsx` | the wait; imported eagerly | 40 |
| `src/components/mobile/MobileTabs.test.js` | renders every tab and state | 270 |
| `src/components/mobile/mobile.css` | `.mob-` rules only, tokens only; the strip is reached as `.mob-panel .rt-scope` | 220 |
| `docs/decisions/mobile-page.md` | written after the build | |
| `docs/decisions/mobile-traces-page.md` | line 137's row and the `crash_location` follow-up, now done | |

`MobileView.jsx` imports `browser.css` (the `.brw-stale` rule) and `mobile.css`. `alerts-shared.css` has
the look of a button inside a toast (`.alr-undo-btn`), but the dropped-filter toast uses its own
`.mob-toast-btn`: `UndoMessage` is an Undo, with its own key.

**Build order.** `mobileSamples.js`, `mobile.js`, `mobileUrl.js` and their tests; the frame; Overview,
Crashes, External, Errors; FatalDetail; ANR; PhonesTab; handoffs; then both themes, 900 px and the
keyboard.

---

## 8. Journeys

Each check starts at Last 1 hour with no filters unless it says otherwise.

**J1. Is the app healthy right now?** Sidebar `Mobile`. The app is already chosen; the three
judged cards are on the first screen.
*Check:* no chooser appears; the URL is `/mobile?service=Cubedemo+Shop&tab=overview` (or `%20`);
Crash rate, ANR rate and HTTP error rate each show a change (it may
be as small as 0.4%) and a `Warning` chip.

**J2. What is crashing most, and why?** `Crashes` → first row → the stack is on the page.
*Check:* the first row is `ImageCache.swift line 133`, about 40, chip `New in 4.2.8`; one click shows
the stack with `ImageCache.evict` stronger than `libdispatch`; Copy puts it on the clipboard.

**J3. Who does this crash hit?** On that page: the facts line, then `Release`.
*Check:* the Release tab lists only 4.2.8 at 100%; the counts add up to the headline; `Device` lists only
Apple devices.

**J4. Which request made it crash?** On the same page: `What came before it` → `Open trace`.
*Check:* it names a request with `got no answer` and a gap under a second; the link opens
`/trace/<id>?datasource=mobile` with that URL and status 0; the crumb and Back return to the same crash
and sample; reloading the crash page keeps the sample.

**J5. Which outside service is slow?** `External` → sort `Response time (avg)` → `POST api.stripe.com` →
its paths.
*Check:* Stripe and reCAPTCHA are the first two, in either order, both over a second; opening Stripe
shows `/v1/tokens` and `/v1/payment_intents/:id/confirm`; picking a path changes all three cards and the
URL; its arrow opens MTraces with only that path. `/mobile?tab=detail&endpoint=/v1/tokens` lands on that
path, not Overview.

**J6. Is our API failing on phones, or is it the service?** `Errors` → search `payments` → the row, or
`payment-service`.
*Check:* before searching, `503` and `502` on `/v1/payments` are the first two rows; the row opens MTraces
with at least one row, every one a 503 on that path. The strip on External, once `/v1/payments`
is picked, reads `payment-service itself failed 5.8% of the calls it handled. Phones also count calls that
never reached it.` `Open payment-service` lands on
`/service/payment-service?tab=detail&endpoint=...` with Endpoint reading `POST /v1/payments` and the same
5.8% on its Error % card; opened in a new tab, or reloaded, it shows the same endpoint. `Open
order-service` lands on `POST /v1/order`. The service names on Errors and External go to the same
addresses.

**J7. Why does the app freeze?** `ANR` → first row.
*Check:* the sentence names `payment-retry` and thread 23; `main` is first and the holder second, both
open. Then `Overview`, then `ANR`: the list, not the same ANR.

**J8. Is it only one phone model?** `Devices` → search `Redmi` → row → `Open its crashes`.
*Check:* the cards change and none goes blank; Crashes opens with Device `Redmi Note 12`, a count near
12, Android crashes only; the filter still shows on every other tab.

**J9. Is the new release worse?** `Release Versions`, as it opens.
*Check:* `4.2.8` is first, about 4.7% and critical; the others are near 3% or under. Row → `Open its
crashes`: Release reads `4.2.8`, the URL has `sv=4.2.8`, and ImageCache leads.

**J10. Is a version being adopted?** The same table, `Adoption`.
*Check:* the column adds up to 100%, 4.2.8 about 52%.

**J11. From an event to its crash.** MTraces → `eventType:=MobileCrash` → the `crash_location` cell.
*Check:* it opens `/mobile?...&tab=crashes&crash_location=...` on that crash, and the page has a sample.

**J12, J13. Tell me next time; chart it my way.** A card's ⋮.
*Check:* `Create Alert` and `Explore` are both listed, each shows a toast that says why not, and nothing
else happens. `Compare` opens the chart modal with the hour before.

**Links and state.** *Check:* a production link
`/mobile?service=Cubedemo%20Shop&tab=errors&filters=[{"field":"device_model","operator":"=","values":["Pixel 8"]}]&sv=4.2.1&time=24h`
opens Errors over 24 hours with Device and Release set, and no toast. The same link with
`{"field":"requestDomain","operator":"=","values":["api.stripe.com"]}` added to `filters` opens with
Device and Release still set and one toast: `This link also filtered by requestDomain, which Mobile cannot
filter by, so it was left out.` Its `Open in Mobile Traces` lands there with all three filters in the bar.
Reloading, or going Back to Mobile, does not raise it again. `/mobile?service=notify-service` opens
Cubedemo Shop. Leave for Logs through the sidebar and return: the same screen.

**Words.** *Check:* no control says `See`; dates put the month first; no duration reads `4.9 min`; the page
bar's controls stand in the order they have on Browser.

**Agreement.** *Check:* Overview's Crash rate, the Crashes card and the sum of the Release table's
crashes agree; Failed requests on Overview equals the Errors total and the sum of External's Errors; on
MTraces' chart for the same hour, failing + refused = failed requests + crashes + ANRs.

---

## 9. Tests

This section's builder writes these. Figures are pinned as 5.8 allows: the suite runs on a live clock.

- **`mobile.test.js`:** the D4 invariant per bucket at 5m, 1h, 24h, 7d; 1h figures within 5.8's ranges;
  endpoint, status, kind, device, OS and release rows each sum to the summary; a scope's complement plus
  itself gives the whole; crash-free over 7d is below 24h below 1h, and the running line ends on the
  figure; ANR rate is null for iOS only; payments: 15m > 1h > 24h, and at 1h within 3 points of the rate
  counted over real sessions placed across the hour; third parties flat across the incident; the same
  crash is in 1h and 3h; no crash before its first sighting; a future window gives `null`; same input,
  same output; findings at 1h (three), at 24h (one), with a Release filter (no release finding).
  **Backends:** every `MOBILE_BACKENDS` entry is in `endpointsOf(service)`; its `errPct` is
  `endpointFiguresForWindow`'s for the same window, with or without a filter; at 1h, 24h and 7d phones fail
  more often than payment-service (the quiet three are a few failures apart either way).
- **`mobileSamples.test.js`:** every row of the Errors tab in each grouping, every endpoint, path, crash
  and ANR opens exactly what it counted, in the list, the count and the graph, at 5m, 1h, a past twenty
  minutes and 7d, with and without filters; every device, OS and release opens its events, and the
  rail's ticks give its requests, failures, crashes and launches; every record of MTraces' own list, and
  of a link's, is still there when narrowed to any value of its own, and no filter adds to the count; a
  crash sample's trigger decodes through `mobileRecordForTraceId`; the module imports neither
  `explorerSources` nor `mobileTraceFields`.
- **`mobileUrl.test.js`:** round trip of every key; defaults left out; `detail`; aliases; `toString` as a
  value; tab change clears; canonical form is stable. **Dropped filters:** an unknown field, an unknown
  operator, a value that is not a string and unreadable JSON each come back in `dropped`, never in
  `state`; the supported filters beside them survive; the corrected address drops nothing when parsed
  again; the MTraces filters built from a link hold all of its filters and its `sv`.
- **`threadDump.test.js`, `mobileLabels.test.js`:** the three dumps, text that is no dump; words for 0,
  503 and an unknown code; `fmtSession(42)` is `42s`, `(295)` `4m 55s`, `(300)` `5m`, `(3900)` `1h 5m`;
  `fmtGap(366)` is `366 ms`, `(125000)` `2m 5s`, `(59996)` `59.99 s`; `backendSentence` with a higher, a lower and no service
  figure; the toast's words for one field, two and unreadable JSON.
- **`MobileTabs.test.js`:** each tab renders at 1h; the three no-sample messages; iOS-only ANR; a picked
  path with a backend shows the sentence and one without does not; every backend link's `href` is
  `serviceUrl(service, 'detail', endpoint)`; every button has a name; no control's name starts with `See`;
  no raw hex, no `UNSET` and no `undefined` in the markup.

**Landed with the foundation, and to stay green:** `route.test.js` (`/mobile`, the endpoint key),
`status.test.js` (the three resolvers), `endpoints.test.js`, `mobileTracesExplorer.test.js` (a crash's
platform and file agree; all seven locations and three ANRs occur among the forced identities, every one
reaching its record; ImageCache only on 4.2.8; `timeSinceLoad` is a string never less than the last
event's offset; volume bands unchanged), and `explorerSources.test.js` and `mobileTraceFields.test.js`,
which used to pin that nothing hands MTraces rows and that `crash_location` filters in place, and now pin
`extraRowsFor` called with exactly two arguments and the link to this page.

That the shared components' new props change nothing where they are not passed is not a test in the repo.
It is proved once, at the foundation, by comparing builds before and after on a frozen clock
(by a script outside the repo). MTraces is left out of that comparison, because 5.2 changes its rows
on purpose. The Browser and service Errors render tests pin their structure and must stay green.

---

## 10. Differences from production

| Production | Here | Why |
|---|---|---|
| Choose the app each visit | First app opens | D2 |
| Eight cards, nine charts | Twelve cards with their charts; memory on Crashes | D5, R15 |
| Error rate (ANRs over all sessions) | ANR rate, Android sessions only | D5 |
| Period change off, an admin setting | Always on | G6 |
| Filter popover with every field and four operators, on three tabs | Six selects on every tab; other operators read from a link, other fields named in a toast with a way to MTraces | D8 |
| Table beside charts | Cards that follow the picked row, then Table \| Graph | D9 |
| Second table of request paths; dead links | Paths under their endpoint, with the backend service | D10 |
| No link to a service, and nothing on why the two would differ | The endpoint's Detail tab, with the service's own failure rate beside the phones' | D17 |
| Session length in seconds (`290.01 s`) | `4m 55s` | Section 3 |
| Query-language search on two tables, plain on three | Plain search on all | R34 |
| Stack behind a link, 25 to 40 frames | On the page; the demo's stacks have 4 to 6 | D11 |
| `Create Alert`, `Explore` work | Listed, and say why not | The demo's alert engine and Explore have no Mobile source, as on Mobile Traces today; a rate alert there would watch the wrong number (R14) |
| Two version lines, one a platform | One release number for both platforms | The generator's; it is also what lets a release pass 50% |
| 13 endpoints, 2,000 phones | 11 endpoints, 180,000 installed devices | The generator's calls; D5 |
| Environment picker | None | One environment, as on the demo's other pages |

**Known gaps.**

- An MTraces visit is listed whole though only some of its records are counted (5.7).
- `mobileSamples.js` and `mobile.js` are in the main bundle, because MTraces' source is (5.1).
- A day or a week is larger or smaller with the hour the page was loaded (5.8), as everywhere in the demo.

**Open questions for the user.** Each will be built as recommended.

1. **Should 1% and 4% crash rate, 0.5% and 2.5% ANR rate, 3% and 8% HTTP errors be the lines?** They are
   ours, not production's. Recommendation: yes; they are one table in `status.js`, and at the demo's
   figures they separate the bad release and the failing payments from ordinary days.
2. **May the demo say the newest release is the worse one?** The generator has no such story today; D16
   gives it one crash that exists only in 4.2.8. Recommendation: yes; without it Release Versions has
   nothing to answer.
3. **When should Mobile get alerts and an Explore source?** They are out of this build. Recommendation:
   later and together, as `docs/alerts/DESIGN.md` D13 already plans; this page's card menus are ready to
   call them.
