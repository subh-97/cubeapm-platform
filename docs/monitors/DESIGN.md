# Monitors: design

> **Added since, not in this design:** locations, response time per location and scripted browser checks. Production has none of them, which is why this file leaves them out and says a check records only pass or fail; they were built later at the user's request and are ours, not the product's. `docs/decisions/monitors-page.md` has how they work and what the page says instead.

Status: final, ready to build. Read with `docs/monitors/reference/production.md` (what production does). R1–R26 in this file are that study's defects and J1–J12 its journeys; G1–G10 are the brief's binding decisions.

The parts of this section that touch shared files are built first, by one person, as the **foundation** all the new sections stand on. §7 says which those are; everything else belongs to this section's builder.

Where a number appears here it was computed by running a scratch prototype of `src/data/monitors.js` against the real modules, at several load times in three time zones. The monitors' own figures did not change with either; the one count that does is given as a range (§3.2). The prototype and the patched copy of `src/` were not kept. With the seeds, the alert binding and the Explore series of §5 patched in, the repo's whole existing test suite still passed, and the twelve files nearest the alerts change passed again with the wider history key of §5.5. That was before any screen was built.

## 1. The section in one paragraph

Monitors asks a set of addresses every 30 seconds whether they answer, and judges only the status code. The section answers, in this order: **is anything we watch failing right now** (named at the top, worst group first and already open); **what kind of failure is it** (Down: no answer. Unhealthy: an answer with the wrong code); **since when, and how often** (a strip, uptime and incidents over the range, plus fixed 24-hour and 7-day figures); **was anyone told** (the alert button on every monitor says whether a rule watches it and whether that rule is paused); and **where do I look next** (the service behind the address, its failing traces, its errors). It never says why a check failed, because a check does not record why.

## 2. Decisions

