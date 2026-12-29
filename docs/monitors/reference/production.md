# Synthetic Monitors: what production does

Production CubeAPM's Synthetic Monitors module (`/synthetic`, "Monitors" in the sidebar) as it stood on **28 December 2026**: every screen, string, URL key and API call, the journeys it supports, and what is wrong with it.

**How it was studied.** Three sources, cross-checked:

- **The live playground** (`https://playground.cubeapm.com`, treated as an admin), driven read-only in a headless browser that aborts writes. No Done, Yes or pause switch was pressed. Nothing was blocked.
- **The production bundle**, for what the live pass could not reach: save, pause, delete, permissions, failures.
- **The metrics API**, for what the checks really record.

Statements read only from code, or deduced, are marked **(inferred)**. Quoted strings are exact copy. Times on screen are the browser's local time (India, UTC+5:30, in the captures).

Defects are numbered R1–R26 so a design can cite them. [../../alerts/reference/production.md](../../alerts/reference/production.md) §14.2 has the earlier, shorter notes; it missed the monitor page (`/synthetic/:id`).

## 0. What the product really has

One monitor = one URL, fetched with GET every 30 seconds from one place, judged on its status code alone.

| Feature | In the product? | Evidence |
|---|---|---|
| HTTP check of a URL | Yes, **GET only** | The form has no method field and always saves `method: "GET"` |
| Request headers | Yes | Name/value rows in the form |
| Success rule | Yes, a regular expression on the status code | `success_codes_regex` |
| Up / unhealthy / down | Yes | Two metrics, §3.2 |
| Check interval | **Fixed at 30 s, not configurable** | A constant in the bundle ("Checked every 30s"); 20 samples per 10 minutes and 2,880 per day for all eight monitors |
| 1–5 minute frequency choice | **No** | No field, no API key |
| Locations | **No** | No field; the metric's only labels are `id`, `name`, `group`, `instance`, and all monitors share one `instance` |
| Scripted or browser checks | **No** | No field, no API key |
| Response time | **No** | No duration metric is recorded or shown |
| Status code received, error reason | **No** | Neither is recorded; only 0/1 values are kept |
| Body assertions, request body, certificate expiry, timeout, retries | **No** | No field, no API key. The check's timeout is not stated anywhere |
| Uptime %, incidents, downtime | Yes, on the monitor page | Computed in the browser from the 0/1 series |
| Pause, clone, edit, delete | Yes | Row and page toolbar |
| Alerting | Yes, through an ordinary alert rule | The bell, §1.6 |
| Status page, maintenance windows, per-monitor permissions, tags | **No** | Alerts and Dashboards have permissions; monitors do not |

The public docs' sitemap lists no page for synthetic monitoring.

**Do not confuse** these with `httpcheck.duration`, `httpcheck.status` and `cube_uptime_monitor`, which also exist on the playground. They come from the OpenTelemetry Collector's `httpcheck` receiver watching a local health URL. Nothing in the frontend reads them.

## 1. Screens

### 1.1 Frame

