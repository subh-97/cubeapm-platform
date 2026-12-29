# The Alerts module

Three routes in production's own paths: `/alerts` (sidebar → Alerts) with five tabs — Rules,
Insights, Receiver groups (Contact points until 2026-12-22), Mute schedules, Notifications — a page per rule at `/alerts/:id`, and the
editor at `/alerts/new` and `/alerts/:id/edit`; and one of ours, the template catalogue, Browse
Templates, at `/alerts/templates`. It answers "what is firing, why, and who was told",
and lets a rule be made from wherever a problem is noticed. It keeps production's journey and URL
dialect and renames only labels — the Errors and Browser method.

The study, the plan and the design live in `docs/alerts/`: `reference/production.md` (what the
production module does, its 19 journeys and 47 defects R1–R47), `PLAN.md` (the phases, as built)
and `DESIGN.md` (decisions D1–D18, signed off 2026-10-15, binding). What follows is what is worth
not re-deriving.

## Production's dialect is the state

- **Paths and keys stay production's**: `?tab=` takes `alerts`, `alert-stats`, `receiver-groups`,
  `mute-groups`, `alert-logs`; `rule_id` filters the notification log; `alert_id` names the
  instance a notification links to. `utils/alertsUrl.js` reads and writes them, with the facets
  (`ALERTS_FACET_KEYS`), spaces as `+`. A link from production opens the same view here.
- **Create-from-context travels as app state, not the URL** (sign-off Q8): `openLink({ view:
  'alertEditor', … })` puts the payload in App state with a nonce and navigates to `/alerts/new`;
  the editor reads it once. A URL that carried a query and thresholds would be a second, longer
  dialect for the same thing.
- **No data router**, so there is no `useBlocker`. A dirty editor guards leaving through
  `utils/leaveGuard.js` (App's sidebar, Home and logout ask it), `beforeunload`, and Back (it pushes
  a duplicate entry and steps back over it), all in `hooks/useLeaveGuard.js`. An edit opened from the
  rule's page goes back to that page when it is saved or left by its crumb (`{ back: true }`), so the
  rule is not in the history twice. The question is drawn over an open drawer, and there is one at a
  time: asked while the drawer is asking its own, it takes that one's place (`AlertDialog`).
- **Deleting a rule from its page goes back to the list it was opened from**, with its search.
  Opened from anywhere else, the list takes the page's place, so Back never lands on the rule that
  is gone. The list's links hand the page their address in the history entry (`location.state.from`).
- **A form outlives its rule.** Deleted in another tab, the rule's open form keeps what was typed,
  and Save says it was not saved, because it has been deleted (`useLastKnown`). "Alert not found" is
  only for a rule that is not there on arrival. A second press of Save, while the first is still
  leaving, does nothing.

## One store, production-shaped, holding only the viewer's edits

- **The seed is rebuilt on every load**, relative to `BASE_TIME`, so "snoozed 19 minutes ago"
  stays 19 minutes ago. What is saved (`localStorage`, versioned by `SEED_VERSION`, sign-off Q9) is
  only an overlay of edits keyed by id. Saving the whole state would freeze the seed's relative
  times at the moment of the save.
- **Every action returns its own undo** (`utils/alerts/store.js`), or null when it changed
  nothing, which is how a toast never claims a success that didn't happen. An undo leaves alone an
  item somebody has changed again since, in this tab or another: it would take that change with it,
  and says "Not undone: it has been changed since."
- **One store behind every caller** (`useAlerts`, `useSyncExternalStore`), so an edit on the rule
  page is there on Home and on the service page without a refetch.
- **SLO burn-rate rules are derived, not stored** (`ruleDefsFor` adds them from the SLOs), which is
  why they can be listed and snoozed but not saved (D18).

## One evaluator answers the history, the preview and the charts

- `data/alerts.js` runs Prometheus's state machine (pending → firing, `for`, resolve) over an
  8-day horizon on ticks aligned to the epoch. A rule's checks are `max(15 s, its interval)` apart.
- **A rule's chart reads the evaluator**, at each bucket's close on the rule's own schedule, the
  newest bucket at now, rounded by the same `reading()` as the alert values. A chart drawn from the
  raw series instead disagreed with the chip beside it by a tick.
