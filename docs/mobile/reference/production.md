# What production's Mobile page does

Production CubeAPM's mobile app monitoring page, `/mobile`, as it stood on **2026-12-28** (build
`assets/index-3kohoFKw.js`): every screen, control, string, URL key and query, the journeys it
supports, and what is wrong with it. This file records what production *does*, not what we should
build.

**How it was studied.** Two sources, cross-checked:

- **Driving the live page** at `https://playground.cubeapm.com/mobile` in a read-only headless
  browser at 1440 × 1000 (and once at 900): all eight tabs, both detail pages, the stack trace
  dialog, the filter popover, the card, chart and table menus, the handoffs to Explore and New
  Alert (nothing was saved), 1 hour, 24 hours and 7 days, a service that is not a mobile app, an
  environment with no apps, a slowed network and a cut network. No write request was made.
- **The production bundle**, reprinted and read: the page is the component `e_i` and its eight tab
  components (around line 159884–160616 of the reprint). Minified names change per build.

Statements read only from code, or deduced, are marked **(inferred)**. Times shown are IST. Figures
moved a little between captures because the data is live.

The data is one synthetic app, `Cubedemo Shop`, sent by New Relic mobile agents (`nr.mobile.*`).

Defects are numbered R1–R40 so a design can cite them.

---

## 0. In one page

| | |
|---|---|
| What it is for | Is the app healthy on people's phones; which crash, freeze or failing call is worst; on which device, OS and release |
| Tabs | `Overview · External · Crashes · Errors · ANR · Devices · OS · Release Versions` |
| Details inside it | A crash location's page (Crashes), an ANR description's page (ANR), an endpoint's selection (External). Devices, OS and Release Versions select a row in place |
| Where its data comes from | `/api/mobile/select/logsql/*` (the same index as Mobile Traces), `/api/metrics` for unfiltered External, and one small endpoint for a crash's first and last sighting |
| Ways out | Only each card's `Create Alert` and `Explore`. No link to Mobile Traces, a trace, Logs, Errors or a service |
| Ways in | The sidebar, and the arrow beside `crash_location` on a crash row in Mobile Traces |
| Worst problems | Charts reading a billion seconds (R1), three crash rates that disagree (R3), 100.00% crash-free when the request failed (R5), a dead link on every request path (R2), no way from a failing call to its trace (R7) |

---

## 1. Screens

### 1.1 The frame

- **Page title** (top left, 20 px bold): the tab's own name — `Overview`, `External`, … — not
  "Mobile" and not the app's name. The browser tab title does not change per tab (inferred).
- **Tab buttons** (top right, a joined radio group), in this order: `Overview`, `External`,
  `Crashes`, `Errors`, `ANR`, `Devices`, `OS`, `Release Versions`. The selected one has a blue
  outline and text. No counts or marks on any tab.
- **After the tabs**: the environment picker (only when the env in the URL is not the only one; it
  showed `staging` when that was forced), the time picker (`Last 1 hour`), refresh, and
  auto-refresh (`Off`, `5s`, `10s`, `30s`, `1m`, `5m`, `15m`).
- **Service row** under the title: label `Service`, a searchable select 240 px wide, placeholder
  `Select service`. One option: `Cubedemo Shop`. Options are the `service` label values of
  `cube_apm_mobile_calls_total` in the range.
- On `tab=detail` only, a second select appears: label `Endpoint`, 480 px, placeholder
  `Select endpoint`. No tab button leads there (R2).
- At 900 px wide the tab group wraps to two lines, the charts column runs off the right edge and
  device names break inside words (`Apple iPho / ne 16`) (R38).

**No service chosen.** A bordered card, 40% wide, with a left-aligned rule titled `Select Service`
and a radio list of the services: `Cubedemo Shop`. Choosing one sets `service`. With no services in
the environment the card has a title and nothing else (R31).

**Filter bar** (External, Crashes and Errors only). A blue `+ Add` button, then one tag per filter
in raw query syntax, for example `"device_model":="Pixel 8"` with an ×. Tags longer than 80
characters are cut with `...` and carry the whole text as a title. Clicking a tag reopens the
editor. The editor is a 420 px popover:

| Part | Copy |
|---|---|
| `Field` | placeholder `Select field`; every field of this tab's stream except `env`, `_msg`, `_stream`, `_stream_id`, `_time`, A–Z (`actionType`, `agent_name`, `agent_platform`, …) |
| `Operator` | `equals` (default), `not equals`, `in`, `not in` |
| `Values` | placeholder `Select values`; disabled until a field is chosen; the field's values in the range, A–Z; multi-select for `in` and `not in`. For `device_model`: Galaxy S23, Pixel 7a, Pixel 8, Redmi Note 12, iPad Air, iPhone 15 Pro, iPhone 16 |
| Buttons | `Cancel`, `Add` (`Update` when editing); the primary is disabled until there is a field and a value |

Filters are joined with AND. There is no free typing of a value and no name on the bar saying it is
a filter.

**Chart cards.** A title, `Expand` (⤢) and ⋮. The ⋮ menu: `Compare`, a rule, `Create Alert`,
`Explore`. Cards whose series the page worked out itself have only Expand: `Average Memory Used`,
`Crash rate`, `Crash-free users`, both ANR rates, `Error rate (%)` on Devices and OS, and all three
External charts while nothing is selected or filtered. Under most plots a grey line reads
`Common: __name__=result`, or `Common:` alone (R27). A chart showing 5 of more series adds, in red,
`Showing 5 out of 13 results. Show All`.

- **Expand** opens the same chart in a modal nearly the page's width, title plus `Last 1 hour`.
- **Compare** opens a modal: `Compare with [1 hour ago ▾]`, the chart, and the same chart for the
  earlier period titled `1 hour ago`, one above the other on separate y scales.

**Colours.** One series is always green. Several series cycle green, orange, light blue, yellow,
purple, red. Nothing on the page carries a severity colour except the KPI change, which is off here.

### 1.2 Overview

Eight figure cards in a 4 × 2 grid (two columns below 1024 px, one below 640 px), then nine charts:
four rows of two (240 px high) and one full width.

**Cards**, in order. Each has a ⋮ with `Create Alert` and `Explore`. Clicking a card does nothing.

| # | Title | ⓘ tooltip | 1 h | 24 h | 7 d | How it is worked out |
|---|---|---|---|---|---|---|
| 1 | App launches | `Distinct sessions that reported a session summary.` | 2.41 K | 63.96 K | 447.45 K | distinct `session_id` of Session records |
| 2 | App installs | — | 74 | 1.93 K | 13.32 K | count of `Mobile/App/Install` |
| 3 | Avg session duration | — | 290.01 s | 285.69 s | 284.91 s | mean over the minutes of each minute's mean `timeSinceLoad` on Session records |
| 4 | Avg interaction time | — | 267.06 ms | 266.37 ms | 266.25 ms | mean over the minutes of each minute's mean `interactionDuration` |
| 5 | Crash rate | `Sessions where the app died / all sessions seen.` | 2.97 % | 3.73 % | 3.85 % | distinct sessions with a crash ÷ distinct sessions in the three streams |
| 6 | Error rate | `Sessions that reported an error or ANR / all sessions seen.` | 0.91 % | 0.91 % | 0.91 % | distinct sessions in `nr.mobile.error` ÷ the same |
| 7 | Requests | — | 43.76 K | 1.15 M | 8.06 M | count of requests, failed ones included |
| 8 | HTTP error rate | `Failed network calls / all network calls.` | 4.04 % | 3.99 % | 3.97 % | `MobileRequestError` ÷ requests |