| Path | Page title | Back arrow | Header controls |
|---|---|---|---|
| `/synthetic` | `Synthetic Monitors` | no | time range, refresh, auto-refresh |
| `/synthetic/:id` | `Monitor` (not the monitor's name) | no | same |
| `/synthetic/new` | `New Monitor`; `New - <name>` as the name is typed | yes (browser back) | same |
| `/synthetic/:id/edit` | `Edit Monitor`, then `Edit - <name>` | yes (browser back) | same |

- **Sidebar.** Last in the main list, after Alerts: a robot icon, the label `Monitors`, tooltip `Synthetic Monitors`. The three sub-pages keep it active.
- **No environment picker** and no breadcrumb on any of them.

### 1.2 The list (`/synthetic`)

Top to bottom:

1. **`Active Monitors`**, a collapsible, folded by default. §1.3.
2. **Search**, placeholder `Search monitors`, focused on arrival, with a clear button. Beside it, the primary button `New +`.
3. **The table of groups.**

| Column | Align | Sort on first click |
|---|---|---|
| `Group` | left | A to Z (the default) |
| `# Monitors` | right | most first |
| `# Down` | right | most first |
| `# Unhealthy` | right | most first |

- Each header has an arrow in a circle; only the arrow is clickable. The active one is blue. A second click reverses.
- A group is a row with a chevron. **Only the chevron opens it**; clicking the name or the row does nothing. Groups start folded, unless there is only one, or `monitor_id` names a monitor inside (§2).
- Several groups can be open at once.

**A monitor row**, inside its group, alphabetical by name:

`[chevron] [state tag] <name, a link> ………… [switch] [bell] [pencil] [copy] [bin]`

- The **state tag** is the lower-case word: `up` green, `down` red, `unhealthy` orange, `unknown` grey.
- The **name** opens the monitor page. The rest of the row does nothing.
- The **chevron** unfolds three lines: `GET <url>` (plain text, not a link), `Success Codes <regex>`, and, only if there are any, `Headers` with one `name value` line each.

**The five controls** (also at the top right of the monitor page, in the same order):

| Control | Tooltip | Does |
|---|---|---|
| Switch | `Pause` (whether on or off) | Writes `ACTIVE` or `PAUSED` at once, no confirmation (inferred) |
| Bell, outline | `Create Alert` | Shown when no rule watches the monitor. Opens the alert editor (§1.6) |
| Bell, filled | none; **hover** opens a menu | Shown when rules exist: each rule's name (opens `/alerts/<id>`), a divider, `Create Alert` |
| Pencil | `Edit` | `/synthetic/<id>/edit` |
| Copy | `Clone` | `/synthetic/new`, filled in, named `Copy of <name>` |
| Bin | `Delete` | The dialog below |

**Delete dialog.** Title `Delete Monitor`; `Are you sure you want to delete **Docs**?`; buttons `Cancel` and `Yes`. It does not mention the alert rules that watch the monitor.

**Search** matches a group's name, a monitor's name or its URL, ignoring case. A group whose own name matches keeps all its monitors; otherwise only matching monitors stay and the group's three counts are recounted. State is not searchable. Groups stay folded.

| Typed | Result |
|---|---|
| `external` | External Deps, 2 monitors |
| `status` | External Deps, 1 monitor (GitHub Status, hidden until the group is opened) |
| `cubeapm.com` | CubeAPM Public 3, Default Group 1 |
| `zzz` | `No data`; the column headers go too |

### 1.3 The Active Monitors chart

- A line chart titled `Active Monitors` in a 240 px card, legend on the right with its own `Search`.
- One line per monitor, named `<group> - <name>`, valued 1 (up) or 0 (anything else). The y axis runs 0 to 1 with ticks `0.2`, `0.4`, `0.6`, `0.8`.
- Legend values are the last point, largest first. The tooltip shows the time (`2026-12-28 01:30:00`), `about 12 hours ago`, and every line.
- Corner: Expand, then ⋮ with `Compare`, `Create Alert`, `Explore`.
- Each point is the **lowest** value in its step, so at Last 24 hours (15-minute steps) one failed 30-second check paints 15 minutes as 0.

### 1.4 The monitor page (`/synthetic/:id`)

**Heading row:** state tag, monitor name, and the five controls.

**Left, three quarters of the width:**

*Row 1, three cards.*

| Card | Figure | Line under it | Follows the time range? |
|---|---|---|---|
| `Current status` | `Up`, `Down`, `Unhealthy` or `Unknown`, in the state's colour | `Since 1 day ago`: how long it has been up or down, looked up over 7 days. **Blank** when longer than that, and always blank for unhealthy | No, always now |
| `Last check` | `20 seconds ago`, or `--` | `Checked every 30s` | No, always now |
| The range's own label, e.g. `Last 1 hour`, with `100% uptime` at the right | A strip of at most 30 bars | `0 incidents, 0 seconds down` | Yes |

*Row 2, one card split in two:* `Last 24 hours` and `Last 7 days`, each an uptime figure and `<n> incidents, <duration> down`. Always counted back from now.

*Row 3:* `Incidents`, for the selected range, newest first:

| `Status` | `Started` | `Resolved` | `Duration` (right) |
|---|---|---|---|
| `down` tag | `Dec 27, 06:15:00` | `Dec 27, 06:35:00`, or `Ongoing` | `20 minutes` |

Empty: a picture of an empty tray and `No data`. Rows are not clickable.

**Right, one quarter:** `Monitor details`: `Group`; `Request` (`GET` and the URL as a link that opens a new tab); `Success codes`; `Headers`, only if there are any, with their values in plain text.

**The strip.** The bar's width is the chart step doubled until 30 bars or fewer fit: 2 minutes at Last 1 hour (30 bars), 1 hour at 24 hours (24), 2 hours at 2 days (24), 8 hours at 7 days (21). Each bar is filled in proportion, from the bottom: unknown grey, down red, unhealthy orange, up green. Its tooltip is two lines: `Dec 28, 12:34:00 - Dec 28, 12:36:00` and `Uptime 100%`, or `No data`.

**Formatting**

- Uptime has two decimals, but exactly 100 reads `100%`; a missing figure reads `--`. `--` is only for figures not loaded yet: a monitor with no samples at all reads `0.00%`, and a grey bar's tooltip says `Uptime 0.00%` (inferred).
- The 24-hour and 7-day figures are green at exactly 100% and **red at anything less**. The range's figure is not coloured.
- Durations are rounded to one unit in words: `20 minutes`, `1 day`, `0 seconds`.
- Times are `MMM DD, HH:mm:ss`, with no year and no time zone.
- "Incidents" is never singular: `1 incidents`.

### 1.5 The form (New, Edit, Clone)

One page, one column, one button.

| Field | Help text | Control | Default |
|---|---|---|---|
| `Name` | `Give a short but descriptive name for your monitor` | text, placeholder `Enter Monitor Name` | empty |
| `Group` | `Monitors with same group name are shown together on the monitors page. You can select one of the existing groups from the suggestions or provide a new name to create a new group.` | text with suggestions (every existing group, plus `Default Group`), clearable | `Default Group` |
| `URL` | `Enter URL to monitor` | two-line text area | empty |
| `Headers` | none | rows of `name`, `value`, `Remove`; a primary `Add` button | no rows |
| `Success Codes` | `Regular Expression patern to match the HTTP response status code. A positive match is considered success response. E.g. 2.., 200\|201, etc.` | text, placeholder `Enter Success Codes Pattern` | empty |

- **Button:** `Done`, disabled until Name, Group, URL and Success Codes are all non-empty. There is no Cancel and no "test this URL".
- **There is no other validation.** With the URL `not a url` and the pattern `[`, Done is enabled. Anything wrong is left to the server, whose answer appears as `Failed to save monitor: <error>` (inferred).
- A header row missing its name or its value is dropped on save without a word (inferred).
- After saving, the reader goes to the list, not to the monitor. No success message (inferred).
- **Not shown on the form:** the method (always GET), the 30-second interval, and the status. Edit keeps the status; Clone copies it, so a copy of a paused monitor starts paused (inferred).

### 1.6 Creating an alert

`Create Alert` opens `/alerts/new` with the query filled in; nothing is in the URL.

- Query step: Static › Metrics › Advanced. FROM `cube_synthetic_monitor`, WHERE `id` equals `15`, SELECT `max` grouped by `id`, `group`, `name`. Generated query `max(cube_synthetic_monitor{id="15"}) by (id, group, name)`.
- Condition `equal to` `0`. The additional (critical) condition is empty.
- Name, group, receivers and tags are not filled in.

The page finds a monitor's rules by reading every alert rule: the Advanced model's `id =` filter, or else the first selector in the query if it starts with `cube_synthetic_monitor`. A rule that filters by name, or by several ids, is not recognised.

## 2. URL dialect

| Key | Where | Values, default |
|---|---|---|
| path | | `/synthetic`, `/synthetic/new`, `/synthetic/<id>`, `/synthetic/<id>/edit` |
| `time` | all | `5m`, `15m`, `30m`, `1h` (default), `2h`, `3h`, `6h`, `12h`, `24h`, `2d`, `3d`, `7d`, `today`, `todayf`, or `<ISO>~<ISO>` |
| `refresh` | all | epoch ms, written by every range change and every refresh; only triggers a refetch |
| `monitor_id` | list | A monitor's id. On arrival its group and its row are unfolded. Works live. Nothing in the frontend writes it, so it is probably for links in notifications (inferred) |
| `account` | all | account id |

- **Not in the URL, and not remembered:** the search text, the sort, which groups are open, whether the chart is open, auto-refresh.
- **Clone** and **Create Alert** pass their contents in memory, so reloading loses them.
- Links carry the current query string along, so keys from other pages stick: from a service page, Monitors opens as `/synthetic?account=1&service=notify-service&view=graph`. The section ignores them.

**What the time range does.** On the list it chooses the **moment** the states are read: the end of the range. A range ending at 01:00 UTC on 27 December shows `Marketing Site` and `test monitor` down, as they were then. Nothing on the page says so.

## 3. Data

### 3.1 The record

`GET /api/synthetic-monitors/api/v1/synthetic-monitors` returns an array; `?id=15` returns one object.

```json
{"id":15,"group_name":"CubeAPM Public","name":"Docs","method":"GET","url":"https://docs.cubeapm.com","headers":{},"success_codes_regex":"200","status":"ACTIVE"}
```

`status` is `ACTIVE` or `PAUSED`. `headers` is a flat name-to-value object. There is no creation date, author, interval or location.

| Call | When |
|---|---|
| `GET …/synthetic-monitors` | the list, and the form (for its groups and, on Edit, the record) |
| `GET …/synthetic-monitors?id=<id>` | the monitor page |
| `POST …/synthetic-monitors` | New, Clone, with `id: 0` (inferred) |
| `PUT …/synthetic-monitors` | Edit, and the pause switch. Both send the **whole record** (inferred) |
| `DELETE …/synthetic-monitors?id=<id>` | Delete (inferred) |
| `GET /api/alerts/api/v1/rules` | the list and the monitor page: **every** rule, 52 KB for 18 rules here, to fill the bells |

### 3.2 The metrics and the four states

Each check writes two samples, labelled `id`, `name`, `group`, `instance`:

| State | `cube_synthetic_monitor` | `cube_synthetic_monitor_error` | Means |
|---|---|---|---|
| `up` | 1 | 0 | Answered, and the status code matched |
| `unhealthy` | 0 | 0 | **Answered, but the status code did not match** |
| `down` | 0 | 1 | **No answer**: the request itself failed (which failures count is the server's business) |
| `unknown` | no sample | no sample | Never checked, paused, or no data at that moment (inferred) |

All eight monitors' samples carry the same timestamp, so the checks run as one sweep.

| Figure | Query |
|---|---|
| List states | `max(cube_synthetic_monitor) by (group, name)` and `min(cube_synthetic_monitor_error) by (group, name)`, instant, at the end of the range |
| Active Monitors | `label_join(max(min_over_time(cube_synthetic_monitor{})) by (group, name), "title", " - ", "group", "name")`, over the range |
| Monitor page, selected range | `max(cube_synthetic_monitor{id="15"})` and `min(cube_synthetic_monitor_error{id="15"})`, step **60 s** whatever the range |
| Status, since, 24 hours, 7 days | the same two, over the last 7 days, step 60 s: 171 KB each, on every visit and refresh |
| Last check | `max(timestamp(cube_synthetic_monitor{id="15"}))`, plus 30 s, capped at the current minute |

**Arithmetic, per minute** (so one of every two checks is never looked at):

- Uptime = minutes `up` ÷ **all** minutes in the range, `unknown` included.
- An incident = an unbroken run of `down` minutes. `unhealthy` and `unknown` end it and never start one.
- Downtime = `down` minutes × 60 s.

### 3.3 The live monitors

| Id | Group | Name | URL | Success codes | State | Uptime 24 h | Uptime 7 d | Failed checks, 7 d (of 20,160) |
|---|---|---|---|---|---|---|---|---|
| 14 | CubeAPM Public | Marketing Site | cubeapm.com | `200` | up | 100% | 99.80% | 40, all with no answer |
| 15 | CubeAPM Public | Docs | docs.cubeapm.com | `200` | up | 100% | 100% | 0 |
| 16 | CubeAPM Public | Playground | playground.cubeapm.com | `200` | up | 100% | 100% | 0 |
| 11 | Default Group | test monitor | cubeapm.com | `2..` | up | 100% | 99.80% | 40, all with no answer |
| 12 | Default Group | tesr | a third-party shop | `200` | up | 98.61% | 99.23% | 167: 160 wrong code, 7 no answer |
| 13 | Default Group | test | a third-party finance site | `200` | up | 100% | 99.99% | 1, no answer |
| 17 | External Deps | GitHub Status | www.githubstatus.com | `2..` | up | 100% | 100% | 0 |
| 18 | External Deps | Cloudflare | www.cloudflare.com | `2..` | unhealthy | 0.00% | 0.00% | 20,160, all wrong code |

Four shapes worth modelling:

- **Steady.** Always 1 (Docs, Playground, GitHub Status).
- **One clean outage.** 20 minutes, 27 December 00:45–01:05 UTC, on both monitors of the same URL (Marketing Site, test monitor).
- **Flapping.** 78 separate one-minute dips in 7 days, 2 to 602 minutes apart (median 79); 75 wrong codes, 3 with no answer (tesr).
- **Permanently unhealthy.** Answers every time, never with an accepted code (Cloudflare).

**Alert rules.** Eight, ids 426–433, one per monitor, named `Synthetic down - <monitor>`, in the monitor's group; evaluated every minute, wait 2 minutes, repeat after an hour, tags `kind: synthetic` and `severity: critical`. **Only #426 (Docs) is active; the other seven are paused.**

### 3.4 What the demo already has

- `src/data/alerts.js` seeds the monitors its rules watch (`MONITORS`), and the rules themselves (`syntheticRule`). A monitor's series there is a constant 1 (`monitorBinding`). It has five of the eight, without Default Group, and gives GitHub Status id **19** where production has 17.
- `src/utils/alerts/model.js` (`ruleManagedBy`) already ties a rule to its monitor: the "Synthetic" source chip, "From monitor Docs", and the rule page's note.
- `docs/alerts/DESIGN.md` leaves "the bell that lists a monitor's rules" to this section.

## 4. Journeys

**J1 — Is anything we watch down right now?** *On-call engineer.*
1. Sidebar › Monitors. Read `# Down` and `# Unhealthy` per group.
2. Click a non-zero group's chevron; find the red or orange tag among its monitors.

Three clicks for one answer, and the page never names a failing monitor by itself.

**J2 — When did it fail, and for how long?** *On-call engineer, after a report.*
1. List › open the group › click the monitor's name.
2. Set the range to cover the report; read the strip, then Incidents.

It works for `down`. For `unhealthy` there is no answer at all.

**J3 — Why did it fail?** *Same person, next question.*
No path. The status code, the error and the response time are not recorded, and there is no link to Logs, Traces, Errors, a service page or Infrastructure. The only step is opening the URL from Monitor details.

**J4 — What was our uptime?** *Team lead, for a weekly report.*
1. Monitor page › `Last 7 days`.

One monitor at a time, 7 days at most. No total per group and no export.

**J5 — Watch a new endpoint.** *Service owner.*
1. List › `New`.
2. Fill in Name, URL and Success Codes; choose or type a Group; add headers if needed.
3. `Done`. Back on the list, open the group and wait for the first check, up to 30 seconds (inferred).

**J6 — Watch a similar endpoint.**
1. Open the group › Clone › change the name and URL › `Done`.

**J7 — Be told when it goes down.** *Service owner.*
1. Open the group (or the monitor page) › bell › `Create Alert`.
2. The alert editor opens on the filled-in query. Finish its four steps: name, group, receivers.
3. Back on Monitors the bell is filled and lists the rule.

**J8 — Which alerts watch this monitor?**
1. Hover the filled bell › click a rule › `/alerts/<id>`.

**J9 — From an alert to its monitor.** *On-call engineer, paged.*
1. The notification opens `/alerts/<id>`. The page shows `Common: group=CubeAPM Public, id=15, name=Docs`, with **no link** to the monitor.
2. Sidebar › Monitors › open the group › find it by name.

**J10 — Stop checking during maintenance.**
1. Open the group › turn the switch off. Turn it on by hand afterwards. Nothing is scheduled.

**J11 — How did things look during last night's incident?**
1. List › set an absolute range ending inside the incident. States are read at that moment.
2. Or open `Active Monitors` and look for lines that drop to 0.

**J12 — Remove a monitor.**
1. Open the group › bin › `Yes`. From the monitor page this returns to the list (inferred). Its alert rules stay (inferred).

**Links**

| Direction | Link |
|---|---|
| In | Sidebar; `?monitor_id=<id>`; after a save; `Back to Monitors` on the not-found page |
| Out | `/alerts/new`, `/alerts/<id>`, `/explore` (chart ⋮), the monitored URL |
| None | Traces, MTraces, Logs, Errors, service page, Browser, Infrastructure, Dashboards |

## 5. States

| State | What shows |
|---|---|
| **List, loading** | `No data` until all four requests answer (about 0.4 s live). The same on every refresh, when open groups also fold |
| **List, empty or no match** | The empty-tray picture and `No data`, without column headers. Same words for "no monitors yet" and "nothing matches" |
| **List, failed** | Toast `Failed to fetch monitors: <error>`, then `No data` (inferred). If only the rules call fails, nothing is said and every bell reads `Create Alert` (inferred) |
| **Monitor, loading** | A full-page spinner; then the frame with `--` in the figures, a spinner over the strip, and an empty Incidents card (inferred) |
| **Monitor, no incidents** | The empty-tray picture and `No data` |
| **Monitor, metrics failed** | Toast `Failed to fetch data: <error>`; figures stay `--`, status `Unknown` (inferred) |
| **Monitor, rules failed** | Toast `Failed to fetch alerts: <error>` (inferred) |
| **Monitor not found** | Full page: `Monitor not found`, a `Back to Monitors` button, and the toast `Failed to fetch monitor: not found`. A non-numeric id gives the same page with `failed to parse "id" param: abc` |
| **Edit, not found** | Toast `Monitor not found` over an **empty, usable form** titled `Edit Monitor` |
| **Validation** | Done is disabled, with no message saying what is missing |
| **Save, pause, delete failed** | `Failed to save monitor: <error>` (also for pause); `Failed to delete monitor: <error>` (inferred) |

**Permissions (inferred).** By the account role:

| Role | List and monitor page | New | Switch, Create Alert, Edit, Clone, Delete | Opening `/new` or `/edit` directly |
|---|---|---|---|---|
| admin, editor | yes | yes | yes | yes |
| viewer | yes | disabled | disabled | sent back to the list |

A viewer can still open the rules listed under a bell.

## 6. Defects

**Severity and finding what failed**

- **R1. Failures are hidden behind a fold.** Groups sort A to Z and start closed. On the playground the only failing monitor is in the last group, and the page does not name it.
- **R2. Counts carry no colour.** `# Down` and `# Unhealthy` are plain white figures, 0 and 1 alike.
- **R3. The list has no figures.** No uptime, last check, last incident or trend per monitor; each needs its own page.
- **R4. A search result stays folded.** `status` returns a closed group with "1"; the match itself is not shown.
- **R5. State cannot be searched or filtered.** `up` matches "Default Gro**up**".

**Unhealthy is half-supported**

- **R6. Unhealthy time lowers uptime but is never explained.** Cloudflare reads `0.00%` in red beside `0 incidents, 0 seconds down` and an Incidents table saying `No data`. tesr reads `98.61%` beside `1 incidents, 1 minute down`: 20 minutes were lost, 19 of them unmentioned.
- **R7. Unhealthy has no "since".** Nor does anything steady for over 7 days, where the line is simply blank.
- **R8. "Down" and "unhealthy" are never defined.** No tooltip or legend says one is "no answer" and the other "wrong code".
- **R9. The alert does not tell them apart.** `== 0` is true for both, so "Synthetic down" also fires for a wrong status code.

**No cause**

- **R10. The page cannot say why.** No status code, error or response time is recorded, and no page links onward.
- **R11. The alert rule page does not link to its monitor**, though it shows the monitor's id, group and name.

**Figures that mislead**

- **R12. Pausing, or being new, lowers uptime.** Minutes without a sample count against it, so a monitor created an hour ago shows about 0.6% for 7 days, in red (inferred).
- **R13. Paused is not a state.** A paused monitor reads `unknown`, counts in neither column, and only its switch says why (inferred).
- **R14. The range's edge is read as the truth.** With a range ending at 01:00 UTC on 27 December, the outage reads `Ongoing`, `15 minutes`; it ended at 01:05 after 20. The card above says `16 minutes down` for the same incident. An incident that began before the range starts at its first minute (inferred).
- **R15. The page mixes now and then.** On that same past range, `Current status` says `Up` and `Last check` `55 seconds ago` beside a strip of red bars.
- **R16. The list changes meaning silently.** Its states are read at the end of the range, and nothing says "as of".
- **R17. The strip hides short failures.** Over 7 days a bar is 8 hours, so tesr's 78 failed minutes show as 21 solid green bars.
- **R18. Any miss is alarm red.** 99.99% and 0.00% look the same, and there is no target to compare with. Two different greens and reds are used on one page.
- **R19. `Last check` contradicts itself.** It read `57 seconds ago` above `Checked every 30s`: the figure is rounded to the minute and does not tick.

**The chart**

- **R20. `Active Monitors` is a stack of lines at 1.** Lines overlap, the axis offers 0.4 of a monitor, series colours include red and green, and one failed check paints a whole step as down. The title says nothing about up or down.

**The form**

- **R21. Nothing is checked before saving.** A non-URL and a broken pattern both enable Done; incomplete headers vanish; no request can be tried first; Done does not say what is missing. The help text misspells "pattern".
- **R22. Header values are shown in full** to everyone who can open the list or the page, so an `Authorization` token is readable by viewers (inferred: no live monitor has headers).
- **R23. Editing forces the method to GET** and an unknown id opens an empty Edit form that can be submitted (inferred).

**Alerts and controls**

- **R24. The bell hides that a rule is paused.** Seven of the eight rules are paused; every bell looks the same. Marketing Site's 20-minute outage fell on a paused rule.
- **R25. Icon-only controls, repeated.** Five per row, with tooltips only; the filled bell has none, and the switch says `Pause` when it would resume. Pausing asks nothing; deleting does not mention the rules left behind.

**Loading and layout**

- **R26. Every refresh blanks the list to `No data` and folds the open groups**, so auto-refresh makes an opened group unusable. On a 420 px screen the monitor page's columns overlap and the strip runs under Monitor details.