- **The editor's preview runs the saved rule's evaluator** (`previewRule`), so "would have fired 4
  times" is the answer the rule's page gives once it is saved.
- Two bindings feed it: profiles (the seeded rules and Quick models, calibrated so Last 1 hour
  matches `services.js`), and Explore's engines (`data/alertsEngine.js`, 6-hour chunks aligned to
  the epoch) for any other query typed into the editor.
- **A count of spans is sampled; a counter is not.** The event store keeps 24 rows a bucket, so a
  count of one exception there is sparse — and at some load times empty for a whole hour, while
  the Errors drawer beside it counts hundreds. "Alert on this error" therefore watches the metric
  counter `cube_apm_errors_total` for that service and exception, as errors a minute, which reads
  at every minute and follows the same incident as the Errors page's figures. The design named
  the Traces source; the fake-clock sweep across a day is what showed the gap.

## Colour

- `statusForAlertState()` and `statusForDelivery()` in `status.js` are the only way an alert state
  or a send becomes a colour (rule 1). A firing alert with no severity label is a warning
  (sign-off Q2). *Revised 2026-12-02 (the user's calls):* the chip's word is Firing, Pending or
  Normal, and every Firing chip is red, a warning one included; the severity is in its title, and
  values and timeline bars keep amber for a warning (`AlertStateChip`, DESIGN.md D1).
- **States someone may have to act on are solid** (critical, warning, pending, rule error); OK, no
  data and paused recede to a tint. On a solid fill the ink holds 4.5:1: the darkest ink on the
  dark theme's bright red and blue and on amber in either theme; white on the light theme's deeper
  red and blue, and on slate.
- Series use the chart palette (rule 2). Selection uses the brand tint, never a status hue.

## The Rules tab

- **What is firing comes first**: the list sorted worst first. *The timeline stood above the
  list until 2026-12-17, then moved under Insights' figures (the user's call, D4 revised), until
  it was dropped altogether on 2026-12-28 when Insights became one searchable table; on Rules a
  calm day is one line with no "Show timeline", and while a rule fires and the data is fresh nothing
  stands between the create-rule banners and the list (a failed refresh's stale line still does).* Until then: the
  timeline above the list, there while an unsilenced rule
  fires, headed "Recent Timeline" with the range in short ("Last 1 hr") and a chevron; how many
  lanes reached critical and warning sit on the legend, "Critical (7)" and "Warning (8)" (they were
  on the head until 2026-12-02, the user's call). The whole head is the button that folds the timeline to
  it. It arrives folded (2026-10-24; open only when a quiet day's "Show timeline" brought it), and
  the fold is not remembered. "Drag across to zoom" moved to that line's title. The list is
  sorted by severity (rule 3), so the worst rule is the first row, and within a state by how far
  past its threshold each rule reads. It is one list (2026-11-24; it was grouped by each rule's
  group): a rule's group is the first tag on its expanded row, and the Group facet narrows to one.
  A pin right after a row's state chip moves that rule to the head of the list, the pins worst
  first among themselves. The pin belongs to the viewer: it is kept in this browser
  (`utils/alerts/pins.js`), production has none. Paused rules are listed after every other rule
  (folded into one line at the list's end until 2026-12-02, the user's call), and rows expand in place as
  production's do (sign-off Q5); the name stays a link. The band's state pills and worst-incident banner were removed on
  2026-10-21, as was the Rules tab's "23 · 12 firing" count: the State facet and the first row
  already said the same.
- **View, Edit, Notification history, Snooze and an Actions menu per row**, in that order (the
  user's), replace production's seven icon-only controls (R11). Every one is an icon, its name in
  `title`/`aria-label`; Actions is a vertical ⋮ (2026-12-03; it carried its word until then), and
  Notification history left it for its own button the same day. Snooze is on every rule (the user's call): a quiet
  one can be snoozed ahead of trouble; a paused or read-only one shows it disabled, saying why. *Revised 2026-12-02 (the user's call):* Pause/Resume, which stood beside
  Snooze from 2026-11-26, is back in Actions, and Edit left the menu for a button of its own, with
  View (the rule's page, an eye) beside it (an SLO rule has no Pause or Edit; its SLO configures it, D18).
  An item a rule does not allow stays, disabled, with the reason as its title.
- **Two ways to make a rule open the tab**, side by side above the rules (above the timeline until 2026-12-17): "Create a rule from a
  template" (white; a link to Browse Templates) and "Create a rule from scratch" (the
  brand's blue; a blank editor). They replace the toolbar's
  New rule button, removed on review (2026-10-23): the toolbar is the filter bar. *Revised
  2026-11-26:* the search bar is the shared `QueryBuilder` (`AlertsQueryBuilder`, reused as Errors
  does), and the rail and the bar are one selection (15 filters + four quick chips,
  `alertFilters.js`); facets and search unified. *Revised again 2026-12-02 (the user's call):* the
  bar is the shared `TableQuerySearch`, the same field as Home's services search, with `name:`,
  `group:`, `service:` and `label:` in `?q=`; the list is what the rail keeps that the search also
  matches (DESIGN.md D3). *Revised 2026-12-02:* Alert name left the rail
  (the user's call): the bar's typed words and `alert:` already searched names; old links still filter (keys folded, `svc`/
  `severity` read past). With no rules at all, the empty state still offers New rule, and `n` still
  starts one.
- **Templates live on their own page**, Browse Templates (below). The drawer that held them
  first (2026-10-26) came out on 2026-11-04: a catalogue of 37 wants a page's room, a link, and
  Back.
- **No row selection, no bulk changes.** 7b built them — a select box per row and a bar that
  paused, snoozed, moved, re-routed or deleted the selection as one change with one Undo — and on
  review (2026-10-23) they came out, with the count line above the rules. A rule is changed from
  its own menus, or its editor. Nothing sits between the toolbar and the rules.

## The rule page and the editor

- **The rule page explains before it asks**: a banner with the condition and the value against
  it, threshold bands on the chart, the state strip, the instances, and handoffs (traces, logs,
  errors, the service, Explore) that all go through `openLink`, as Errors' do. The banner is
  the top of Overview since 2026-12-22, not over the tabs, and the head names no group (the
  crumbs do; the user's calls, D5 revised).
- **Where a reading has no multiple of its threshold, the page says the condition**: "0 now,
  critical when equal to 0", in the banner, on the Now card and in Home's nudge. Nothing is a
  multiple of 0, which is what a monitor's rule waits for, and a quiet rule has nothing to be a
  multiple of. A rule made from one monitor goes further, since its 0 is only a code for down:
  "Payment API health is failing its checks."
- **Now is what the rule reads now, in trouble or not** (2026-12-29). The evaluator hands over
  every series' reading (`readings`, ours), so a quiet or a paused rule has a figure on the card
  and in the Instances tab, the one its legend shows at a range that reaches now; until then both
  read the worst open alert, and a quiet rule had a dash. It comes from the evaluator, not from
  where the chart's line ends, because a past range ends on an older reading. With several series
  the card takes the worst by the rule's own condition: the lowest under "below", the nearest
  under "equal to" (`worstReadingFirst`, which orders the alerts and the instances too). A dash
  now means the query returned nothing, or could not be read.
- **An alert is known by the labels its query gave it** (`seriesLabels`, ours, on every alert the
  evaluator writes). A monitor's series carries the monitor's `group`, and the evaluator writes the
  rule's own `group` onto the same alert, so telling them apart by leaving `group` out made one
  failing monitor two rows, one Firing and one Normal. An instance, its line in the legend and a
  notification about it now share one name. A real alert has no such field; it is read the old way.
- **What began with the minute in progress is in the page's events.** A range ends on the minute,
  so a rule that went pending with it read Pending over "Nothing happened to this rule". Recent
  events and Incidents count it (`stretchesToNow`); the state strip, which ends where the range
  does, has no width to draw it in.
- **Since is when a row began to fire**, in Instances as in the banner, not when it went pending.
- **An SLO's rule names the budget it burns**: "Error budget burn rate" or "Latency budget burn
  rate", and its line is the endpoint's. An endpoint can have both, and they read alike before. Its
  hand-offs do not follow the word: either budget's evidence is all of the endpoint's traffic.
- **The editor is a stepper** of production's four stages in one panel: a bar of the four across
  its top, drawn as the user's reference draws one (since 2026-12-17): each step's mark leading its
  column, and under it "Step N" and its title (where it stands, Completed, In Progress, Pending or
  "N to finish", a screen reader's and the hover title's since the user's call the same day; a
  step not showing with something left in it shown rings its mark in critical with a "!"),
  steps 1 to 3 sharing the width and the last as
  wide as its words (no summary of what a step holds; with the panel under 640px, the marks and
  lines alone, the panel's width deciding rather than the window's), and one step showing under it
  (`EditorStepper`) — D6 as revised 2026-11-11, 2026-12-16 and 2026-12-17; it was first one page of
  open sections, then a vertical stepper beside a preview that stayed in view on the right. The
  steps open in order (since 2026-12-17; until then any step opened from the bar, in any order): a
  step ahead of the one showing opens from the bar once every step before it holds nothing
  missing, the steps ahead are locked (the pointer refused, naming the step to finish first; a done one faded), going back is
  always open, and Continue stops at the first step with something missing (the step showing,
  unless an earlier one has been emptied since), says what (to a screen reader too, from a live
  region), and focuses the first of it, on the control that takes its value. While it cannot go
  on, Continue (and Save on the last step) looks off, as the app's disabled primary (`GrayText`
  in forced colours), its hover title saying what is left (a query a parser refuses by the
  parser's reason, without the whole query its words quote); it
  stays pressable (`aria-disabled`), a press answering as above. The
  group is the first of step 2's tags, its key fixed (it had a field of its own). Check every,
  Fire after and Re-notify every stand in step 1 under the thresholds since 2026-12-22, the
  steps called Query & evaluation and Details (the user's call; D8 revised). Step 3 is
  production's "Receivers" in its words and journey (the user's call, 2026-12-17; D9 revised):
  Custom or Receiver Groups with Add more and Remove, a chosen group's receivers read-only (since
  2026-12-18, the user's call, a line each under the group's own row, their cards behind "Show
  receiver settings", a rule's own cards titled "Receiver 2 · Webhook · host"), cards
  led by "Receiver Type" with Test and Delete, "Add Receiver", a new rule on one empty Webhook
  card, and "Notification Grouping" On | Off; it was "Notifications", a contact-point
  multi-select and a one-off destination. The receiver group drawer (the Contact points tab until 2026-12-22, the user's call; D9 revised) shares the card; in step 3 every field takes the card's width (since 2026-12-22, the user's call), in the drawer they keep theirs. "New receiver group" on step 3's first row opens that drawer over the editor and chooses what it saves for the rule, keeping Custom's typed receivers (since 2026-12-22, the user's call; D9 revised). A clone starts
  without its source's summary and runbook, which the editor no longer shows or sets. The line on from a step fills once it is complete. Above it, a row with the rule's
  name (flush under the page bar, with no rule between them since 2026-12-17) and, at its right where Cancel and Save stood until 2026-12-16, the preview folded (opening, without taking focus and ending above the thresholds, as a
  threshold value takes focus since 2026-12-18, the user's call): a box
  with the verdict ("Would have fired twice · 13m", firing now and at which tier when the range
  runs to now, a suggested threshold) and an eye, struck through while open (a chevron until 2026-12-17), that opens the chart in a layer over the steps (`HeadPreview`); the
  box and the layer keep the last answer, dimmed, until the next one comes, and say it aloud once. Under the row, a banner
  with the rule as a sentence; for a rule started from a template, a block that says whether it
  still runs on the template's settings and lists what moved off them. A rule started from
  scratch shows the sentence only once its first step is complete (2026-12-16). The way out is the
  crumbs and Back, guarded; the one Save ends the last step. It reuses Explore's `MetricsEditor` and
  `LogsEditor` and their models, so every entry point's payload is an Explore-shaped model the
  editor already reads.
- **Save always answers**: with something missing it lists what, each item moving focus to its
  field, or, once the list has taken you back, to the first missing field of the step holding a
  later one back; saved, it lands on the rule's page.
- Insights' Tune opens the editor with focus on the thresholds, where the preview already offers
  one for the same range; since 2026-12-16 the offer shows in the head's folded preview
  ("Suggests 100 ms"), and Use is one click into it. It is a boxed icon at the row's end (a wrench,
  as the Errors table's actions are; 2026-12-28), named by title and aria-label; an SLO rule's is
  an external-link to its SLO instead.

## Entry points in

Each builds its payload in `utils/alerts/editorPayloads.js`, beside the others:

| From | What opens | Why so |
|---|---|---|
| A service card's ⋮ → Create Alert | Quick model of the card's metric, at the `status.js` thresholds that colour it, `>=`; named and filed with the service's other rules | The rule fires exactly when the card turns amber or red; a model, never a raw query, so production's `$__…` placeholder trap cannot happen |
| An Infrastructure host's CPU chart | Advanced `system_cpu_utilization × 100` at the host table's 70 % / 85 % | The metric Explore reads |
| Logs and Traces bars | The bar's LogsQL, plus `\| stats count()` when it has no pipe | What production does |
| Errors drawer → Alert on this error | `sum(rate(cube_apm_errors_total{service, exception})) * 60` as an Advanced model, above 1/min for 2 minutes, read as "JedisPoolException rate" | A quiet hour ticks at a fraction of one a minute, the incident at dozens; see "A count of spans is sampled" |
| Explore → Create alert | The active tab's model while the chart still draws it, else the committed query in Code | `committedQuery()` is a `{ datasource, query }` pair; only its query is compared or sent |
| Home | A nudge about the worst firing rule — its name, its value against its threshold (or the condition it met, where there is no multiple) and for how long, Open rule; nothing while nothing fires | A firing incident was a module away. A quiet tinted card, not a red bar: the table below already leads with the incident. An alerts pill, a coverage line and Home's summary strip came out on review |
| Service settings drawer | The drawer's mock Alerts tab is now the service's rules plus Create | Create offers what the service lacks — error rate, then p90 latency, then throughput — never a copy. A "6 rules · 5 firing" header link came out on review |

Mobile Traces lists the item disabled ("Mobile alerts aren't available yet"; deferred at
sign-off), and Browser cards say browser metrics come later.

## Keyboard and focus

- `/` searches, `n` starts a rule, ↑/↓ move between rows, Enter and Space expand, Esc closes.
- **Focus never drops to the page when its control leaves**: a row paused into its fold or deleted
  hands focus to the row that took its place, a deleted contact point or schedule to the next one
  (`shared/useFocusHandoff.js`), and PagerDuty's connect swap to the new state. A destination card just added takes focus at its
  first field, and a Save that can't go through — in the editor or either config drawer — moves
  focus to the first thing left to finish.
- **⌘Z (Ctrl+Z) undoes** while an Undo toast is up and focus is not in a field. The toast sits
  after the whole page in tab order, so its button cannot be reached in the 4.5 s it shows.
- Seg-toggle radio groups are one Tab stop with arrows between options (`radioGroupKeyDown`).
- **Narrow windows**: the tab strip tightens below 1100 px and drops its icons below 860 px; the
  Insights' table fits its card and wraps rule names, so Tune stays in
  view.

## Browse Templates

`/alerts/templates` (`AlertTemplatesView.jsx`, 2026-11-04; the catalogue is
`utils/alerts/ruleTemplates.js`, the URL `utils/alerts/templatesUrl.js`).

- **Two layers, no third.** Layer 1 is the Domain, the area of the stack; layer 2 the
  Sub-domain — the integration, named as the Infrastructure page names it, or, for our own app,
  the platform module. In scope: APM (Services, Errors, Mobile, Browser), Cloud & Hosts (Host),
  Containers & Kubernetes (Kubernetes), Databases (MySQL, PostgreSQL). "K8s", "Postgres",
  "RDS" and the like are aliases, not names. The service or host a rule is about is its filter or
  split, never a layer. The rail is a tree of accordions, as the Infrastructure page's AWS, GCP
  and Kubernetes sources are (2026-11-05; the rail first listed every Sub-domain open under a
  "Categories" label): All templates at the root, the Domains under it by name alone, each
  Domain's Sub-domains under that with their marks, 12px further in each time. A chevron opens and closes its row, any number
  open at once; choosing a row shows its templates and opens it; every row opens with the page
  (2026-11-11; first only the Domain in view did), and one the viewer closes stays closed. → and ← open, close and step in and
  out, beside ↑/↓, Home and End.
- **One home, other parents.** A template is counted once, at its home; another parent lists it
  after its own. The card's path ("APM · Services") names its home wherever it is listed; the
  "From …" / "Also in …" line of links came off the card on review (2026-11-05). Hosting
  (self-managed, AWS, GCP, SaaS) is a badge on the card, not a layer.
- **Finding one.** The search reads the name, the full alert name, the Domain and Sub-domain and
  their aliases, the definition and the tags, every word. Problem type, data source and urgency
  are filters. Scope, search and filters live in the URL (`sub`, `domain`, `q`, `type`, `source`,
  `urgency` — never `service`, `category` or `host`, D14), written with replace. `/` reaches the
  search. A view emptied by a search or a filter names what emptied it and offers the matches
  elsewhere. The data source filter offers only the sources some template reads (no Traces yet).
- **The card.** The title is "Subject + state", 45 characters at most; the full alert name adds
  the Sub-domain ("MySQL: Connections near limit"). The definition is one line: what it alerts on,
  with its figures and how long it holds. Why it matters came off the card on review
  (2026-11-04); it is still the rule's description, and the search still reads it. The tags: urgency (High as a firing
  critical, Medium as a firing warning, through `statusForAlertState`; Low neutral), problem type,
  data source, hosting and what it waits on. The system ID
  (`<home>.<slug>`) is not on the card (removed on review, 2026-11-04): it is the rule's
  `template` tag, and the search still finds it. "Use template" is the card's one control, at the
  foot's right, named with the full alert name (MySQL and PostgreSQL share titles), and its
  `::after` covers the card; the In use pill and the urgency tag sit above the cover, so their
  tooltips show. A card in use names its rules to a screen reader on the button too. A blocked
  card's button reads "Not available yet", with the reason to its left as its description.
- **Use template** opens the editor through `openLink` with the template's payload, its full name,
  the Sub-domain as folder, a per-series summary (`{{ .Labels.service }} is failing {{ printf
  "%.2f" .Value }}% of requests`: the labels the query keeps and the value, never the thresholds,
  which a tune changes and the notification states anyway), why it matters as the description,
  and a `template` tag carrying its system ID. That tag is how a rule made from it is known: such a rule, or one
  running its query unchanged, marks the card In use. The editor's crumb leads back here (and its
  Cancel did, until 2026-12-16).
- **37 templates**: Services 9, Errors 4, Mobile 2, Browser 2, Host 6, Kubernetes 6, MySQL 4,
  PostgreSQL 4. Every query was drafted and probed against the demo's data at 24 local times,
  then re-swept and critiqued by a second, independent reviewer per group, then reviewed again
  as a whole (2026-11-04): 20 read data, none fires before the payment incident over a day, and
  the 11 whose data moves with the incident catch it (the tests re-check both at 54 times of
  day); 15 wait on a source the demo lacks and say which — the RUM page views, JavaScript errors
  and page timings Browser's two Logs rules read, host memory states and filesystem metrics,
  kube-state-metrics, mysqld_exporter, and the PostgreSQL integration (not connected on the
  Infrastructure page); 2 cannot be used yet and say why — Mobile, because Mobile alerts are
  deferred (Q6). Usable ones list first.
- **Choices the reviews made.** Host CPU keeps the platform's 70% and 85% on the Infrastructure
  page's own Create-alert query (the profile-bound seed query reads the Infrastructure page's
  always-hot hosts at 89% and would fire all day). The splits finer than a service — an
  endpoint's error rate and p99, a version's error rate, a host's — need 10 requests a minute now,
  so one failed or slow request on a quiet route cannot page. The endpoint p99 also sets `/batch`
  routes aside, slow by design; the endpoint error rate does not, so a failing batch route still
  pages. Of the ratios against an hour ago, average latency needs 10 requests a minute in both
  hours; calls to a dependency are counted per request the service served, so a traffic ramp is
  not a surge, and need 6 calls a minute an hour ago and 10 requests a minute now; memory and
  network divide by what a host in service never runs near zero. A host's error template watches
  its excess over its own service, not the same 1%/3% again. The log and event templates sit
  above the busiest quiet hour, because sampled log counts swing with the time of day more than
  the incident moves them. The second review swapped disk I/O queue depth for "Metrics have
  stopped arriving" (a host that dies goes silent on every other host rule) and PostgreSQL
  deadlocks for "Server is unreachable", MySQL's twin; it moved MySQL's connections from the
  demo's thread count against MySQL's default 151 (not RDS's) to mysqld_exporter's share of
  `max_connections`, and Browser from blocked to waiting: its rules are Logs rules, which run.

## Loading

The four pages load apart from the main bundle — production's three in chunks totalling about
233 kB (79 kB gzipped), Browse Templates in its own of about 49 kB (14 kB), reusing the editor's
`editorDraft` chunk — behind `AlertsPageSkeleton` in each page's shape. The data module itself is in the main bundle,
because Home and the service page read `useAlerts`.

## Where it deliberately differs from the original

Labels, not paths: Rules / Insights / Receiver groups / Mute schedules / Notifications. Severity
order instead of alphabetical; firing first; paused folded. Every control labelled. SLO burn-rate
rules are left off the tab (2026-11-26): they belong to their SLO (D18). Every change confirms in a toast, the reversible ones
with Undo; deletes say what they do. A contact point in use says why it can't be deleted and
lists the rules and the SLOs that still send there. An SLO is one user however many rules it
generates, and counts with its alerts off, because it keeps its receivers. Insights is one searchable table of every rule (2026-12-28; the shared query field, as the
services table has it, in place of the All/Flagged toggle and the timeline): it flags always-firing,
flapping and never-fired rules as searchable tag chips, each offered Tune. Its summary strip is the
service page's scorecard row (`KpiCardRow`), bare label and figure. Between the strip and the table
sit two ranked bar lists (2026-12-29): Most incidents (the five noisiest rules) and By group (each
group's firing time rolled up across its alerts), their bars the brand blue the table uses, never a
status hue. The notification log says which event each send was and why a held or failed one was.
The editor is a stepper with a live preview folded into its head. Create-from-context prefills thresholds, name and
group; production prefills none. Templates have a page of their own, with two layers instead of
a category per Kubernetes object and placeholder "Dummy" ones, and a template says whether a rule
already uses it. Nothing waits for a Search click (rule 5).

## Known gaps

- **Explore can't read #437's query**: `(x default 0)[5m]` doesn't parse in Explore's PromQL
  worker. The editor reads it with the same parser, so editing #437 keeps steps 2–4 locked until
  the query is changed (since the steps open in order, 2026-12-17).
- **The mock rewrites delivery history from today's routing**, so fixing a broken webhook reads
  "Sent" at once.
- **A mute schedule has no Rules filter**; its "Used by" lists the rules as links.
- **A week's Insights have no comparison**: the previous week is past the 8-day horizon.
- **The log's payload is reconstructed** from the row, and the log scrolls sideways below about
  1,000 px rather than drop its Why column.
- **Insights leaves out a stretch that began with the minute in progress**: its incidents and
  firing time end where the range does, so the rule's own page can count one more.
- **A changed receiver group drawer does not stop Back by itself**: opened from a rule form with
  no change of its own, what was typed in it goes without a question. Escape and Cancel ask.
- **The mock's now is fixed at load**; a reload re-anchors it and draws new jitter.
- **A contact point in use can't be retired in one step**: Delete waits until no rule or SLO sends
  there, and moving them means editing each (bulk changes were built and removed on review).
- **App-wide, not Alerts'**: focus lands on the page after a route change and there is no skip
  link; a facet group's header collapses on click only; the toast's 4.5 s does not pause on hover.
- **Waiting on other work**: the Mobile datasource.
- **Browse Templates' gaps**: Redis has no Sub-domain, so its connection templates have no home
  (the pool-exhausted log template is the only Redis-facing one); there is no dependency-side
  error or latency template, because client calls carry neither in the store; LogsQL cannot
  compare with a baseline, so "a new exception class appears" stands as the pool-exhausted
  message match; the Infrastructure page's MySQL shows connections, slow queries and replication
  lag from its own profiles while the store holds only the demo's own thread count, so those
  templates say they wait on mysqld_exporter. The ratios against an hour ago resolve on their own
  an hour into a lasting regression, when the baseline catches up; "Memory is climbing" catches
  growth over 15% in an hour, not a slow leak (a `predict_linear` template would). Replication
  that stops outright reads as no lag, or no series, and has no template yet.