The figure is about 36 px, its unit small and grey after it. Numbers: K, M, G with up to two
decimals and trailing zeros dropped (`2.3 K`, `0.9 %`). Times: `ns`, `μs`, `ms`, `s`, never minutes
(`290.01 s`). No data reads `NA`, except App launches, which reads `0`.

**Period change.** Off here. An admin can switch it on in Settings → General → `Mobile`:
`Show period-over-period change on Overview scorecards`, ⓘ `Adds the percentage delta against the
preceding window of the same length. It is the most expensive option here: every card is queried a
second time over that window, twice more for a rate card.` When on, a card shows an arrow and
`12.34%`, green when better and red when worse, grey at zero; Avg interaction time, Crash rate,
Error rate and HTTP error rate treat a rise as worse. A rise from zero reads `100.00%` (inferred).

**Charts**, one green line each, no legend:

| Row | Left | Right |
|---|---|---|
| 1 | `App Installs Over Time` | `Session Duration Over Time` (0–600 s, axis starts `0 ns`) |
| 2 | `Crashes Over Time` (1–3 a minute) | `Errors Over Time` (ANRs; reads as a flat line at 1, R12) |
| 3 | `Requests Over Time` (600–950 a minute) | `Request Errors Over Time` (15–58 a minute) |
| 4 | `Average Response Time` (490–650 ms) | `Average Interaction Time` (225–320 ms) |
| 5 | `Average Memory Used (MB)`, with the mean in the title (`283.69`) | full width |

### 1.3 External

Two equal columns. **Left**, a table:

- Heading `All External HTTP Calls`; with a selection, a `Clear Endpoint` link at its right.
- Search: placeholder `Search by endpoint (e.g. endpoint:abc )`, the query-language field of the
  service page's tables. Beside it a ⋮: `Create Alert - Requests`, `Explore - Requests`,
  `Create Alert - Response Time (avg)`, `Explore - Response Time (avg)`,
  `Create Alert - Error count`, `Explore - Error count`, `Download CSV`.
- Columns: `ENDPOINT`, `REQUESTS` (default sort, descending), `RESPONSE TIME (AVG)`, `ERROR COUNT`.
  Each header has a sort arrow. 13 rows, no pager, no totals.

| Endpoint | Requests | Response time (avg) | Error count |
|---|---|---|---|
| HTTP GET cdn.cubedemo.com | 10.67K | 205.38 ms | 168 |
| HTTP GET api.cubedemo.com | 10.57K | 425.26 ms | 437 |
| HTTP GET maps.googleapis.com | 4.08K | 799.41 ms | 219 |
| HTTP POST app-measurement.com | 4.04K | 458.57 ms | 125 |
| HTTP POST api.cubedemo.com | 3.46K | 419.19 ms | 132 |
| HTTP POST api.stripe.com | 2.29K | 1.13 s | 65 |
| HTTP POST www.recaptcha.net | 2.28K | 1.04 s | 161 |
| HTTP GET app-measurement.com | 2.04K | 462.25 ms | 75 |
| HTTP POST graph.facebook.com | 1.78K | 1.31 s | 161 |
| HTTP POST api2.branch.io | 1.77K | 903.05 ms | 151 |
| HTTP POST api.razorpay.com | 1.26K | 1.03 s | 65 |
| HTTP POST fcmregistrations.googleapis.com | 985 | 550.41 ms | 63 |
| HTTP GET fcmregistrations.googleapis.com | 521 | 577.08 ms | 28 |

An "endpoint" is a method and a domain, not a path.