**D1. The failure comes first, by name.** Production sorts groups A to Z, folded, with plain white counts. We list the groups worst first, so the failing monitor is the first row, with its state, how long it has failed and whether a rule watches it. (A quiet nudge over the list said the same by name; removed on review, 2026-12-29, the user's decision.) A group opens on arrival when one of its monitors is failing now or failed inside the range. *Fixes R1, R2, R4 (a search opens every group it keeps), R26 (refresh keeps the list and the open groups). Cost: the order of groups can change between visits; the group name is always there to search.*

**D2. The list carries the figures.** Each monitor row has its state and for how long, a strip over the range, uptime, last check and last incident. Each group row has its own uptime (the up minutes of all its monitors over their checked minutes). Production's fold-out under a row is gone: the method and the codes that count as up are in the hover text and the accessible description of the row's URL line, and the headers are on the monitor's page. *Fixes R3, and J4's "no total per group". Cost: a wide table; below about 1,150px of room it scrolls sideways inside its panel.*

**D3. Down and Unhealthy are defined on screen and both count.** An **incident is an unbroken run of failed checks, of either kind**; a run holding both is shown as Down. Every total splits the two: "1 incident, 21m unhealthy". Production counts only `down`, so Cloudflare reads 0.00% beside "0 incidents, 0 seconds down". *Fixes R6, R7, R8. Cost: our incident count can be higher than production's for the same monitor. The definition sits in an info tip on Incidents.*

**D4. Uptime divides by the minutes that were checked.** Minutes when a monitor was paused or did not exist yet are left out, and the page says how many. Paused is a state of its own, shown in grey. A monitor with no checked minute reads "—", never 0.00%. 100% is printed only when nothing failed: everything else is cut, not rounded, to two decimals. *Fixes R12, R13. Cost: the figure differs from production's for a monitor paused during the range.*

**D5. State is always now; the range covers the strip, uptime and incidents.** When the range ends before now, the panel says so in words. The order of the list still answers "what failed then", because monitors that failed inside the range rank above those that did not, and their group is open. *Fixes R15, R16; keeps J11. Cost: production's list read states at the end of the range; ours shows that in the strip instead.*

**D6. An incident is shown whole.** Its start, end and duration are the real ones even when the range cuts it, with "5m of it in this range" under the duration when that differs. The totals count only the part inside the range. *Fixes R14.*

**D7. One strip component, and a short failure stays visible.** The strip is Home's health strip, now the shared `HealthStrip`. A block that failed for part of its time is drawn green with a status-coloured cap from the top, the cap as tall as the failing share but never less than a third of the block. A block that failed throughout is solid. Production fills in proportion, so 78 bad minutes in a week looked solid green. *Fixes R17. Cost: a one-minute dip in an 8-hour block looks bigger than it was; its hover text gives the minutes.*

**D8. Figures are in primary text; only the state carries colour.** No target exists, so 99.99% is not red. Comparison with the previous period stands beside each figure. *Fixes R18.*

**D9. The Active Monitors chart is replaced by the strips.** Lines overlapping at 1 say less than one strip per monitor. The chart's way on is kept: an **Explore** button opens `max(cube_synthetic_monitor) by (group, name)`. *Fixes R20. Cost: no single picture of all monitors on one time axis, though the strips share one and stand in one column.*

**D10. The alert button says whether anyone will be told.** With no rule it reads "Create alert" and opens the editor filled in. With rules it reads "1 rule", "1 rule, paused", "1 firing" and opens a menu of them, each with the state chip the Alerts pages draw. The monitor page adds a sentence when no active rule watches it. Because that sentence is a claim, every way a rule can watch a monitor counts: by id, by name, by group, or by a pattern over several (production sees only a single id). *Fixes R24, J7, J8.*

**D11. The monitor hands off to what the services recorded.** When an address belongs to a service CubeAPM traces, the page offers that service, its failing traces around the start of the failure, and its errors, and says in words that a check records only pass or fail. For an address it does not trace, it says so. *Fixes R10 as far as honesty allows, and R11 in the other direction: a rule made for a monitor offers "Open monitor" first.*

**D12. The form says what is wrong.** The address must be an http or https URL, the pattern must compile and must match at least one real status code, and header rows must be complete and unique. Under the pattern the form lists which common codes it accepts. Header values are masked on every screen. An unknown id shows "Monitor not found", never an empty form. After saving, the reader lands on the monitor. *Fixes R21, R22, R23.*

**D13. Every action has a word and can be taken back.** The page header has labelled buttons. A list row has the alert button and one ⋮ menu (Pause or Resume, Edit, Clone, Delete). Pause and Resume raise a message with Undo; Delete asks first, names the rules it leaves behind, and can also be undone. *Fixes R25. Cost: pausing from the list is two clicks instead of one.*

**D14. One state function, whole minutes.** `src/data/monitors.js` decides the state of a monitor at an instant, and the list, the monitor page, the alert rules and Explore all read it. Every failure starts and ends on a whole minute counted back from the current minute, so both checks of a minute agree, a rule that evaluates each minute sees exactly what the page shows, and figures do not depend on the second the page was loaded. Edits and pauses apply from now on and never rewrite history; the store does that, so no form can forget it.

## 3. Screens

Shared words (from `STATE_META`, §5.4), used in chips, hover text and the legend. A chip is the alerts chip (`.alr-chip`), as every state chip in the new sections is:

| State | Chip | Meaning, as written on screen | Tone |
|---|---|---|---|
| up | Up | It answered, with a status code the monitor accepts. | healthy (quiet) |
| unhealthy | Unhealthy | It answered, but with a status code the monitor does not accept. | warning (loud) |
| down | Down | It did not answer. | critical (loud) |
| paused | Paused | It is not being checked. | neutral (quiet) |
| unknown | Not checked | No check ran. | neutral (quiet) |

Formats, the same in every new section: uptime `65.00%`, `100%`, `—`. Elapsed time through `formatElapsed` ("21m", "2h 5m", "3d 1h"; under a minute "7s"). Clock times month first through `whenText` (§5.4): "09:20" today, "Dec 27, 06:21" otherwise. Hover text on any time gives the second: "Dec 27, 06:21:00". Links to another page say "Open …". Sentence case, no em dashes in a sentence.

The page bar's order is `PageBar`'s (the page's own actions, auto-refresh, refresh, time range); the sketches do not change it.

### 3.1 The list, `/synthetic`

```
┌─ card ────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CubeAPM / Monitors                              Updated just now  [Auto Off v] [↻] [◷ Last 1 hour v]      │
│                                                                                                           │
│ ┌ panel ────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ Monitors   1 unhealthy, 8 up, 1 paused · checked every 30s                    [Explore] [+ New monitor]│ │
│ │ [ Search monitor, group, url or state ( eg. state:down AND group:abc ) ______________________________ ]│ │
│ │ MONITOR                       STATE (i)          LAST 1 HOUR               UPTIME  LAST    LAST    ALERTS│ │
│ │                                                                                   CHECK   INCIDENT      │ │
│ │ v Cubedemo Shop  5 monitors   1 unhealthy                                  91.25%                       │ │
│ │ │ Payment API health          [Unhealthy] 21m   ||||||||||||||||||||▮▮▮▮▮  65.00%  7s ago  Ongoing, [Create alert] ⋮│
│ │ │ payment.cubedemo.com/act…                                                100% before     21m          │ │
│ │ │ Order API health            [Up] 90d+         ||||||||||||||||||||||||| 100%     7s ago  None in 7 days [Create alert] ⋮│
│ │ │ Search API health           [Up] 90d+         …                                                       │ │
│ │ │ Storefront                  [Up] 90d+         …                                                       │ │
│ │ │ Admin console               [Paused] 3d 1h    ·························  —       3d 1h ago None in 7 days     ⋮│
│ │ v External Deps  2 monitors   All up                                       99.16%                       │ │
│ │ │ Cloudflare                  [Up] 33m          ||||||||||▀||||||||||||||  98.33%  7s ago  33m ago, for 1m [1 rule, paused v] ⋮│
│ │ │ GitHub Status               [Up] 90d+         …                                                       │ │
│ │ > CubeAPM Public  3 monitors  All up                                       100%                         │ │
│ │ ▮ Up  ▮ Unhealthy: answered with the wrong status code  ▮ Down: no answer  ▮ Not checked                │ │
│ └───────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Page bar.** Crumbs `CubeAPM / Monitors`; `UpdatedAgo`, auto-refresh, refresh and the range, wired as in `AlertsView` (`alerts.refresh`, local `autoRefresh`).

**Panel head.** Left: `Monitors`, hint `{counts} · checked every 30s`; counts list only non-zero states, worst first. When the range ends before now a second hint line: `State is as of now. The strip, uptime and incidents cover {range label}.` Right: `Explore` (title `Open every monitor's result in Explore`) and the primary `New monitor`.

**Columns** (`SortableTable` in `tree` mode; groups are the roots):

| Column | Align | Monitor row | Group row | Sort key |
|---|---|---|---|---|
| Monitor | left | Name (link), URL without its scheme under it in small mono, cut when long. The URL line's hover text is the request and what counts as up, `GET https://payment.cubedemo.com/actuator/health, up on 200`, and the same words follow it as `sr-only` text | Name in 600 and `5 monitors` in muted | `name` |
| State, with info tip | left | Chip and how long: `21m`, `90d+` when older than the history | `1 down`, `1 unhealthy` chips; else muted `All up`, or `3 up, 2 paused` when some are not being checked; `Paused` when all are | `rank` |
| {range label}; `Selected range` for an absolute one | left, 220px | Strip, 18px tall | empty | not sortable |
| Uptime | right | `65.00%`; second line `100% before` only when the previous period differs. Hover: `39 of 60 minutes up in Last 1 hour. 100% in the previous hour.` | the group's | `uptimePct` |
| Last check | right | `7s ago`; paused: when it last ran | empty | `lastCheck` |
| Last incident | right | `Ongoing, 21m` / `33m ago, for 1m` / `None in 7 days` | empty | `lastIncidentAt` |
| Alerts | left | §3.4 | empty | not sortable |
| (no label; `sr-only` "Actions") | right | ⋮ | empty | not sortable |

"Up on" writes the pattern as the codes it accepts (`codesText`, §5.6): `200` is `up on 200`, `2..` is `up on 200-299`, `200|503` is `up on 200, 503`. A pattern that needs more than three ranges is printed as it is.

The State info tip: `Up: it answered, with a status code the monitor accepts. Unhealthy: it answered, but with another code. Down: it did not answer. Paused: it is not being checked.`

**Default order.** Monitors: down, unhealthy, up, not checked, paused; within a state, more failed minutes in the range first; then by name. Groups: by their worst monitor under the same rule, then name. A header click orders the groups and the monitors inside each (`SortableTable`'s `sortChildren`); by last check or last incident, which a group does not show, the groups keep their order and only the monitors move. The clicked sort is not in the URL: it orders a handful of groups, and a shared link should open on what is failing.

**Open groups.** On arrival: every group with a monitor failing now or with a failed minute in the range; the first group if there is none; the group of `monitor_id` always. A group the reader opens or folds keeps that choice while the page is mounted, across refreshes and range changes. A search opens every group it keeps.

**Search.** Fields `monitor` (name), `group`, `url`, `state`. Plain words read the first three only (`state` has `free: false`), so `up` does not match "Default Group" as a state, while `state:down` works. A group row stays while any of its monitors matches; its figures are then those of the monitors kept. Under the field: `2 of 10 monitors`. A whole address, scheme and trailing slash included, is one word and finds its monitor.

**Clicks.**

| On | Does |
|---|---|
| Group row, or its chevron | Opens or folds the group |
| Monitor name, or anywhere else on its row | Opens `/synthetic/:id` (push). The name is a real link, so a modified click opens a tab |
| Alerts, ⋮ | Their own menus; the row does not open |
| Strip block | Nothing (hover text only), and no crosshair; the drag lives on the monitor page |
| Explore | Explore with the query in D9 |
| New monitor, or `n` | `/synthetic/new` |
| `/` | Focuses the search |

**Strip hover text.** `09:19 to 09:21: 1 of 2 minutes unhealthy`, `09:19 to 09:21: up`, `… not checked`; a block on another day dates both ends (`Dec 27, 05:41 to Dec 27, 07:41`). The strip itself is one `role="img"` with `{name}, {range}: 39 of 60 minutes up, 21 unhealthy`.

**States.**
- *Loading (first visit, while the code loads):* the skeleton of §6 announced as `Loading Monitors`, no spinner. Data is computed on arrival, nothing waits for a click.
- *No monitors:* icon `Bot`, `No monitors yet`, `A monitor requests one address every 30 seconds and says whether it answered with the status code you expect.`, button `New monitor`.
- *No match:* the table's empty row, `No monitor matches “{q}”.`, and ` Try state:unhealthy.` when the word typed is a state some monitor is in; the column headers stay.
- *Refresh failed:* `StaleLine` above the panel, as on Alerts. The mock never sets it.

### 3.2 The monitor page, `/synthetic/:id`

```
│ CubeAPM / Monitors / Payment API health            Updated just now  [Auto Off v] [↻] [◷ Last 1 hour v]   │
│                                                                                                           │
│ [Unhealthy] Payment API health                [Create alert] [Pause] [Edit] [Actions v]                   │
│ GET https://payment.cubedemo.com/actuator/health ↗ · Cubedemo Shop                                        │
│ No alert rule watches this monitor, so nobody is told when it fails.                                      │
│ ┌ banner ───────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ ● Unhealthy for 21m. It answers, but with a status code that does not match 200. A check records only │ │
│ │   pass or fail; payment-service answers at this address, and what it recorded is one click away.      │ │
│ │   [Open payment-service] [Failing traces] [Errors] [Open in Explore]                                  │ │
│ └───────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ ┌ Current status ────┐ ┌ Last check ─────────┐ ┌ Last 24 hours ──────────┐ ┌ Last 7 days ───────────┐   │
│ │ Unhealthy          │ │ 7s ago              │ │ 98.54 %                 │ │ 99.79 %                │   │
│ │ for 21m, since 09:20│ │ Checked every 30s  │ │ 1 incident, 21m unhealthy│ │ 1 incident, 21m unheal…│   │
│ └────────────────────┘ └─────────────────────┘ └─────────────────────────┘ └────────────────────────┘   │
│ ┌ Checks  Last 1 hour · drag across to focus that span ──────── 65.00% uptime · 100% in the previous hour ┐│
│ │ |||||||||||||||||||||||||||||||||||||||||||||||||▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮                            ││
│ │ 08:41                                     09:11                                               09:41     ││
│ │ 1 incident, 21m unhealthy              ▮ Up ▮ Unhealthy ▮ Down ▮ Not checked                             ││
│ └───────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ ┌ Incidents (i)  Last 1 hour ────────────────────────────────────────┐ ┌ Monitor details ───────────────┐ │
│ │ STATUS       STARTED        RESOLVED        DURATION               │ │ Group          Cubedemo Shop   │ │
│ │ [Unhealthy]  09:20          Ongoing              21m               │ │ Request        GET https://… ↗ │ │
│ └────────────────────────────────────────────────────────────────────┘ │ Success codes  200             │ │
│                                                                         │ Answered by    payment-service │ │
│                                                                         └────────────────────────────────┘ │
```

**Head.** `.alr-head` markup and classes. Buttons: the alert button (§3.4), `Pause` (title `Stop checking this address until it is resumed`) or `Resume` (`Check this address again`), `Edit`, and `Actions` with `Clone`, `Copy link`, a divider, `Delete…`. The URL is a link that opens a new tab, `rel="noreferrer"`, title `Open this address in a new tab`. The note line, only when it applies:
- no rule: `No alert rule watches this monitor, so nobody is told when it fails.`
- only paused rules: `Its alert rule is paused, so nobody is told when it fails.` (`Its alert rules are paused, …` for several)

**Banner** (`RuleBanner`), only while failing now; otherwise the same buttons as a plain row.
- `lead`: `Unhealthy for 21m.` / `Down for 21m.`
- `reading`: unhealthy `It answers, but with a status code that does not match {pattern}.`; down `It does not answer.`
- `cause`: `A check records only pass or fail; {service} answers at this address, and what it recorded is one click away.` With no known service: `A check records only pass or fail, and no service CubeAPM traces answers at this address.`
- `severity`: `critical` for down, else warning.

**Ways out** (`monitorHandoffs`, §5.4):

| Address belongs to | Failing now | Not failing |
|---|---|---|
| a traced service | `Open payment-service` (its Errors tab), `Failing traces`, `Errors`, `Open in Explore` | `Open payment-service` (Overview), `Open in Explore` |
| a Browser app (`shop.`, `admin.`) | `Open cubedemo-web in Browser`, `Open in Explore` | the same |
| anything else | `Open in Explore` | the same |

`Failing traces` moves the range to five minutes either side of when the failure began and names the exceptions recorded then, as an alert rule's own button does, so it lands on rows (5 to 7 spans, by the hour of the load). `Open in Explore` sends `max(cube_synthetic_monitor{id="20"})`. `Open payment-service` never names an endpoint in the service page's address: a health address is not one of the service's endpoints (`src/data/endpoints.js`), and its Errors tab covers the whole service.

**Cards** (`KpiCardRow`, no ⋮). Only Current status takes a severity border, `statusForMonitor(state)`; the other three pass `neutral` (D8).

| Card | Figure | Line under it |
|---|---|---|
| Current status | the state's word | `for 21m, since 09:20`; `for over 90 days` |
| Last check | `7s ago` | `Checked every 30s`; paused: `Paused since Dec 25, 08:06` |
| Last 24 hours | `98.54` `%` | `1 incident, 21m unhealthy`; else `No incidents`. Hover adds `100% in the 24 hours before` and unchecked time |
| Last 7 days | `99.79` `%` | the same over 7 days |

The totals phrase (`failText`): `{n} incident(s)` then the non-zero parts, `20m down`, `21m unhealthy`, joined by commas. When part of the span was not checked: `· 3d 1h not checked` is added and the hover says `Time that was not checked is left out of uptime.`

**Checks panel.** The strip at 24px, draggable: a drag sets the page's range (never under 5 minutes, `MIN_FOCUS_MS`, and never past now), as on Home. The drag is a mouse shortcut; the range picker does the same from the keyboard. Three clock labels below. Then the totals phrase and the legend.

**Incidents**, newest first, `SortableTable`:

| Column | Format |
|---|---|
| Status, left | chip: Down when any minute was down, else Unhealthy |
| Started, left | `09:20`, `Dec 27, 06:21` |
| Resolved, left | the end; `Ongoing`; `Paused Dec 25, 08:06` when a pause cut it short |
| Duration, right | `21m`; second line `10m of it in this range` when the range cuts it |

Info tip: `An incident is an unbroken run of failed checks, whether the address did not answer or answered with the wrong status code. A run with both is shown as Down.` Rows do nothing on click, as in production. Empty: `No incidents in this range.`, or `Nothing was checked in this range.`

**Monitor details** (`.alr-dl` list, 300px, to the right; under Incidents below 1,100px): Group; Request; Success codes, in mono; Headers, one `name` per line followed by `••••••••` and an `sr-only` "value hidden", only when there are any; Answered by: a link to the service or Browser app, or `Not something CubeAPM traces`.

**Clicks on actions.** Pause: chip becomes Paused at once, message `Paused {name}. Nothing is checked until you resume it.` with Undo; when an active rule watches this monitor alone, `Its alert rule cannot fire until then.` is added. Resume: `Resumed {name}.` with Undo. Clone: `/synthetic/new?clone=20`. Copy link: `Link copied.` Delete: §3.5.

**Not found** (unknown or non-numeric id): crumbs, then `Monitor not found`, `There is no monitor {id}. It may have been deleted.`, `Back to Monitors`.

**A monitor made a moment ago:** its first check has just run, so the chip and Last check are real, and every figure counts the minute it ran in: a monitor that does not answer reads `0.00%`, `1 incident, 1m down · 23h 59m not checked`, with the last block of its strip red and the incident listed as ongoing. One just resumed is read the same way when the range holds nothing else that was checked.

### 3.3 The form, `/synthetic/new`, `/synthetic/:id/edit`

```
│ CubeAPM / Monitors / New monitor                                                                          │
│ New monitor                                                                                               │
│ The address is requested with GET every 30 seconds and judged on its status code.                         │
│ ┌ panel, max 760px ─────────────────────────────────────────────────────────┐                             │
│ │ Name            [ Checkout page______________________________ ]           │                             │
│ │ Group           [ Default Group______________________________ ]           │                             │
│ │                 Monitors in one group are listed together. Pick a group or type a new name.             │
│ │ Address         [ https://shop.example.com/health____________ ]           │                             │
│ │ Headers         [ name ] [ ••••••••      ] [Show] [Remove]   [+ Add header]                              │
│ │ Success codes   [ 2..___________ ]                                        │                             │
│ │                 A regular expression for the whole status code, such as 2.. or 200|201.                 │
│ │                 Accepts 200, 201, 204. Any other answer reads Unhealthy.  │                             │
│ │                                              [Cancel] [Create monitor]    │                             │
│ └───────────────────────────────────────────────────────────────────────────┘                             │
```

Titles: `New monitor`, `Edit {name}`, `Clone {name}`. Crumb for edit: `CubeAPM / Monitors / {name} / Edit`. No range or refresh in the bar (`showTime={false}`).

**Defaults.** Name empty; Group `Default Group`; Address empty; no headers; Success codes `2..`. Clone copies everything but the state, named `Copy of {name}`. The method is always GET and is carried unchanged on edit.

**Accepts line.** Computed over 200, 201, 204, 301, 302, 304, 400, 401, 403, 404, 429, 500, 502, 503, 504. More than six accepted: the first six and `and {n} more common codes`. None of those, but some other code: `Accepts no common status code.`

**Problems** (under their field, `aria-describedby`; shown for a field once it has been left with something in it, and for all after the first Save press):

| Field | When | Message |
|---|---|---|
| Name | empty | `Give the monitor a name.` |
| Address | empty | `Enter the address to check.` |
| | not http(s), or no host | `Enter a full address starting with http:// or https://.` |
| Success codes | empty | `Enter the status codes that count as up, for example "2.." or "200".` |
| | does not compile | `This is not a valid regular expression.` |
| | matches nothing from 100 to 599 | `No status code matches this, so the monitor could never be up.` |
| Header row | value without a name | `Name this header, or remove the row.` |
| | name without a value | `Give this header a value, or remove the row.` |
| | illegal characters | `Use only plain letters, digits and marks like "-", "_" and "." in a header name.` |
| | repeated name, ignoring case | `This header is already in the list.` |

An empty Group saves as `Default Group`. A row with neither name nor value is ignored. Save stays pressable; with problems it moves focus to the first one. Header values are `type="password"`, `autocomplete="off"`, with `Show`/`Hide`.

**Save.** Create goes to the new monitor's page (replace) with `Created {name}.`; edit returns to its page (back, when the form was opened from it; replace otherwise) with `Saved {name}.` and Undo. When the address or the pattern changed, the message adds `Checks from now on use the new settings.` **Cancel** goes back in the history to where the form was opened from: the monitor, or the list. Leaving with changes asks `Discard changes to this monitor?`, `Nothing you changed here has been saved. Leaving now loses it.`, `Keep editing` / `Discard changes`. Unknown id on edit: the not-found state of §3.2, on arrival only. A form whose monitor is deleted meanwhile stays, and Save says `{name} was not saved. It has been deleted.`

### 3.4 The alert button

| Rules watching | Shows | Does |
|---|---|---|
| none | `Create alert` (BellPlus) | Opens `/alerts/new`, filled in |
| all paused | `1 rule, paused` (BellOff) | Menu |
| any firing | `1 firing` (BellRing) | Menu |
| any pending | `1 pending` (Bell) | Menu |
| otherwise | `1 rule` (Bell) | Menu |

Which rules: a row's `rules` (§5.4), every rule that reads this monitor's series, by id, name, group or pattern. A rule over several monitors counts as firing or pending here only when the alert is about this one (its labels say which), so Storefront does not read `1 firing` because Payment API health failed.

Accessible name: `Alert rules for {name}: 1 rule, paused`. Menu: one item per rule, worst first, the rule's name and beside it `AlertStateChip` with the rule's own state, so the words and colours are the Alerts pages': Firing, Pending, Normal, No data, Rule error, Paused. The item's accessible name is `{rule name}, {state}`; it opens `/alerts/:id`. Then a divider; `Create alert`; `All monitor rules` (`/alerts?tag.kind=synthetic`).

The editor opens with the Advanced query of production's §1.6, condition `== 0` as critical, fire after 2 minutes, name `Synthetic down - {name}`, the monitor's group, tag `kind: synthetic`, and the description `Fires when {name} does not answer, or answers with a status code that does not match {pattern}.` (R9). Only a receiver is left to choose.

### 3.5 Delete dialog

Title `Delete monitor`. `**Docs** stops being checked and leaves the list.` When rules watch it and nothing else: `1 alert rule watches it and will stay, with no data to read:` then their names, each a link. A rule that reads other monitors too is listed apart: `1 alert rule also watches other monitors and will go on without this one:`. Buttons `Cancel` (focused) and `Delete monitor`. Afterwards: the list (replace, when deleted from its page) and `Deleted {name}.` with Undo, which brings it back with its history and id.

## 4. URL

| Path | View name | Page |
|---|---|---|
| `/synthetic` | `monitors` | list |
| `/synthetic/new` | `monitorEditor`, `monitorId: null` | new, clone |
| `/synthetic/:id` | `monitor` | monitor |
| `/synthetic/:id/edit` | `monitorEditor` | edit |

| Key | Where | Meaning | Default | Written |
|---|---|---|---|---|
| `monitor_id` | list | production's: opens that monitor's group, marks its row and scrolls to it | none | kept while present; dropped (replace) when a search is typed |
| `q` | list | **new**: the search | empty | replace |
| `clone` | `/synthetic/new` | **new**: the id to copy, so a reload keeps the form | none | by Clone (push) |
| `time` | all | production's; taken once, on arrival | none | never written |

Order when written: `monitor_id`, `q`. Every other key (`account`, `refresh`, `service`, `view`, …) is read past and removed by the page's one canonicalising replace, guarded by path as in `BrowserView`. `/synthetic/` with nothing after it is the list. App owns the paths, these pages own their query strings. An absolute `time` (`<ISO>~<ISO>`) is taken as a preset is. Opening a page pushes; a save, a cancel or a delete goes back to the page behind when that is the one it leads to, and replaces otherwise. Which groups are open and the sort stay in component state.

## 5. Data

### 5.1 `src/data/monitors.js`

One file, built in two goes. **F** marks what the foundation lands, because the alert rules, Explore and the store read it; this section's builder adds the rest to the same file. It imports `timeWindow`, `services`, `utils/status` and `utils/timeRange`, none of which imports alerts or Explore, so `alerts.js`, `metricsStore.js` and the store can all import it without a cycle.

```js
export const CHECK_SEC = 30                                                                        // F
export const MONITORS_NOW            // F: the current minute, floor(BASE_TIME / 60 s) * 60, unix seconds
export const MONITORS                // F: the seed, below
export function monitorRuns(monitor) // F: [{ state, start, end }], contiguous, oldest first, from 90 days back
                                     // to MONITORS_NOW + 60 (the current minute's check has run)
export function monitorStateAt(monitor, tSec)  // F: 'up'|'unhealthy'|'down'|'paused'|'unknown'
export const upSample    = (monitor, tSec) => 1 | 0 | null   // F: null is no sample (paused, not yet created, future)
export const errorSample = (monitor, tSec) => 1 | 0 | null   // F: 1 only for down
export const liveMonitors = () => list         // F: what Explore reads; the seed until the store publishes
export function setLiveMonitors(list)          // F
export function monitorIdOfQuery(query)        // F: the id a query names on either metric, when it names exactly one; else null
export function pausedMonitor(m, t), resumedMonitor(m, t), revisedMonitor(before, after, t)  // F: used by the store's actions

export function monitorNow(monitor)  // { state, since, open: true when it began before the history, lastCheck }
export function checkSpan(range)     // { from, to, minutes, endsNow, beforeFrom }, whole minutes
export function spanBefore(span)     // the same length, from beforeFrom: just before it, or for Today from yesterday's midnight
export function spanFor(monitor, span) // the span, or the same length ending with the minute in progress when the monitor was made, resumed or edited in it
export function monitorFigures(monitor, from, to)
  // { minutes, up, down, unhealthy, unchecked, checked, uptimePct: number|null, incidents }
export function monitorIncidents(monitor, from, to)
  // newest first: [{ state, start, end: sec|null, ongoing, endedBy: null|'up'|'paused', down, unhealthy, inRange }]
export function stripBlocks(monitor, from, to) // { blockMin, blocks: [{ from, to, state, bad: 0..1, ...figures }] }
export function lastIncident(monitor)          // the newest within 7 days, or null
```

**Record.** Production's, plus three optional fields of ours: `created_at` (seconds; absent on a seed, which has always existed), `pauses: [{ from, to|null }]`, and `versions: [{ until, url, success_codes_regex }]`, the earlier definitions, oldest first. A minute is judged by the definition in force then. `revisedMonitor` appends to `versions` only when the URL or the pattern changed.

**Judging.** `answerAt(url, t)` gives a code or null from a table keyed by host: 200, except for the stretches below. `null` is down; `^(?:pattern)$` matching the code is up; anything else is unhealthy. The code is an internal of the mock and must never reach a screen: production does not record it (G1). A `.invalid` host never answers, which is what that reserved name means, so a tester can see Down.

`monitorRuns` cuts time at every boundary (answers, versions, pauses, creation), judges each piece once and joins equal neighbours. Memoise by monitor object in a `WeakMap`; `monitorStateAt` bisects the runs, because a rule reads 11,520 instants. In the prototype a week of figures and incidents for all ten monitors took about 8 ms.

**`checkSpan`.** `resolveRange(range, BASE_TIME)`'s raw start and end, the start floored and the end raised to a whole minute, the end never past `MONITORS_NOW`, at least one minute long. So Last 1 hour is exactly 60 minutes, 24 hours 1,440, 7 days 10,080, whatever the load second. (`resolveWindow` floors its start to the chart step, which would make the 24-hour range 1,451 minutes and disagree with the Last 24 hours card.)

**`stripBlocks`.** Block length is the first of 1, 2, 5, 10, 15, 30, 60, 120, 180, 480, 720, 1,440, 2,880, 4,320, 10,080 minutes that gives 30 blocks or fewer: 2 minutes at 1 hour, 1 hour at 24, 2 hours at 2 days, 8 hours at 7 days, production's own widths. Blocks start at the span's start; the last may be short. A block's state is its worst; `bad` is failed over checked minutes.

### 5.2 Seeds

`MONITORS` moves here from `alerts.js`; the five existing records keep their ids, names, URLs and order. Five are added.

| Id | Group | Name | URL | Codes | Shape |
|---|---|---|---|---|---|
| 15 | CubeAPM Public | Docs | https://docs.cubeapm.com | `200` | steady; rule 426 stays Normal |
| 14 | CubeAPM Public | Marketing Site | https://cubeapm.com | `200` | one 20-minute outage, no answer, from 27h 20m to 27h ago; its rule 427 is paused |
| 16 | CubeAPM Public | Playground | https://playground.cubeapm.com | `200` | steady |
| 18 | External Deps | Cloudflare | https://www.cloudflare.com | `2..` | flapping |
| 19 | External Deps | GitHub Status | https://www.githubstatus.com | `2..` | steady |
| 20 | Cubedemo Shop | Payment API health | https://payment.cubedemo.com/actuator/health | `200` | failing now, **no rule** |
| 21 | Cubedemo Shop | Order API health | https://order.cubedemo.com/actuator/health | `200` | steady; header `X-Monitor-Key: cubedemo-monitor` |
| 22 | Cubedemo Shop | Search API health | https://search.cubedemo.com/health | `200` | steady |
| 23 | Cubedemo Shop | Storefront | https://shop.cubedemo.com | `2..` | steady |
| 24 | Cubedemo Shop | Admin console | https://admin.cubedemo.com/login | `200` | PAUSED since 3 days 1h 35m ago |

- **20 derives from the incident.** Spring's health endpoint answers 503 while the Redis pool cannot hand out a connection. It fails in every minute `k` minutes back where `statusForErrorRate(valueAtWeight(serviceProfile('payment-service').err, incidentWeight(k)))` is critical: k = 0 to 21. So it began 21 minutes ago, one minute into the incident. A monitor on `GET /v1/payments/:id` would fail only a few checks in a hundred; the health endpoint is what a shop would watch.
- **21 stays up.** order-service peaks at about 1.4% errors, a warning, not an outage.
- **18's dips** are one minute each. Walking back from 34 minutes ago, each gap is `min(602, max(2, round(-ln(1 - noiseAt(21018, i)) * 129)))` minutes; the dip has no answer when `noiseAt(21019, i) < 0.04`, else a wrong code. That gives 88 in 7 days, gaps 4 to 461 minutes, median 75 (production's flapping monitor: 78, 2 to 602, 79).
- Seed block 21000–21999 belongs to monitors.
- **No rule is seeded.** `RulesTab.test.js` pins which rule is 20th in the list, and Create alert must be a real journey.

### 5.3 Figures to expect

Last 1 hour (60 minutes; strip 30 blocks of 2 minutes):

| Monitor | State | Up / checked | Uptime | Previous hour | Incidents | Strip |
|---|---|---|---|---|---|---|
| Payment API health | unhealthy, 21m | 39 / 60 | 65.00% | 100% | 1, 21m unhealthy | blocks 20–30 bad; the 20th half, the rest whole |
| Cloudflare | up, 33m | 59 / 60 | 98.33% | 98.33% | 1, 1m unhealthy | block 14 half bad |
| Admin console | paused | 0 / 0 | — | — | 0; 60m not checked | grey |
| the other seven | up, 90d+ | 60 / 60 | 100% | 100% | 0 | clean |

Groups: Cubedemo Shop 219/240 = **91.25%**; External Deps 119/120 = **99.16%**; CubeAPM Public 180/180 = **100%**.

Wider:

| Monitor | 6 hours | 24 hours | 2 days | 7 days |
|---|---|---|---|---|
| Payment API health | 94.16% | 98.54% | 99.27% | 99.79% |
| Cloudflare | 98.88%, 4 incidents | 99.23%, 11 | 99.13%, 25 | 99.12%, 88 (83m unhealthy, 5m down) |
| Marketing Site | 100% | 100% (98.61% the day before) | 99.30%, 20m down | 99.80%, 20m down |
| Admin console | — | — | — | 100% of 5,665 checked minutes; 3d 1h not checked |

Group uptime at 7 days: Shop 99.95%, External 99.56%, Public 99.93%.

**Rules on a monitor.** Evaluated over the prototype, a rule for "0 for 2 minutes" on monitor 20 (a rule on the error metric asks for 1):

| The rule reads | Series | Now | Monitor 20 made to accept `200\|503` now | Monitor 20 paused 5 minutes ago | Monitor 20 deleted |
|---|---|---|---|---|---|
| `cube_synthetic_monitor{id="20"}`, what Create alert makes | 1 | firing for 19m | Normal | Normal; its history keeps the firing until 5m ago | No data |
| `cube_synthetic_monitor{group="Cubedemo Shop"}` by name | 5 | firing for 19m | Normal | the same | Normal, 4 series |
| `cube_synthetic_monitor_error{id="20"}` | 1 | Normal: it answers | Normal | Normal | No data |

With its address changed to a `.invalid` one 5 minutes ago, the third fires for the last 3 minutes. So an edit, a pause or a deletion has to reach every rule that reads these metrics in any form, not only the ones that name an id (§5.5).

Create alert's own rule previews, over the last hour, as pending 21 minutes ago and firing for the last 19 (1 incident, 1,140 s). A rule on Cloudflare never fires: no dip lasts 2 minutes. Marketing Site's, had it been active, would have fired for 18 minutes. Rule 426 is Normal now and in all eight days.

### 5.4 `src/utils/monitors/model.js` (new, pure)

```js
STATE_META                                  // words of §3; STATE_RANK, their order, stays in the file
MONITOR_FIELDS                              // [{name:'monitor',key:'name'},{name:'group',key:'group_name'},{name:'url',key:'url',address:true},{name:'state',key:'stateWord',free:false}]
monitorRows(monitors, rules, span)          // row = monitor + { stateWord, rank, since, figures, before, strip, lastCheck, lastIncident, rules, uptimePct, lastIncidentAt, requestText, span }
monitorGroups(rows)                         // [{ key:'group:<name>', name, kids, counts, countsText, figures, uptimePct, rank }], worst first
formatUptime(pct)                           // floor to 2 decimals; '100%' only at exactly 100; '—' for null
failText(figures)                           // 'No incidents' | '1 incident, 20m down, 1m unhealthy'
whenText(sec, nowSec), stampText(sec)       // '09:20' | 'Dec 27, 06:21'; 'Dec 27, 06:21:00' for hover text
requestText(monitor)                        // 'GET https://…, up on 200-299'
monitorsOfRule(rule)                        // the ids a rule reads, see below
row.rules                                   // [{ rule, alone }], worst first; alone: it reads no other monitor
stateSearch(q, rows)                        // 'state:unhealthy' for a state typed as a plain word, or null
alertButton(watching, monitor)              // { label, icon }
targetOf(url)                               // { kind:'service', id } | { kind:'browser', id } | null
monitorHandoffs(row, nowSec)                // RuleBanner's entries
```

- `monitorsOfRule`: every `cube_synthetic_monitor` or `cube_synthetic_monitor_error` selector in the rule's parsed query, answered by Explore's own `selectSeries`, so a rule by id, name, group or `id=~"20|21"` finds the monitors it really reads. A query the parser cannot read falls back to `monitorIdOfQuery`. It does not need the `kind` tag, so a rule that lost it still counts. Five seeded rules take under a millisecond.
- `whenText` uses `formatLocal` with `HH:mm` or `MMM DD, HH:mm`. It is not the rule page's `clockText`, which writes "Dec 27 06:21" without the comma on pages this work leaves as they are.
- `targetOf`: `<x>.cubedemo.com` is the service `<x>-service` when there is one (the peer names the traces themselves carry); a `BROWSER_APPS` origin is that Browser app.
- `monitorHandoffs` reuses `tracesHandoff`, `handoffRange` and `failingExceptions` from the rule page, passing `{ metric: 'error', scope: { service } }`. The exceptions are read when the button is pressed, not on render. It is imported only by the Monitors pages: `components/alerts/**` must not import `model.js`, or the two would form a cycle. An alert's link to its monitor needs only `view.managedBy.monitorId`.

Its links are App's `openLink` shapes: `{ view: 'service', serviceId, subTab }`, `{ view: 'browser', service }`, `{ view: 'traces', filters }`, `{ view: 'errors', service }`, `{ view: 'explore', datasource, query }`, and, from Alerts, `{ view: 'monitor', monitorId }`. The first is `/service/payment-service?tab=errors`; none writes `endpoint`.

### 5.5 Store, alerts, Explore (foundation)

What this section relies on. The builder reads these and edits none of them.

- **`utils/alerts/store.js`** has a `monitors` collection (overlay merged over the seed, as rules are). Actions, each returning its undo: `saveMonitor(m)` → `{ monitor, undo }`, `setMonitorStatus(id, status)`, `removeMonitor(id)`. A new monitor's id is the highest ever used, counting deletions, plus 1 (the first is 25), and it gets `created_at`. Saving an existing one goes through `revisedMonitor`, pausing and resuming through `pausedMonitor` and `resumedMonitor`, all at the minute it really is, which is later than `MONITORS_NOW` once the page has been open a while, so no caller can rewrite history. Shown, they are read as done at `MONITORS_NOW` until a reload. `setLiveMonitors` and `clearEngineCache()` run when the store is made and on every change to monitors, an undo included, before subscribers hear of it.
- **The seed version stays `alerts-seed-2`.** An overlay saved before this work has no `monitors` key and loads with its rules intact and no monitor edits, so nobody loses their alert edits.
- **`data/alerts.js`** imports `MONITORS`. A rule on `cube_synthetic_monitor` with one id reads `valueAt: t => upSample(monitor, t)`; every other form, the error metric included, goes through the engine. `historyKey` carries the whole live monitors list for any rule whose `query` or `query2` mentions `cube_synthetic_monitor`, so the rules in the table above are all re-read after an edit.
- **`utils/alerts/model.js`** (`ruleManagedBy`) takes the id from `monitorIdOfQuery`, so a rule on the error metric is tied to its monitor too.
- **`data/explore/metricsStore.js`** has two gauges per live monitor, `cube_synthetic_monitor` and `cube_synthetic_monitor_error`, labels `id`, `name`, `group`, `instance`, in a list appended to the existing series and rebuilt when `liveMonitors()` changes identity. Null is NaN (no point), and 0 counts as data (`zeroIsData`), or a failing monitor would vanish from the chart. Both names are in `METRICS`.
- **`App.jsx`** calls `alertsStore()` once at module level, so a pause made yesterday is in Explore and on dashboards even when neither Alerts nor Monitors was opened. It is already in the main bundle through Home.
- **`editorPayloads.js`** has `alertPayloadForMonitor(monitor)`: the payload of §3.4, tags `{ kind: 'synthetic' }`.

### 5.6 `src/utils/monitors/form.js`, `src/utils/monitorsUrl.js`, `src/hooks/useMonitors.js` (new)

```js
// form.js
blankDraft(), draftFromMonitor(m, { clone }), monitorFromDraft(draft, before), isDirty(a, b)
validateMonitor(draft)     // [{ field: 'name'|'url'|'codes'|'header-0', message }], in screen order
acceptedCodes(pattern)     // { ok, common: number[], any: boolean }
codesText(pattern)         // '200', '200-299', '200, 503': up to three ranges, else the pattern as written
// monitorsUrl.js
parseMonitorsSearch(search) // { q, monitorId }
isMonitorsList(address)     // whether an address is the list's, whatever it searches for
monitorsSearch({ q, monitorId }), parseMonitorEditorSearch(search) // { cloneOf }
// useMonitors.js
useMonitors(timeRange) // { rows, byId(id), span, actions, refresh, updatedAt, stale }
```

`useMonitors` reads `useAlerts()` (no window) for monitors, rules and their states.

## 6. Component ledger

**F** in the last column: landed or extended by the foundation, used here as it is.

| On screen | Component | Notes | |
|---|---|---|---|
| Page bar, refresh, auto-refresh | `layout/PageBar` | as `AlertsView` uses it | |
| "Updated just now", refresh failure | `alerts/list/ListStates` `UpdatedAgo`, `StaleLine` | | |
| Search and count | `TableQuerySearch` + `shared/SearchCount` | `defaultValue={q}`, `fields={MONITOR_FIELDS}`, `placeholder` | |
| Group table | `shared/SortableTable` with `tree` | `childrenOf: r => r.kids`, `selectedKey` for `monitor_id`. Its new `onSort` is not used here. Rows reveal 20 at a time | |
| Strip | `shared/HealthStrip`, lifted from Home's Health history | `HealthStrip({ blocks, count, spanAt, onPick, label, height })`. A block is `{ status, bad, title }`; `bad`, the failed share, is 1 when left out. `spanAt(i)` is block i's own `{ from, to }`, because our last block can be short. Without `onPick` (the list) there is no drag and no crosshair | F |
| The drag | `hooks/useStripFocus({ count, spanAt, onFocus })` | Home's gesture with today's guards: left button only, a stale anchor dropped, Escape and leaving the window cancel | F |
| State chip | **NEW** `monitors/MonitorStateChip` | the alerts chip's markup and classes (`.alr-chip`) with a label and a status; `AlertStateChip` speaks only alert states. No new CSS | |
| A rule's state, in the alert menu | `alerts/shared/AlertStateChip` | the menu item's `label` is a node: the name, then the chip | |
| Alert button | **NEW** `monitors/MonitorAlerts` | a plain button or `alerts/shared/MenuButton`; nothing lists the rules of one monitor | |
| ⋮ and Actions | `alerts/shared/MenuButton` | row: `hideLabel`, `chevron={false}`, `ariaLabel="Actions for Docs"` | |
| Undo messages | `alerts/shared/UndoMessage` in App's toast | | |
| Delete dialog | **NEW** `monitors/DeleteMonitorDialog` on `alerts/shared/AlertDialog` | `DeleteRuleDialog`'s words are about rules; ours sorts a monitor's own rules from those it shares | |
| Leave guard | `hooks/useLeaveGuard({ dirty, title, body, home })` → `{ leave, finish, dialog }` | draws `alerts/shared/LeaveDialog`. After a save the form navigates through `finish()`, which takes the guard's own history entry off first, and sends its crumbs and Cancel through `leave` | F |
| Monitor head, note | `.alr-head*` classes of `alert-rule.css` | markup as `RuleHead`; its buttons are the rule's own | |
| Banner and ways out | `alerts/rule/RuleBanner` | has icons for ids `monitor` and `browser` | F |
| Four cards | `shared/KpiCardRow` | cards pass `menu: false`, so no ⋮ | F |
| Incidents | `shared/SortableTable`, `shared/InfoTip` | | |
| Details | `.alr-dl` | | |
| Legend | **NEW** `monitors/MonitorLegend` | the rule page's legend is part of `StateStrip` and names alert states | |
| Form fields | `.ae-field`, `.ae-label`, `.ae-input`, `.ae-hint`, `.ae-field-problem`, `.ae-tag-row`; group `<datalist>` as `DetailsSection` | import `alert-editor.css` in the page | |
| First problem focus | `alerts/config/focusIssue` `focusFirstIssue` | field wrappers carry `id="ae-field-<field>"` | |
| Empty and not found | `shared/EmptyState` | | |
| Skeleton | `alerts/AlertsPageSkeleton` | `label="Loading Monitors"`; kind `rows` for the list (a search bar and rows, no tabs), `rule` for the monitor page, `editor` for the form | F |

The partly failed block (D7) is one gradient: the block's status colour at full strength for the cap, then the healthy colour at the half strength Home gives a healthy block (`color-mix`, not `opacity`, which would fade the cap too). Both colours come from `statusColor()`, set inline. A block with `bad` left out draws exactly as Home's does.

## 7. Files

Three hands. The foundation goes first and its files are then closed: a further change to one of them is a request to whoever holds the foundation, never an edit from here. When this file was finalised (28 December 2026) the foundation was agreed but not yet in the tree, so the names below are its contract; where the source differs, the source is right and this file is corrected.

### Foundation, already landed

Nothing in this table is this section's to build.

| File | What Monitors takes from it |
|---|---|
| `src/App.jsx` | the three pages loaded lazily behind `AlertsPageSkeleton`, the monitor and the form keyed on `route.monitorId`; `openLink` for `{ view: 'monitor', monitorId }` and `{ view: 'browser', service, tab? }`; `alertsStore()` at module level |
| `src/utils/route.js` | `/synthetic`, `/synthetic/`, `/synthetic/new`, `/synthetic/:id`, `/synthetic/:id/edit` as §4 lists them; `MONITORS_URL`, `MONITOR_NEW_URL`, `monitorUrl(id)`, `monitorEditUrl(id)` |
| `src/components/layout/Sidebar.jsx` | Monitors enabled, and lit on all three views |
| `src/utils/status.js` | `statusForMonitor(state)`: up healthy, unhealthy warning, down critical, anything else neutral |
| `src/data/monitors.js` | the parts marked F in §5.1, with the seeds of §5.2 |
| `src/utils/alerts/store.js`, `src/utils/alerts/model.js`, `src/data/alerts.js`, `src/data/explore/metricsStore.js`, `src/utils/alerts/editorPayloads.js` | §5.5 |
| `src/components/shared/HealthStrip.jsx`, `src/hooks/useStripFocus.js` | §6; Home's Health history draws through them |
| `src/hooks/useLeaveGuard.js`, `src/components/alerts/shared/LeaveDialog.jsx` | §6; the alert editor uses both, with today's words |
| `src/components/shared/KpiCardRow.jsx` | a card's `menu: false`; the ⋮ stays by default |
| `src/components/alerts/AlertsPageSkeleton.jsx` | `label` and kind `rows` |
| `src/components/alerts/rule/handoffs.js`, `rule/RuleBanner.jsx` | `Open monitor` (title `The monitor Docs`) first on a rule whose monitor still exists, and its icon |
| `rule/rulePage.js`, `rule/RuleHead.jsx`, `rule/RuleDefinition.jsx`, `list/ruleDisplay.js`, `list/RuleDetails.jsx`, all in `src/components/alerts/` | the note "From monitor Docs. Changes made here apply to this rule only.", in the words it has today, with the name a link to `/synthetic/:id`; `From a monitor that was deleted.` when it no longer exists; `From a synthetic monitor.` when the rule names no single one (today those two read "From monitor null.") |
| `src/pages/AlertEditorView.jsx` | the guard lifted out; the monitor's name in its note is a link, through `leave` |
| stub `src/pages/MonitorsView.jsx`, `MonitorView.jsx`, `MonitorEditorView.jsx` | replaced by the builder |

### This section's builder

| File | Holds | Lines, about |
|---|---|---|
| `src/data/monitors.js` | the parts of §5.1 not marked F | 130 |
| `src/utils/monitors/model.js` | §5.4 | 260 |
| `src/utils/monitors/form.js` | drafts, validation, accepted codes | 150 |
| `src/utils/monitorsUrl.js` | the query strings | 60 |
| `src/hooks/useMonitors.js` | store → rows and groups | 40 |
| `src/components/monitors/MonitorStateChip.jsx`, `MonitorAlerts.jsx`, `MonitorLegend.jsx`, `DeleteMonitorDialog.jsx` | §6 | 30, 80, 25, 45 |
| `src/components/monitors/monitors.css` | list cell lines, strip column, page grid, form width; tokens only | 120 |
| `src/pages/MonitorsView.jsx`, `MonitorView.jsx`, `MonitorEditorView.jsx` | the three pages, in place of the stubs | 260, 280, 250 |
| the tests of §9 marked "builder" | | |
| `docs/decisions/monitors-page.md` | D1–D14 as built, §10 | |

**Build order.** (1) the rest of `data/monitors.js`, model, form and URL modules, with their tests; (2) the list; (3) the monitor page; (4) the form; (5) the decision doc.

### Whoever closes the branch

`CLAUDE.md` (routes, sidebar list, decisions), `docs/alerts/DESIGN.md` D18 ("Waits for Monitors" is done), `docs/decisions/alerts-page.md` ("Waiting on other pages").

Not touched for Monitors: `src/data/alertsEngine.js`, `src/data/endpoints.js`, `ServiceOverview`, `TraceDetail`, `TracesView`, `InfraView`, `src/index.css`.

## 8. Journeys

Each check assumes a fresh profile (no saved edits) at Last 1 hour.

- **J1 Is anything failing now?** Sidebar › Monitors. *Check:* with no click, Cubedemo Shop is first and open with Payment API health first in it, Unhealthy, 21m; the panel says `1 unhealthy, 8 up, 1 paused`. Resting on its URL says `GET https://payment.cubedemo.com/actuator/health, up on 200`, and a screen reader hears it.
- **J2 When did it fail, and for how long?** Choose Last 2 days; External Deps, CubeAPM Public and the Shop are open. Click Marketing Site. *Check:* uptime 99.30%, one incident, Down, 20m, started 27h 20m ago and dated month first (`Dec 27, 06:21`). Drag over the red block: the range narrows to it and the incident is still 20m.
- **J3 Why did it fail?** Payment API health › Failing traces. *Check:* Traces opens on payment-service server spans with status ERROR, in a ten-minute range, with rows. Back returns to the monitor. Open payment-service lands on its Errors tab. On Storefront, Open cubedemo-web in Browser lands on that app. Nowhere does Monitors print a status code it received.
- **J4 What was our uptime?** List at Last 7 days. *Check:* group rows read 99.95%, 99.56%, 99.93%; Admin console reads 100% and its page says 3d 1h was not checked.
- **J5 Watch a new endpoint.** `n`; press Create monitor. *Check:* two messages (name, address), focus on Name. Fill in `https://nope.invalid`: Down on arrival, listed first after reload. Fill in `https://shop.cubedemo.com/cart`: Up. Leave a half-filled form by the sidebar, by a crumb and by Back: each asks first.
- **J6 Watch a similar one.** ⋮ › Clone on Payment API health. *Check:* `Copy of Payment API health`, values copied; reload keeps them; saved, it is Unhealthy at once with a grey strip, and the original is unchanged.
- **J7 Be told when it fails.** Payment API health › Create alert. *Check:* the editor shows `max(cube_synthetic_monitor{id="20"}) by (id, group, name)`, `= 0` critical, 2 minutes, tag `kind: synthetic`, and a preview firing for the last 19 minutes. Choose a receiver group and save: the rule is firing on its page at once. Back on Monitors the button reads `1 firing`, its menu draws the red `Firing` chip the rule's own page draws.
- **J8 Which alerts watch it?** Marketing Site's button reads `1 rule, paused`; its menu shows the rule with the `Paused` chip and opens `/alerts/427`. Docs' shows `Normal`. *Check a group rule too:* a rule on `cube_synthetic_monitor{group="Cubedemo Shop"}` by name appears on all five of the Shop's monitors, and only Payment API health's button reads `1 firing`.
- **J9 From an alert to its monitor.** `/alerts/426` › Open monitor. *Check:* `/synthetic/15`; the name in "From monitor Docs." is a link to the same place.
- **J10 Stop checking.** Pause Payment API health. *Check:* chip Paused, the row sinks to the end of its group, which reads `3 up, 2 paused`; Undo restores all of it. With J8's group rule saved, pausing stops it firing and Undo starts it again, as it does the monitor's own rule. Paused and reloaded two minutes later, Checks shows grey blocks and uptime still leaves them out. Explore on the metric has no point after the pause.
- **J11 Last night's incident.** Set an absolute one-hour range ending ten minutes into Marketing Site's outage (27h 10m ago). *Check:* the panel says state is as of now; CubeAPM Public is first of the groups with nothing failing now, open; Marketing Site's strip ends red at 83.33%; its page reads one incident, 20m, `10m of it in this range`, resolved, not Ongoing.
- **J12 Remove one.** Docs › Actions › Delete. *Check:* the dialog names `Synthetic down - Docs`; after deleting, `/alerts/426` reads No data and "From a monitor that was deleted.", with no Open monitor; Undo restores both.
- **Production links.** `/synthetic?account=1&service=notify-service&view=graph&monitor_id=14&time=7d` opens at Last 7 days with Marketing Site marked and in view; the address becomes `/synthetic?monitor_id=14`. `/synthetic/` is the list. `/synthetic/99/edit` says Monitor not found.
- **Earlier edits.** A browser that paused an alert rule before this work still has it paused.
- **Keyboard and theme.** All of the above with the keyboard alone, apart from the strip's drag, which the range picker stands in for; both themes; 900px wide without anything cut off outside the table's own scroll.

## 9. Tests

**Builder**

- `src/data/monitors.test.js`: the tables of §5.3 exactly; `checkSpan` is 60, 1,440 and 10,080 minutes; both checks of a minute agree; incidents cut by the range keep their true ends; unchecked minutes are left out; a new version or a pause leaves earlier minutes alone; `upSample` is null when paused; a run with both kinds is Down; every strip has 30 blocks or fewer, its minutes add up, and a short last block says its own span.
- `src/utils/monitors/model.test.js`: order of monitors and groups at 1 hour, 7 days and a past range; `formatUptime(99.999)` is `99.99%`; `failText`; a group with a paused monitor never reads `All up`; `whenText` today, yesterday and across midnight; `monitorsOfRule` by id, name, group, `=~`, the error metric, no tag, an unreadable query and a rule about something else; a rule over five monitors is `1 firing` on the failing one alone, and is not `alone` anywhere; button labels; `targetOf`; hand-offs land on rows (`filtersToChips` and `traceSamplesFor`) and none writes `endpoint`.
- `src/utils/monitors/form.test.js`: every row of the problem table; `acceptedCodes`; `codesText` for `200`, `2..`, `200|201`, `200|503` and one too scattered to list; round trip; clone starts active.
- `src/utils/monitorsUrl.test.js`: §4, production's link, the canonical form settles.
- `src/pages/monitors.test.js`: server render of the three pages: order, open groups, the Accepts line, the row's `up on` text, not found, no header value and no received status code in the markup, no em dash in any sentence. The menu's items carry `Firing`, `Paused` and `Normal`, never `Critical` or `OK`.
- `src/pages/presses.test.js` (the rule editor too): what Back finds after a save, a cancel and a delete, and the monitors a header orders inside their groups.

**Foundation**, listed so nobody writes them twice

- `src/data/alerts.test.js`: 426 is Normal over the horizon; a rule on 20 fires for 19 minutes; after an edit to monitor 20, a rule by id, a rule by group and a rule on `cube_synthetic_monitor_error` all read differently, as §5.3 has them.
- `src/utils/alerts/store.test.js`: save, pause, remove and undo; ids are never reused; an overlay saved under `alerts-seed-2` before this work loads with its rules intact and no monitor edits; `liveMonitors()` follows an undo.
- `src/data/explore/metricsStore.test.js`: a failing monitor's 0s are drawn; a paused one has no points; the existing series are the same ones in the same order.
- `src/utils/alerts/editorPayloads.test.js`: the payload makes a rule whose only problem is the receiver, tagged `kind: synthetic`.
- `src/utils/route.test.js`: the five paths and their builders. `src/utils/status.test.js`: `statusForMonitor`.
- `HealthStrip`, `KpiCardRow`: structure only. Home's blocks keep their titles and their drag; the ⋮ stays by default.

**Existing alert tests.** One pins markup the foundation edits: `alertRuleView.test.js`, "which monitor it came from", matches `From monitor Docs.` in the raw HTML. The visible words stay exactly that, but the name is a link now, so the test reads them as text and checks the link's address as well. `handoffs.test.js` (the new first entry), `model.test.js` (`managedBy` for the error metric) and `AlertEditorView.test.js` (the linked name) gain cases and keep the ones they have. `alerts.test.js` and `RulesTab.test.js` read the same seeds and pass as they are: no rule was added and 426 is still quiet.

**Pixels.** The data is made from the clock at load, so no repo test can claim two builds draw the same. That claim was checked outside the repo, by a script: a build from before and one from after, the same frozen clock, compared page by page. Home must match, its Health history included. Expected to differ because of Monitors: the sidebar's Monitors item everywhere, and `/alerts/426` with its editor (Open monitor, the linked name).

## 10. Differences from production, and questions

**Differences**
1. Groups are ordered by severity and open where something failed; production is A to Z, folded.
2. A row no longer unfolds. Its request and the codes that count as up are in the URL line's hover text; its request, codes and headers are on the monitor's page.
3. Incidents and downtime include Unhealthy (D3); uptime leaves out unchecked minutes (D4).
4. The list's state is always now (D5).
5. No Active Monitors chart; strips and an Explore button (D9).
6. The five row controls are one alert button and one menu; the hover menu on the bell is a click menu, and it finds rules by name, group or pattern as well as by id.
7. Success codes start at `2..`; saving opens the monitor; a clone starts active even when its source is paused.
8. Header values are never shown outside the form.
9. New keys `q` and `clone`.
10. GitHub Status keeps the demo's id 19 (17 in production), and Cloudflare flaps here where production's is permanently unhealthy.
11. Not built, because production does not have them: response time, the received code or error, locations, a choice of interval, a "test this address" button, export, targets, maintenance windows, roles.
12. A header name HTTP does not allow is refused; production saves it.

**Known gaps**
- The pages' clock is the moment the app was loaded; Refresh does not move it. A monitor made later is dated by the real minute and reads as made at the load until a reload.
- A rule on a paused monitor reads Normal, not No data: its series still exists, with nothing in it since the pause, and emptying it would drop the firing it recorded before. The pause message says the rule cannot fire until the monitor is resumed.
- The Alerts pages write a date without the comma ("Dec 27 06:21"). They stay as they are.

**Questions for the user** (the recommendation is what will be built)
1. *Should time spent Unhealthy count as an incident?* Recommended: yes, labelled separately, because it already lowers uptime. The alternative keeps production's narrower count and only explains the gap.
2. *Should Create alert fire on Unhealthy as well as Down?* Recommended: yes, production's own condition, with the description saying so. A rule for "no answer" only can still be made by changing the metric to `cube_synthetic_monitor_error` and the condition to 1.