**Right**, three charts, 320 px each: `Response Time (avg)`, `Requests`, `Error count`, one line per
endpoint, the five largest (by each chart's own mean), legend below.

**A row click** selects the endpoint (`section=HTTP POST api.stripe.com`). The row is tinted, the
charts shrink to 192 px and show that endpoint alone (`Error count` becomes an orange area), and a
second table appears under them:

- Columns `REQUEST PATH`, `REQUESTS` (default sort), `RESPONSE TIME (AVG)`, `ERROR COUNT`.
- For Stripe: `/v1/payment_intents/:id/confirm` 742 · 1.1 s · 14; `/v1/tokens` 736 · 1.09 s · 22;
  `/v1/payment_methods` 710 · 1.19 s · 20.
- Clicking a path opens `tab=detail&endpoint=/v1/tokens`, which does not exist (R2).

### 1.4 Crashes

**The list.** The filter bar, two charts side by side, a search box, a table.

- `Crash rate 3.44%` and `Crash-free users 96.56%`: the title carries the mean, the line is each
  minute's percentage. The axis has no `%`; the legend reads `-`.
- Search placeholder `Search`; takes focus when the tab opens; matches the location only.
- Columns: `Crash Location`, `Devices`, `First occurrence`, `Last occurrence`, `Count`. Sorted by
  count, descending; headers cannot be clicked. Dates are `YYYY-MM-DD HH:mm:ss`; each reads
  `Loading…` until its own request returns, `-` if it has none.
- Ten rows, then a red line `Showing 10 out of N results. Show All`.

| Crash location | Devices | First | Last | Count |
|---|---|---|---|---|
| CheckoutViewModel.kt line 142 in com.cubedemo.shop.checkout.CheckoutViewModel.submitOrder | 21 | 2026-09-09 12:16:54 | 2026-12-28 13:27:09 | 22 |
| CheckoutViewController.swift line 96 in Cubedemo.CheckoutViewController.submitOrder | 19 | 2026-09-09 12:19:54 | 2026-12-28 13:22:59 | 19 |
| ImageCache.swift line 133 in Cubedemo.ImageCache.evict | 14 | 2026-09-09 12:40:04 | 2026-12-28 13:20:39 | 14 |
| CartFragment.kt line 119 in com.cubedemo.shop.cart.CartFragment.requireContext | 6 | 2026-09-09 12:31:24 | 2026-12-28 13:17:59 | 6 |
| CatalogDataSource.swift line 58 in Cubedemo.CatalogDataSource.item | 6 | 2026-09-09 12:17:34 | 2026-12-28 13:25:19 | 6 |
| CatalogAdapter.kt line 71 in com.cubedemo.shop.catalog.CatalogAdapter.onBindViewHolder | 5 | 2026-09-09 12:27:14 | 2026-12-28 13:20:09 | 5 |
| OrderCache.kt line 54 in com.cubedemo.shop.data.OrderCache.persist | 3 | 2026-09-09 12:22:24 | 2026-12-28 13:22:29 | 3 |

**A row click** opens the crash's page (`crash_location=…`). The filter bar is not on it, though the
filters still apply (R11). Top to bottom:

1. `← Crash` (the arrow's label is `Back to crash locations`).
2. Two charts. `Occurrences`: this location (green, legend `-`) over all crashes (white dashed,
   `Total`). Beside it a card with two tabs, `Breakdown of crash types by Device type` and
   `Breakdown of crash types by OS version`: a line per device model (`Pixel 7a`, `Pixel 8`,
   `Redmi Note 12`, `Galaxy S23`) or per version (`18.0`, `17.6`, without "iOS").
3. A card describing the **latest** crash at this location in the range:

   ```
   Crash location
   CheckoutViewModel.kt line 142 in com.cubedemo.shop.checkout.CheckoutViewModel.submitOrder
   Device: Google · Pixel 7a · 14 · arm64
   Occurrences: First 2026-09-09 12:16:54 · Last 2026-12-28 13:27:09
   App: Cubedemo Shop · 4.7.6 · com.cubedemo.shop
   Exception: java.lang.NullPointerException - Attempt to invoke virtual method '…Order.getTotal()' on a null object reference
   Stack Trace
   ```

   `Occurrences` gives dates, not a number. Nothing says this is one sample, or which.
4. `Stack Trace` is a link that opens a 640 px modal titled `Stack Trace`: mono 12 px text, one
   frame per line, wrapped, at most 70% of the window high.

   ```
   at CheckoutViewModel.kt:142 com.cubedemo.shop.checkout.CheckoutViewModel.submitOrder()
   at CheckoutFragment.kt:88 com.cubedemo.shop.checkout.CheckoutFragment.onConfirmClicked()
   ```

   25–40 frames. The app's own frames look like the system's; nothing folds, copies or searches.
   Empty: `No stack trace.`
5. `Event Trail`, with a select `Newest` (default) or `Oldest`. One card per event: a tag, the time
   to the millisecond (`Dec 28, 2026 13:26:20.273`), a line of text, and a chevron (`Expand` /
   `Collapse`) that shows the event as JSON. Eight events and the crash itself.

| Event in the trail | Tag | Line of text |
|---|---|---|
| The crash | `Crash` | `java.lang.NullPointerException: Attempt to…` |
| Screen | its name: `Display OrderConfirmationActivity` | the same again |
| Tap | its name: `Tap PlaceOrderButton` | the same again |
| Breadcrumb | `Breadcrumb` | `payment.submitted` |
| Custom event | `CheckoutStep` | `CheckoutStep` |
| Request that worked | its category: `payments` | `payments` — no method, address, status or time (R17) |
| Request that failed | `Request Error` | `POST https://api.stripe.com/v1/tokens - Status: 500` (inferred; none seen in 7 samples) |
| App start | `App Launch` | `App Launch` (inferred) |

### 1.5 Errors

A second heading, `Request Errors` (the page title says `Errors`), then the filter bar and:

- Chart `Error count - Top 5 by requestDomain, requestPath, statusCode`. Its legend names
  (`category=analytics, requestDomain=app-measurement.com, requestPath=/a, statusCode=0`) take most
  of the 240 px card, so the plot is a flat strip about 20 px high (R19).
- Chart `Error count - Group by errorType`: eight lines, and they are the request's **category**
  (api, attribution, maps, analytics, cdn, captcha, payments, push), not its error type (R20).
- `Total errors 1,749 errors` (sic), and at the right a group-by select (250 px):
  `requestDomain, requestPath, statusCode, category` (default) · `requestDomain, requestPath` ·
  `statusCode, category`.
- Search placeholder `Search in all fields`, focused on arrival. It changes the total too
  (`orders` → `Total errors 91 errors`).
- Columns: `requestDomain`, `requestPath`, `statusCode, networkError`, `Occurrences`. The third
  holds the status and the category (`0, analytics`), never a network error. Fields left out of the
  grouping stay as columns of `-`.
- Sorted by occurrences; no sorting; **rows are not clickable**. 50 rows, then
  `Showing 50 out of 165 results. Show All`. The query itself is limited to 1,000 rows until Show All.

| requestDomain | requestPath | statusCode, networkError | Occurrences |
|---|---|---|---|
| app-measurement.com | /a | 0, analytics | 81 |
| graph.facebook.com | /v18.0/1099231/activities | 0, attribution | 58 |
| api.cubedemo.com | /v1/orders | 0, api | 38 |
| api.cubedemo.com | /v1/catalog | 0, api | 37 |
| api.cubedemo.com | /v1/payments | 0, api | 36 |

Status `0` means the call never got an answer. The page does not say so.

### 1.6 ANR

"Application Not Responding": Android only; the page does not say that either.

**The list.** Charts `ANR rate by sessions` and `ANR rate by users`, each minute's percentage, no
`%` on the axis and no figure in the title. Search placeholder `Search`. Columns `Description`,
`Count` (sorted, descending), `Unique Devices`. Ten rows, then `Show All`.

| Description | Count | Unique devices |
|---|---|---|
| Input dispatching timed out (com.cubedemo.shop/com.cubedemo.shop.checkout.CheckoutActivity is not responding. Waited 5000ms for MotionEvent) | 13 | 13 |
| Broadcast of Intent { act=android.net.conn.CONNECTIVITY_CHANGE flg=0x4200010 cmp=com.cubedemo.shop/.sync.NetworkChangeReceiver } | 4 | 4 |
| executing service com.cubedemo.shop/.sync.CartSyncService | 4 | 4 |

**A row click** opens the ANR's page (`anr_description=…`): `← ANR (Application Not Responding)`
(arrow label `Back to ANR list`) and one card about the latest sample:

```
Description   Input dispatching timed out (…)
Device: Samsung · Galaxy S23 · 13
App: Cubedemo Shop · 4.7.8
Process: com.cubedemo.shop · foreground · FOREGROUND
Thread Dump   (mono, scrolls inside 60% of the window)
"main" prio=5 tid=1 Blocked
  …
  at com.cubedemo.shop.payments.PaymentTokenStore.current(PaymentTokenStore.kt:58)
  - waiting to lock <0x0c4e2a19> (a com.cubedemo.shop.payments.PaymentTokenStore) held by thread 27
```

The dump is the answer: thread 27 holds the lock and is waiting on the network
(`PaymentTokenStore.refresh` → `recvfrom`). The reader has to find that by hand. There is no chart,
count, date or trail on this page.

### 1.7 Devices

Left: heading `Device models` (and `Clear device` once a row is selected), a search box with
placeholder `Search`, and a table. Right: five charts.

- Search is the query-language field with one label: typing `dev` offers `device_model`;
  `device_model:Pixel` keeps the two Pixels. While a label is half typed the table reads `No data`.
- Columns: `Device model`, `App launches`, `Avg HTTP RT` (default sort, descending), `Requests`,
  `Error %`, `Interaction (avg)`. Every header sorts; a second click reverses.
- Counts are not shortened here (`6890`, not `6.89K`). Times are bare seconds with no unit
  (`0.57`, `0.27`) (R21).

| Device model | App launches | Avg HTTP RT | Requests | Error % | Interaction (avg) |
|---|---|---|---|---|---|
| Apple iPhone 16 | 380 | 0.57 | 6890 | 4.35% | 0.27 |
| Google Pixel 7a | 300 | 0.55 | 5402 | 3.85% | 0.27 |
| Google Pixel 8 | 268 | 0.55 | 4876 | 3.92% | 0.27 |
| Xiaomi Redmi Note 12 | 313 | 0.54 | 5711 | 3.89% | 0.27 |
| Samsung Galaxy S23 | 292 | 0.54 | 5297 | 4.25% | 0.26 |
| Apple iPhone 15 Pro | 387 | 0.54 | 6999 | 4.07% | 0.26 |
| Apple iPad Air | 407 | 0.54 | 7353 | 3.82% | 0.27 |

Charts, in order, five models each: `App launches` (stacked area, with `Others` dashed),
`Average HTTP response time`, `Error rate (%)`, `Interaction time`, `Requests`. The response time
axis reads `200000000 s` to `1000000000 s` (R1).

**A row click** selects the model in place: the row is tinted, `Clear device` appears, and the
charts shrink and show that model only — except `Error rate (%)`, which goes blank (R4). The
selection is not in the URL and is lost on reload (R24).

### 1.8 OS

The same page over `<os_name> <os_version>`: heading `OS versions`, `Clear OS`, columns
`OS version`, then the same five. Default sort `Requests`, descending. Empty: `No OS version data`.

| OS version | App launches | Avg HTTP RT | Requests | Error % | Interaction (avg) |
|---|---|---|---|---|---|
| iOS 18.0 | 790 | 0.55 | 14298 | 4.07% | 0.27 |
| Android 14 | 569 | 0.55 | 10297 | 3.88% | 0.27 |
| iOS 17.6 | 387 | 0.54 | 6999 | 4.07% | 0.26 |
| Android 12 | 314 | 0.54 | 5728 | 3.88% | 0.27 |
| Android 13 | 292 | 0.54 | 5297 | 4.25% | 0.26 |

### 1.9 Release Versions

Left: heading `Release Versions` (and `Clear version`), search, table. Right: three charts.

- Columns: `Release Version`, `Unique Sessions`, `User Adoption %` (default sort, descending),
  `Crash Free Users %`. Every header sorts, versions as text.
- Charts: `Unique Sessions`, `Unique Devices`, `Devices With Crashes`, five versions each.
- A row click selects the version in place, not in the URL. `Devices With Crashes` becomes an
  orange area.

| Release version | Unique sessions | User adoption % | Crash free users % | Platform (not shown) |
|---|---|---|---|---|
| 4.6.8 | 791 | 33.63% | 95.76% | iOS |
| 4.7.8 | 698 | 29.68% | 95.87% | Android |
| 4.7.9 | 281 | 11.95% | 96.23% | Android |
| 4.6.7 | 248 | 10.54% | 90.48% | iOS |
| 4.7.6 | 111 | 4.72% | 93.94% | Android |
| 4.6.5 | 89 | 3.78% | 96.61% | iOS |
| 4.7.7 | 85 | 3.61% | 87.23% | Android |
| 4.6.6 | 49 | 2.08% | 96.77% | iOS |

Over 7 days there are 15 versions and `Crash Free Users %` runs from 1.20% (4.7.7) to 84.30%
(4.7.9): see R3. `User Adoption %` is the version's share of **sessions**, not users.

---

## 2. URL dialect

Path: `/mobile`. There are no sub-paths; a detail is a query key.

| Key | Values | Default | Notes |
|---|---|---|---|
| `service` | an app's name | none → the Select Service card | Written as `Cubedemo+Shop`. Changing it clears `endpoint`, `host`, `sv`, `category`, `section`, `section2`, but not `crash_location` or `anr_description` (R9) |
| `tab` | `overview` · `external` · `crashes` · `errors` · `anr` · `devices` · `os` · `release-versions` | `overview` | Any other value shows Overview with no tab button lit. `detail` also shows the Endpoint select. Changing tab clears `section`, `section2` |
| `section` | an External endpoint: `HTTP POST api.stripe.com` | none | External's selected row |
| `endpoint` | a request path | none | Written by a request path's link; read by nothing but the Endpoint select |
| `crash_location` | a crash location, whole | none | Opens the crash's page on `crashes`. Removed on moving to another tab |
| `anr_description` | an ANR description, whole | none | Opens the ANR's page on `anr`. **Not** removed on moving to another tab (R9) |
| `filters` | JSON: `[{"field":"device_model","operator":"=","values":["Pixel 8"]}]`; operators `=`, `!=`, `in`, `!in` | none | Applied on External, Crashes and Errors only; kept, silently, everywhere else (R10) |
| `sv` | a release version | none | Scopes every tab but Release Versions, and nothing on screen sets or shows it (R8) |
| `env` | an environment | `UNSET` | Remembered in `localStorage` |
| `time` | `5m` … `7d`, `today`, `todayf`, or `ISO~ISO` | `1h` | The app's shared picker. `refresh` is its re-fetch stamp |
| `account` | account id | `1` | Remembered in `localStorage` |

Opening a detail also writes empty keys: `…&section=&section2=&env=UNSET&endpoint=&host=&sv=&crash_location=…`.

**In the URL**: tab, app, External's endpoint, a crash, an ANR, filters. **Not in the URL**, so lost
on reload and Back: the selected device, OS or version; every sort, search and Show All; the Errors
grouping; the crash page's breakdown tab; the trail's order and open events; the stack trace dialog.

**Across pages.** The sidebar copies the current query string to every other page, less a fixed list.
`crash_location`, `anr_description` and `filters` are not on that list, so they travel to `/logs`,
`/apm` and back; and `service` arrives from a service page, so Mobile opens on `notify-service`,
which is not an app (R6).

---

## 3. Data

### 3.1 Endpoints

| Call | Used for |
|---|---|
| `POST /api/mobile/select/logsql/stats_query_range` (`query`, `start`, `end`, `step`) | Every series, and every figure that sums or averages over the minutes |
| `POST /api/mobile/select/logsql/stats_query` (`query`, `time`, `step`) | Distinct counts and tables |
| `POST /api/mobile/select/logsql/query` (`query`, `limit=1`, newest first) | The latest crash or ANR sample |
| `POST /api/mobile/select/logsql/field_names`, `field_values` | The filter popover |
| `POST /api/metrics/api/v1/query_range` and `/query` | External when no filter is set |
| `POST /api/metrics/api/v1/label/service/values`, `label/root_name/values` | The Service and Endpoint selects |
| `GET /api/frontend/api/v1/mobile/crash-metadata?crash_location=…` | A crash's first and last sighting; one request **per row** |

`step` is 60 s for an hour and 15 min from a day up. Metrics exist for External only:
`cube_apm_mobile_calls_total`, `cube_apm_mobile_errors_total`, `cube_apm_mobile_latency_sum` and
`_count`, labelled `env`, `service`, `span_kind`, `span_name`, `service.version`.

### 3.2 The queries

`$S` stands for `{"env"="UNSET","service"="Cubedemo Shop", …}`; the stream label that matters is
shown.

| Figure or table | Query |
|---|---|
| App launches | `{event.domain=nr.mobile, eventType=Mobile} \| filter category:=Session \| stats count_uniq(session_id)` |
| App installs | `{nr.mobile} \| filter span_name:="Mobile/App/Install" \| stats count()` |
| Avg session duration | `… category:=Session \| stats avg(timeSinceLoad)` (seconds) |
| Avg interaction time | `{eventType=~Mobile\|MobileUserAction} \| filter ((eventType:=Mobile AND category:=Interaction) OR eventType:=MobileUserAction) AND interactionDuration:!="" \| stats avg(interactionDuration)` (seconds) |
| Crash rate (Overview) | `{nr.mobile.crash} \| stats count_uniq(session_id)` ÷ `{event.domain=~nr.mobile\|nr.mobile.crash\|nr.mobile.error} \| stats count_uniq(session_id)` × 100 |
| Error rate | the same with `{nr.mobile.error}` on top |
| Requests, HTTP error rate | `{eventType=~MobileRequest\|MobileRequestError} \| stats count()`; `{eventType=MobileRequestError}` ÷ it |
| Average Response Time | `… \| math duration/1000000000 as duration \| stats by (_time) avg(duration)` |
| Average Memory Used | mean of `avg(device_memory_usage)` over the three streams; only crash records carry it, so it is the memory of phones that crashed (R15) |
| External | `sum by (span_name) (increase(cube_apm_mobile_calls_total{…, span_kind="client", span_name=~"HTTP .*"}[60]))` and the errors and latency forms |
| External, filtered; request paths | `{requests} <filters> \| stats by (span_name) count()`, `… by (requestPath) …` |
| Crash list | `{nr.mobile.crash} \| stats by (crash_location) count()` and `count_uniq(device_id)` |
| Crash rate and Crash-free users (Crashes tab) | per minute, crashed devices ÷ devices with a Session record; then the **mean of the minutes** |
| Crash sample | `{nr.mobile.crash} (crash_location:="…") \| sort (_time desc)`, limit 1 |
| Errors | `{eventType=MobileRequestError} \| stats by (requestDomain,requestPath,statusCode,category) count()` |
| ANR list | `{cube.eventType=ANR, nr.mobile.error} \| stats by (description) count()` and `count_uniq(device_id)` |
| ANR rates | per minute, sessions (or devices) with an ANR ÷ those with a Session record |
| ANR sample | `{cube.eventType=ANR, env, nr.mobile.error} (description:="…")` — no `service` (R13) |
| Devices, OS | five queries by `format "<device_manufacturer> <device_model>"` or `"<os_name> <os_version>"` |
| Release Versions | sessions, crashed devices and devices by `service.version`; adoption = sessions ÷ all sessions; crash free = (devices − crashed) ÷ devices |

### 3.3 The records

One index, four streams, told apart by `event.domain`. In one hour:

| `event.domain` | `eventType` (`category`) | Records | What it is |
|---|---|---|---|
| `nr.mobile` | `MobileRequest` (api, cdn, analytics, maps, payments, attribution, captcha, push) | 39,035 | A call that worked (all 200) |
| `nr.mobile` | `MobileRequestError` | 1,613 | A call that failed |
| `nr.mobile` | `Mobile` (Interaction) | 14,159 | A screen shown |
| `nr.mobile` | `MobileUserAction` | 6,773 | A tap, or the app launch |
| `nr.mobile` | `MobileBreadcrumb` | 4,522 | `catalog.loaded`, `payment.submitted` |
| `nr.mobile.custom` | `CheckoutStep`, `CartUpdated`, `SearchPerformed`, `PromoApplied` | 7,572 | The app's own events |
| `nr.mobile` | `Mobile` (Session) | 2,239 | One per session |
| `nr.mobile` | none | 69 | `Mobile/App/Install` |
| `nr.mobile.crash` | `MobileCrash` | 70 | A crash |
| `nr.mobile.error` | `ANR` | 21 | A freeze (Android). No other record is in this stream |

**Every record** carries:

```json
{ "service": "Cubedemo Shop", "env": "UNSET", "service.version": "4.7.8", "app_build": "4.7.8",
  "session_id": "dd613950a1d7d6b7", "device_id": "b653bf9e64f1568d",
  "device_manufacturer": "Xiaomi", "device_model": "Redmi Note 12", "device_name": "Xiaomi",
  "os_name": "Android", "os_version": "12", "os_major_version": "12",
  "platform": "android", "platform_version": "7.6.0", "agent_name": "AndroidAgent",
  "agent_platform": "Native", "agent_version": "7.6.0", "connectionType": "WiFi",
  "countryCode": "IN", "country_code": "IN", "last_interaction": "Display HomeActivity",
  "span_kind": "client" }
```

(iOS: `iOSAgent` 7.5.3, `os_major_version` `17.6`, screens named `Display HomeViewController`.
Crash records have no `agent_name` or `country_code`, and spell WiFi `WIFI`.)

**What each adds:**

| Record | Own fields, with real values |
|---|---|
| Session | `span_name: MobileSession`, `cube.eventType: MobileSession`, `status_code: UNSET`, `timeSinceLoad: 276.917` — the **whole session's length** in seconds |
| Screen | `span_name: Display CheckoutActivity`, `interactionDuration: 0.2865` (s), `timeSinceLoad: 49` |
| Tap, launch | `span_name: Tap PlaceOrderButton`, `actionType: Touch`; or `MobileUserAction`, `AppLaunch` |
| Install | `span_name: Mobile/App/Install`, `count: 1`, `trace_id`, `span_id: 0000000000000001` |
| Request | `span_name: HTTP GET api.cubedemo.com`, `requestMethod`, `requestDomain`, `requestPath: /v1/catalog`, `requestUrl`, `statusCode` and `status_code: 200`, `duration: 908248277` (ns), `responseTime: 908.25` (ms), `bytesSent: 1359`, `bytesReceived: 12111`, `trace_id`, `span_id`, `timestamp`, `user_agent.original` |
| Failed request | the same plus `errorType: HTTPError` or `NetworkError`; the second has `statusCode: 0`, `networkErrorCode: -1001` and `networkError`, for example `NSURLErrorTimedOut: The request timed out.` |
| Crash | below |
| ANR | `description`, `app_exit_id`, `app_state: foreground`, `importance: FOREGROUND` (or `background`, `SERVICE`), `process_id`, `process_name: com.cubedemo.shop`, `thread_dump` (2–3 threads of ART text) |

**A crash:**

```json
{ "eventType": "MobileCrash", "span_name": "MobileCrash",
  "crash_location": "CheckoutViewController.swift line 96 in Cubedemo.CheckoutViewController.submitOrder",
  "exception_name": "NSInvalidArgumentException",
  "exception_cause": "-[NSNull length]: unrecognized selector sent to instance 0x1f2a4c8f0",
  "crash_timestamp": "1798444949000", "app_bundle_id": "com.cubedemo.shop", "app_version": "4.6.7",
  "device_architecture": "arm64", "device_memory_usage": "166", "device_orientation": "1",
  "device_runtime": "7.5.3", "device_screen_resolution": "1080x2400", "os_build": "18.0.1",
  "stacktrace": "{\"crashed\":true,\"state\":\"RUNNABLE\",\"threadId\":1,\"threadNumber\":0,\"stack\":[{\"className\":\"Cubedemo.CheckoutViewController\",\"fileName\":\"CheckoutViewController.swift\",\"lineNumber\":96,\"methodName\":\"submitOrder\",\"symbolInfo\":{\"symbolName\":\"Cubedemo.CheckoutViewController.submitOrder() -> ()\"}}, …]}",
  "analytics_events": "[{\"eventType\":\"MobileRequest\",\"category\":\"payments\",\"requestMethod\":\"POST\",\"requestUrl\":\"https://api.stripe.com/v1/payment_intents/:id/confirm\",\"statusCode\":200,\"responseTime\":1804.18,\"timestamp\":\"1798444581273\"}, …8]" }
```

`crash-metadata` returns `{"id":1,"hash":"6b3b339089ce3208","version":"4.7.6","first_occurrence":"…Z","last_occurrence":"…Z"}`,
or 404. The page never shows `version` or `hash`.

**Symbolication.** Frames arrive already named; only iOS frames have `symbolInfo.symbolName`, and
the page ignores it. If `stacktrace` is not JSON with a `stack`, it is printed as it came. There is
no upload of dSYM or mapping files and no "not symbolicated" state (the bundle has no such string).
Browser has a source-map upload; Mobile has nothing like it.

### 3.4 Magnitudes, one hour

| | |
|---|---|
| Sessions / devices | 2,239 / 1,349 (24 h: 63,858 / 2,000; 7 d: 447,347 / 2,000 — the demo has 2,000 phones) |
| Session length | mean 285 s, median 114 s, 18 s to 2,697 s |
| Interaction | mean 266 ms, p90 296 ms, max 2.18 s |
| Response time | mean 544 ms, median 244 ms, p90 1.36 s, p99 3.64 s, max 8.2 s |
| Requests a session | about 18 |
| Failed calls | 4.0%: status `0` 550, `400` 186, `502` 183, `503` 182, `429` 181, `500` 171, `404` 160 |
| Failures with no answer | timed out 226, connection lost 137, SSL closed 94, unknown host 93 (about a third) |
| Crashes / phones / sessions | 70 / 65 / 70 |
| ANRs | 20–23, all Android |
| Memory at a crash | 124–415 MB, mean 280 |
| Platforms | iOS 50% (4.6.5–4.6.8), Android 50% (4.7.6–4.7.9) |
| Countries (sessions) | US 1,006, IN 577, DE 364, GB 292 |

**The seven crashes:** `CheckoutViewModel.kt:142` NullPointerException;
`CheckoutViewController.swift:96` NSInvalidArgumentException; `ImageCache.swift:133` SIGSEGV
"Attempted to dereference garbage pointer 0x0"; `CatalogDataSource.swift:58` NSRangeException
"index 9 beyond bounds [0 .. 5]"; `CartFragment.kt:119` IllegalStateException "Fragment CartFragment
not attached to a context"; `CatalogAdapter.kt:71` IndexOutOfBoundsException "Index 12 out of bounds
for length 8"; `OrderCache.kt:54` SQLiteFullException "database or disk is full (code 13
SQLITE_FULL)". Three iOS, four Android.

**The three ANRs:** the main thread waiting on a lock (`PaymentTokenStore.current`, held by a worker
that is on the network); on `SharedPreferences.commit` in `PendingCartStore.markOnline` while
another thread is in `fsync`; and on `runBlocking` in `CartSyncService.onStartCommand`.

### 3.5 What the demo already has

The demo's Mobile Traces (`src/data/mobileTracesExplorer.js`, `src/utils/mobileTraceFields.js`)
builds the same records from whole sessions. For its reference hour it holds a **sample**: 450 rows,
17 sessions, 17 devices, 253 requests (8 failed, 3.2%, mean 449 ms), 1 crash, 1 ANR, 1 install. The
histogram above it counts the full stream (98,258, in four severity bands). So the records can fill
detail pages, but the figures need rates of their own.

| Production figure or table | Demo events that could produce it | What is missing |
|---|---|---|
| App launches | `category: Session` (or `actionType: AppLaunch`), one per session | A rate: 17 sampled against 2,412. Pin one with `pinToReference` as the histogram's bands are |
| App installs | `Mobile/App/Install` | A rate (1 against 74) |
| Avg session duration | Session records' `timeSinceLoad` — **but the demo writes 0.6–2.4 s**, the load time at the session's start (mean 1.33 s) | Production's value is the whole session (285 s). Either change the field on the record or derive the length from the session's last event (mean 33 s in the sample). Mobile Traces and Mobile must then agree |
| Avg interaction time | `interactionDuration` on screens | Demo draws 0.12–1.02 s (mean 0.58 s) against 0.27 s |
| Crash rate, Error rate | `MobileCrash`, `ANR`, distinct `session_id` | Rates. The sample forces one of each into every window of 15 min or more, so counting rows gives 5.9% whatever the range |
| Requests, HTTP error rate, their charts | `MobileRequest`, `MobileRequestError` | A request rate; the existing bands cannot be split (healthy mixes requests with screens and taps). The incident already raises failures on `/v1/payments` and `/v1/orders` |
| Average Response Time | `duration` | Volume; add a p90 if wanted, since the distribution exists |
| Average Memory Used | `device_memory_usage` on crashes (280–800 MB in the demo) | The same gap as production: crashes only |
| External table, charts | `span_name` = `HTTP <METHOD> <domain>`: 10 domains, `TARGETS` holds method, path, latency range and sizes for 23 calls | Per-endpoint rates; no `GET` for app-measurement or push. The demo's calls are faster (Stripe 260–1,300 ms against a 1.13 s mean; Facebook 90–360 ms against 1.31 s). No error *rate* column in either |
| Request paths | `requestPath` | Volume. Paths differ in places: production has `/v1/catalog`, `/v1/payment_methods` and `/recaptcha/api/siteverify`, the demo `/v1/products` and `/recaptcha/api2/reload` |
| Crash list | `crash_location`, `device_id`, time | Four Android crashes (all three demo crashes are iOS, and a crash session is always iOS); counts; first and last seen (no metadata exists) |
| Crash page | `exception_name`, `exception_cause`, device, build, `stacktrace` (4 frames), `analytics_events` (up to 8, and the request that caused it is in them) | Longer stacks. `symbolInfo` is a string here, an object there. Crash records have **no trace id**, so a sample has no address yet: `mobileRecordForTraceId` decodes requests and installs only |
| Device and OS breakdown of a crash | `device_model`, `os_version` | Volume by model |
| Errors | `requestDomain`, `requestPath`, `statusCode`, `category`, `errorType`, `networkError`, `networkErrorCode` | Counts. The demo already has the real error type and message that production's table fails to show |
| ANR list and page | `description`, `thread_dump`, process fields | Two more kinds of ANR; a dump with the thread that holds the lock (the demo's has only `main`); counts. The wait is random (`Waited 5195ms`), so descriptions would not group |
| Devices | `device_manufacturer`, `device_model`: 5 models | Samsung Galaxy S23 and Xiaomi Redmi Note 12 |
| OS | `os_name`, `os_version`: iOS 17.6, 18.0, Android 14 | Android 12 and 13. Demo `os_major_version` is `17`, production `17.6` |
| Release Versions | `service.version`: 4.2.0, 4.2.1, 4.2.8, shared by both platforms | Production has a line per platform (4.6.x iOS, 4.7.x Android) and a rollout over the week |
| Links | A request's trace id opens `/trace/<id>?datasource=mobile` | Production has no mobile → backend trace either: the same id under `datasource=traces` is `Trace not found` |

`docs/decisions/mobile-traces-page.md` already expects this page: once `/mobile?tab=crashes&service=…&crash_location=…`
exists, the Mobile Traces table's `crash_location` cell should link to it instead of narrowing the list.

---

## 4. Journeys

**J1. Is the app healthy right now?** On-call mobile engineer, after a release or a page.
Sidebar `Mobile` → choose the app on the Select Service card (every time: it is not remembered) →
read eight figures. Nothing says whether 2.97% is good, or what it was before. The answer has to
come from memory, or from each chart's ⋮ → `Compare`, one at a time.

**J2. What is crashing most, and why?** Mobile engineer.
`Crashes` → the first row (already the most frequent) → read the exception → `Stack Trace` → the top
frames → close → `Event Trail` to see what the user was doing. Four clicks to the stack. This is the
page's best journey.

**J3. Who does this crash hit?** Deciding whether to hotfix.
Crash page → the breakdown card → `OS version` tab. Lines of 1s and 2s with no totals; which release
started it is not on the page at all (R16).

**J4. Which request made it crash?** Engineer, from J2.
`Event Trail` → events tagged `payments` or `captcha` → expand each one's JSON to read the URL and
status. From there, nothing: no trace id in the trail, no link. By hand: Mobile Traces,
`session_id:="…"`, but the crash page does not show the session id either.

**J5. The app is slow: which outside service?** Engineer.
`External` → sort `RESPONSE TIME (AVG)` → `HTTP POST graph.facebook.com` → its charts → the request
path table → click a path → **dead end**: Overview, unfiltered (R2). To see one slow call, go to
Mobile Traces and rebuild the query.

**J6. Is our API failing on phones?** Backend or mobile engineer during an incident.
`Errors` → search `payments` → `api.cubedemo.com /v1/payments 503` → rows do not open. By hand:
Mobile Traces, or the service page for payment-service. Nothing connects the two.

**J7. Why does the app freeze?** Android engineer.
`ANR` → the top description → read the thread dump → find `main`, find "held by thread 27", scroll
to `tid=27`. The app is the only tool offered.

**J8. Is it only one phone model?** Support, with a customer's complaint.
`Devices` → search `device_model:Redmi` → row → five charts for it, the error one blank (R4). To see
that model's crashes: `Crashes` → `+ Add` → `device_model equals Redmi Note 12`. The selection does
not carry over.

**J9. Is the new release worse?** Release manager.
`Release Versions` → sort `Crash Free Users %` ascending → `4.7.7 87.23%` → the row → three charts.
There is no way from a version to its crashes; the filter to add by hand is `service.version`. (The
hidden `sv` key does exactly this.)

**J10. Is version X being adopted?** Product.
`Release Versions`, as it opens. iOS and Android versions share one percentage, so a full iOS
rollout can never pass about 50%.

**J11. From an event to its crash.** Engineer already in Mobile Traces.
Mobile Traces → query `eventType:=MobileCrash` → the arrow beside `crash_location` (title `crash`) →
the crash's page. The one link into Mobile. The other arrow, beside `trace_id` (title `trace`), opens
`/apm/inspect/<id>?datasource=mobile`: one span, its tags, no backend spans.

**J12. Tell me next time.** Engineer.
Card ⋮ → `Create Alert` → New Alert, source `Mobile`, the query filled in. For the four rate cards it
is only the top half of the fraction (R14). A firing mobile alert links to **Mobile Traces** with its
query, never to this page.

**J13. Chart it my way.** Analyst. Chart ⋮ → `Explore` → Explore, source `Mobile`, the query filled
in, then `Generate Graph`.

**Links in**

| From | To |
|---|---|
| Sidebar, any page | `/mobile` with the current query string (so with that page's `service`) |
| Mobile Traces, a crash row's `crash_location` arrow | `/mobile?tab=crashes&service=…&crash_location=…` |

**Links out**

| From | To |
|---|---|
| Figure cards, charts, External's ⋮ | `/alerts/new`, `/explore` (the query travels in history state, not the URL) |
| External's ⋮ | a CSV |

Nothing links to Mobile Traces, `/apm/inspect`, Logs, Errors, a service page or an existing alert.

---

## 5. States

| State | What is shown |
|---|---|
| **Loading**, figures | An empty card with a small spinner |
| **Loading**, Devices, OS, Release Versions tables | A large spinner |
| **Loading**, Crashes | Titles read `-`; the table already says `No data` |
| **Loading**, Errors | `Total errors 0 errors`, and `No errors` |
| **Loading**, ANR | `No ANRs` |
| **Loading**, a crash or ANR page | `Loading…` in the card |
| **Loading**, first and last occurrence | `Loading…` in each cell |
| **Empty**, Overview | App launches `0`, the other seven `NA`; empty plots |
| **Empty**, Crashes | `Crash rate 0.00%`, `Crash-free users 100.00%`, `No data` with the illustration |
| **Empty**, Errors · ANR | `No errors` · `No ANRs` |
| **Empty**, Devices, Release Versions · OS | `No data` · `No OS version data` |
| **Empty**, External | One row with no name: `0`, `-`, `0` |
| **No crash sample in range** | `No crash sample found for this location in the selected time range.` The location, taken from the URL, is still shown as if it existed |
| **No ANR sample in range** | `No ANR sample found for this description in the selected time range.` |
| **No apps** | The Select Service card with no options |
| **Partial** | The last minute is incomplete and is drawn, so every chart ends in a dive |
| **Error**, Overview | Old figures stay, each with a red retry icon; charts the same. A toast per failed call: `Failed to fetch data: AxiosError: Network Error`, `Failed to fetch label values (service cube_apm_mobile_calls_total{env="UNSET"}): …`. They stack down the whole right side of the page |
| **Error**, Crashes | `0.00%`, `100.00%`, `No data` (R5) |
| **Error**, Devices, Release Versions | `No data` |
| **Error**, crash metadata | `-` |
| **Error**, filter popover | `Failed to fetch field names: …`, `Failed to fetch field values: …` (inferred) |
| **Validation** | The popover's primary button stays disabled; nothing else on the page is a form |
| **Permissions** | None on the page. The period-change setting is an admin's |

---

## 6. Defects and UX problems

### Wrong

- **R1. Response time charts read a billion seconds.** Devices, OS, and External with a filter: the
  axis runs `0 ns` to `1000000000 s`. The query divides nanoseconds by 10⁹ but returns both numbers,
  and the chart draws the undivided one. The legend counts the copies: `Showing 5 out of 14
  results` for 7 devices. With one device selected both lines show, the right one flat on zero.
- **R2. Every request path is a dead link.** External → a path → `tab=detail&endpoint=/v1/tokens`.
  No such tab: the title says Overview, no button is lit, and the eight figures are the whole app's,
  under a picker that says `/v1/tokens`.
- **R3. Three crash rates, three answers.** Same hour: Overview 3.02% (sessions), Crashes 3.67%
  (mean of 60 one-minute device ratios). Of 1,331 devices 65 crashed, so crash-free users were
  95.1%, not the 96.33% shown. Over 7 days all 2,000 devices crashed at least once: crash-free users
  were 0%, the Crashes tab says 95.50%, and Release Versions 1.20% to 84.30%. A mean of minute
  ratios cannot answer "how many users never crashed". A minute with no devices counts as 100%.
- **R4. Selecting a device or an OS blanks its error chart.** The page looks the series up under
  `device_model`; the series is named `device_label`. The chart goes empty with a 0–1 axis.
- **R5. A failed request reads as perfect health.** With the network cut, Crashes shows `Crash rate
  0.00%`, `Crash-free users 100.00%`, `No data`, and once the toasts go, nothing says otherwise. The
  same for an app with no data. Before the first answer Errors says `0 errors … No errors`.
- **R6. Mobile opens on a backend service.** From a service page the sidebar carries
  `service=notify-service` across; Mobile accepts it and shows `0`, `NA`, `NA` … instead of the
  chooser or the only app there is.
- **R9. An ANR's page follows you.** Open an ANR, press Overview, press ANR: the same ANR, not the
  list. Only `crash_location` is cleared on a tab change. Both survive a trip through the sidebar to
  Logs and back, and a change of app. In a detail, pressing its own lit tab does nothing.
- **R10. Filters are silently ignored.** `filters` stays in the URL on Overview, ANR, Devices, OS and
  Release Versions, where it neither applies nor shows. Requests: 0 of 21 on Overview carried it.
- **R11. A hidden filter empties a crash's page.** Filter Crashes to `Pixel 8`, open an iOS crash's
  link: `No crash sample found for this location in the selected time range.` The filter bar is not
  on the page, so the time range is blamed for what the filter did.
- **R12. Gaps are drawn as steady values.** Minutes with no crash or ANR are missing, not zero, and
  the line joins across them. `Errors Over Time` is a flat line at 1 for the whole hour; there were
  21 ANRs in 60 minutes. Installs and crashes too.
- **R13. An ANR sample can come from another app.** The query for the sample leaves `service` out.
  Invisible with one app (inferred).
- **R14. An alert from a rate card alerts on something else.** `Create Alert` and `Explore` on Crash
  rate pass `count_uniq(session_id)` of crashes, without the division: "above 3" means three
  sessions, not 3%.
- **R15. "Average Memory Used" is not the app's.** Only crash records carry memory, so it is that of
  about 70 phones at the moment they died. Nothing says so.
- **R18. Figures are means of minute means.** Avg session duration and interaction time average 60
  minute averages, so a quiet minute weighs as much as a busy one. Session length is badly skewed
  (median 114 s, mean 285 s); a mean alone misleads.
- **R20. Columns and titles name the wrong field.** `Group by errorType` groups by category, and
  `statusCode, networkError` holds the category. The real `errorType` (HTTPError or NetworkError) and
  `networkError` ("The request timed out.") are in every record and shown nowhere.

### Missing

- **R7. No way from a figure to the events behind it.** Not from a failed call, an endpoint, a crash,
  an ANR, a device or a version to Mobile Traces, whose index is the same; not to a trace, though
  every request has a `trace_id`; not to the backend service that answered. Errors rows do nothing.
- **R8. Scoping by release exists but cannot be found.** `&sv=4.6.7` scopes seven tabs correctly
  (crash rate 6.37% against 2.99%). No control sets it, and nothing shows it is set.
- **R16. A crash page cannot be triaged.** No count, no number of devices or users, no share of
  crashes, no release breakdown, no "new" or "regressed", though first seen, last seen and the
  version are all known. The `Occurrences` line has no occurrences.
- **R17. The Event Trail hides what matters.** A successful request shows only its category, twice
  (`payments` / `payments`); method, address, status and time are in the JSON. Screens and taps
  repeat their name. No gap to the crash is shown, though it was about 46 to 140 s in the samples read.
- **R22. One sample, unlabelled.** The latest crash stands for all of them: no "1 of 22", no
  previous or next, no session id. The page leaves out connection, country, memory, orientation and
  the agent's version, all in the record.
- **R23. Stack traces and thread dumps are walls of text.** App and system frames look alike, 40
  system frames bury the one that matters, iOS symbol names are dropped, and there is no copy. A
  dump does not lead with the blocked thread, or the one holding the lock.
- **R24. Selections are not in the URL.** A device, OS or version, the sort, the search and the Errors
  grouping are lost on reload and cannot be shared. External's selection is kept.
- **R25. No comparison and no thresholds.** The change figure is off by default; no figure is
  coloured or judged; the app's own standards (99% crash-free, say) have no place.
- **R26. Nothing on Overview opens anything.** Crash rate does not open Crashes, Requests does not
  open External.
- **R28. No platform split.** iOS and Android are different apps with different versions, crashes and
  ANRs (Android only), and no control separates them. Release Versions mixes both lines, so no
  version can pass about half; the ANR rate divides by iOS sessions that cannot have one, halving it.
- **R29. No country or connection type anywhere**, though every record has both.

### Confusing

- **R19. The Errors chart is unreadable.** Legend names of 90 characters leave about 20 px of plot.
- **R21. Units are missing or inconsistent.** Devices and OS print seconds bare (`0.57`, `0.27`)
  where External prints `425.26 ms`; counts read `6890` beside `6.89K` elsewhere; percentages have no
  `%` on their axes; sessions read `290.01 s`, not `4m 50s`; the time axis starts at `0 ns`.
- **R27. Internals on screen.** `Common: __name__=result` under every chart, `-` for a series' name,
  `"device_model":="Pixel 8"` as a filter, `requestDomain` as a heading, `Total errors 1,749 errors`.
- **R30. Three meanings of "error".** `Error rate` on Overview counts ANRs, `Errors Over Time` counts
  ANRs, the `Errors` tab counts failed requests, which Overview calls `HTTP error rate`. The two
  differ by four times (0.91% and 4.04%).
- **R31. The app has to be chosen every time**, even when there is one. With none, the card is blank:
  no word on installing an agent.
- **R32. No title for the page.** It is called Overview, or OS. `App launches` counts sessions with a
  summary; `User Adoption %` counts sessions.
- **R33. Default order hides the worst.** Devices sorts by mean response time, 0.57 to 0.54 across
  all seven: noise. Errors, crashes and versions have no order by severity.
- **R34. Tables behave four ways.** Release Versions, Devices and OS sort; External sorts; Crashes,
  Errors and ANR cannot. Two search languages, five placeholders, limits of 10, 50 and none.
- **R35. `+ Add` does not say what it adds**, and its field list is raw names from one stream, so a
  crash-only field chosen on Crashes empties External.
- **R36. Status `0` is unexplained.** It is a third of all failures: no answer at all.
- **R37. The last minute falls off a cliff.** The unfinished minute is drawn as if complete, so
  Requests drops to near zero and Crash rate jumped to 20% in one capture (few devices had reported
  yet (inferred)).
- **R38. Narrow windows break.** At 900 px the charts are cut off, without a scrollbar, and names
  break inside words.
- **R39. One request per crash** for its dates. Ten rows, ten requests; Show All sends the rest at once (inferred).
- **R40. A flood of toasts on failure.** One per failed query, naming metrics, over the time picker and
  refresh button the reader needs.
