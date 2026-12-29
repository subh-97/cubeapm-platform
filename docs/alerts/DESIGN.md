# Alerts — design direction

Companion to [PLAN.md](PLAN.md) (the phases) and [reference/production.md](reference/production.md)
(what the production module does, studied on 2026-10-15).

**Status: signed off on 2026-10-15** (answers under "Decisions taken at sign-off", at the end).
This file is now binding the way `docs/explore/ARCH.md` is for Explore: where it and the reference
disagree, this file wins; where it is silent, follow the reference.

Each decision says what production does, what we considered, what we chose and what it costs.
Figures in the sketches are illustrative; P1's data tests fix the real ones.

## What stays exactly as production has it

Everything a link, a habit or the backend can see. This is the Errors and Browser method: keep the
journey and the dialect, rename only labels.

- **Paths and keys.** `/alerts`, `/alerts/new`, `/alerts/:id`, `/alerts/:id/edit`; `?tab=` with the
  values `alerts`, `alert-stats`, `receiver-groups`, `mute-groups`, `alert-logs`; `rule_id` (the
  notification log's rule filter); `alert_id` (the instance a notification links to); `time`.
- **The editor's four stages, in order:** Query → Settings → Receivers → Mutes & Permissions, and
  what is inside them: Static / Anomaly; Metrics / Logs / Traces / Mobile; Quick / Advanced / Code
  and Builder / Code; the six static operators and three anomaly operators; the option lists for
  evaluation interval, wait-for and repeat-after; the seven receiver types; the snooze presets
  (5m / 15m / 30m / 1h / Custom); the notification statuses (SUCCESS / ERROR / MUTE / SNOOZE).
- **The object model and its field names** (rule, receiver group, mute group, silence, alert log).
  The prototype's data module returns production-shaped JSON (D15), so wiring the real backend
  swaps a source rather than rewriting a page.

## Rules that apply throughout

CLAUDE.md's six, as they land on this module:

1. **Colour goes through `status.js`.** A new `statusForAlertState()` (D1) is the only way an alert
   state becomes a colour.
2. **No status hues on series.** A query's lines use the chart palette. Severity colour is reserved
   for things that *are* a severity: state chips, threshold bands, timeline bars. Production draws
   the rule's series in green; that goes.
3. **Severity first.** Rows sort firing-critical → firing-warning → pending → rule error →
   suppressed-but-firing → OK → no data → paused, and within a state the rule furthest past its
   threshold leads (D3). Production sorts groups alphabetically, which buries the only firing group
   last. (Rows were grouped until 2026-11-24, the groups sorting the same way. A viewer's pins lead
   the list since then, and the order holds within the pins and within the rest.)
4. **Every control has a label.** Production's rows carry seven icon-only controls (a switch and six
   buttons) whose names exist only in hover tooltips. They become a labelled **Snooze** button and a
   labelled **Actions** menu (D3).
5. **Auto-load.** The list, the rule page and the editor's preview load without a click. "Generate
   Graph" becomes automatic on a short debounce, with a manual refresh beside it. *(Since
   2026-12-16 the editor's preview is folded into its head: its answer loads and shows without a
   click, its chart opens with one; D6.)*
6. **Comparison context.** A value is shown against its threshold ("4.7× the 3% threshold") and
   against the previous period; counts of incidents and firing time carry a delta.

## Vocabulary — one word per idea

Production uses three words for suppression (Snooze, Mute, Silence), two for the same delay ("Wait
for", "Wait before firing") and calls a rule page "Alert". Labels change; URL values and API names
do not.

| Production | Here | Why |
|---|---|---|
| Alerts (tab) | **Rules** | The tab lists rules. An *alert* is what a rule raises. |
| Stats | **Insights** | It answers "which rules are noisy"; flags say what to do (D11). |
| Receiver Groups | **Contact points** | A named set of destinations, in plain words. "Receiver" is Alertmanager's term. |
| Mute Groups | **Mute schedules** | They are recurring windows, not groups of anything. |
| Notification History | **Notifications** | Same content, shorter tab. |
| normal (API `inactive`) | **OK** | One word for "condition not met". |
| firing | **Critical** or **Warning** | The state chip names the severity (D1). |
| Wait for / Wait before firing | **Fire after** | One phrase that says what it does. |
| Repeat after | **Re-notify every** | Says what repeats. |
| Notification Grouping On / Off | **One notification for all series / One per series** | Says what each choice sends. |
| Additional Condition (optional) + tag `severity=critical` | **Critical threshold** | It is a second tier, not an afterthought (D7). |
| Health: ok / err | hidden / **Rule error** | Health only matters when it fails. |
| Alert (rule page title) | the rule's name | |

After the renames "group" means one thing, a rule's folder. In production it means four: the rule's
Group, Receiver Groups, Mute Groups and Notification Grouping.

**Durations** are written three ways, one function each, in `utils/alerts/describe.js`:

- A setting reads as production's selects write it: "30s", "5m", "1h30m", "24h", with no spaces
  (`formatDuration`). The chips, the details and the editor's summaries all show settings this way.
- Elapsed time reads as people say it, two units at most: "45s", "13m", "2h 5m", "3d 4h"
  (`formatElapsed`). "Firing for", "since" and a bar's length use this form.
- Inside a sentence a duration is spelled out: "for 5 minutes", "every 1 hour 30 minutes"
  (`durationWords`).

The renames were adopted at sign-off (Q1).

**The tab strip is the service page's.** Alerts uses the same `.card-tab-strip` with icon + label
`.view-tab` buttons that APM & Services and Browser use, not the pill `TabBar` or production's
segmented radio. Before P1 that strip was markup copied into two pages:

- **Browser's** was the complete copy: roving `tabIndex`, arrow keys, `aria-controls` and a
  `role="tabpanel"` body.
- **The service page's** had none of that.

So the strip is extracted once, from Browser's version, into a shared `ViewTabs` component
(`components/shared/ViewTabs.jsx`, with its id helpers in `viewTabIds.js`). It takes
`{tabs: [{id, label, Icon, count?}], active, onSelect, ariaLabel, idPrefix?, tabRefs?, className?}`
and adds an optional count after the label for "Rules 23 · 13 firing". Alerts uses it, and both
existing pages moved onto it, rendering the same markup they did before, pinned in
`sharedUi.test.js`.

**Keyboard navigation comes with `idPrefix`.** With one, the strip is Browser's full tablist: tab
ids, one Tab stop, arrows plus Home and End to move, Enter or Space to open. Arrows only move focus,
because opening a tab is a new screen. Without one, it is the service page's plain strip, unchanged.
Browser (`brw-tab`) and Alerts (`alr-tab`) pass one. The service page does not yet, so its markup
stays identical; giving it the full pattern is a one-line follow-up. The method is the one
browser-page.md calls "Shared pieces extracted for it".

Suggested icons, all from Lucide:

| Tab | Icon |
|---|---|
| Rules | `BellRing` |
| Insights | `ChartColumn` |
| Contact points | `Send` |
| Mute schedules | `CalendarClock` |
| Notifications | `History` |

## D1. The state model, and its colours

Production has one state field (`firing`, `inactive`, `pending`), a separate `status`
(`ACTIVE` / `PAUSED`), a `health` (`ok` / `err`), and suppression that lives elsewhere (silences
and mute windows). It shows only "normal" and "firing", and every firing alert is red.

We read two dimensions, because suppression changes who gets told, not what is true:

- **Evaluation state:** Critical, Warning, Pending, OK, No data, Rule error, Paused.
- **Suppression overlay:** Snoozed (until a time) or Muted (by a schedule, until a time).

| State | From | Status (via `status.js`) | Label |
|---|---|---|---|
| Firing, `severity=critical` | `alerts[].state = firing` | critical | Firing (was Critical) |
| Firing, any other severity | `alerts[].state = firing` | warning | Firing (was Warning) |
| Pending | `state = pending` | info | Pending |
| OK | `state = inactive` | healthy | Normal (was OK) |
| No data | query returns no series | neutral | No data |
| Rule error | `health = err` | neutral, with an icon and the error text | Rule error |
| Paused | `status = PAUSED` | neutral | Paused |
| + Snoozed / Muted | silence or mute window | neutral secondary chip | Snoozed · 23m left / Muted until 07:00 |

**Revised 2026-12-02 (the user's call):** the chip's word is the state, never the severity: Firing,
Pending or Normal, as the State filter reads, with Critical and Warning both under Firing. Later the
same day the colour followed: **every Firing chip is red**, a warning one included (the chip asks
`statusForAlertState` for a firing alert as critical, so it still goes through `status.js`). The
severity is left to the chip's title ("State: Firing (warning)") and to the colours that are not the
chip — an instance's value, the timeline's bars — which keep amber for a warning. This gives up, on
the chip, the severity signal Q2 protected (finding #2: one colour for everything says nothing); it
was the user's call, and is recorded so it is not mistaken for a slip. Paused, Rule error and No data keep
their words: those rules are not evaluating, and Normal would misstate them
(`AlertStateChip`). `ALERT_STATE_LABELS` is unchanged for its other readers.

- **Additive to `status.js`.** `statusForAlertState()` and `ALERT_STATE_LABELS` are added and
  tested like `statusForWebVital` and `WEB_VITAL_RATINGS`. The relabelling follows the same
  precedent. `THRESHOLDS` gets exported, so a rule created from a service card defaults to exactly
  the thresholds that turn that card amber or red.
- **Roll-up uses the alert order, not `worstStatus`.** Instances roll up to their rule in rule 3's
  order (rules rolled up to their group the same way until the list's groups went, 2026-11-24). `worstStatus` ranks healthy above info, so a rule
  with one pending and one OK instance would read OK. For alerts, pending outranks OK. The order
  lives with the alerts model (`utils/alerts/model.js`), not in `status.js`.
- **A rule error sorts above OK.** A rule that cannot evaluate is a silent hole in coverage. The
  summary strip counts it separately ("1 rule can't evaluate").
- **A firing alert with no severity label reads Warning.** "Everything firing is red" is the
  inverse of the review's finding #2: when every alert has the same colour, the colour carries no
  severity. The cost is that production's demo rule shows amber here and red there. Accepted at
  sign-off (Q2).

## D2. The landing: what is firing comes first

Production lands on rules grouped by `group`.

- **Groups sort A→Z and start collapsed**, unless there is exactly one. Inside a group, rules do
  sort firing-first.
- **Firing shows only** as a count per group and a red badge per rule.
- **"Recent Alerts" starts collapsed**, and when its chart arrives late it pushes the table down.
- **Background polls fail loudly but nowhere useful.** The list polls every 30 s on its own timer,
  ignoring the auto-refresh setting beside it, and each failed poll adds a toast.

- **(a) Restyle the grouped table.** Parity, but the triage problem stays.
- **(b) A separate "Firing" tab as the default.** A clean split, but it adds a tab no production
  link knows, and it separates a rule from its state.
- **(c) A "Firing now" band above the rules list.** **Chosen** (Q3).

```
CubeAPM / Alerts                                        [↻ Refresh] [Auto: Off ▾] [Last 1 hour ▾]
[Rules 14 · 4 firing] [Insights] [Contact points 3] [Mute schedules 2] [Notifications]
┌ Firing now ───────────────────────────────────────────────────────────────────────────────┐
│ [2 Critical] [2 Warning] [1 Pending] [1 Rule error] [1 Snoozed/muted] [7 Paused]  ← filters │
│ ▌payment-service error rate — 14.2% now, 4.7× its 3% critical threshold, firing for 13m     │
│ ▌Payments · notified Payments on-call twice   [Open rule] [Failing traces] [payment-service]│
│ Timeline   15:40 ───────────────────────────────────────────────────────────────── now      │
│ payment-service error rate   ·································▒▒██████████████████            │
│ payment-service p90 latency  ··································▒▒█████████████████            │
│ order-service p90 latency    ········▒▒███████··········▒▒█████████████████████            │
└────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Filters ─────┐ ┌ ⌕ [State: Firing ×] [Group: Payments ×]  type a field or a name…               ┐
│ State        │ │ ▾ Payments                                          3 rules · 2 firing           │
│ Severity     │ │   [Critical] payment-service error rate                                        │
│ Group        │ │              Error % > 3% critical, > 1% warning, for 5m · payment-service      │
│ Service      │ │              14.2%  4.7× ↑ vs 0.4% · firing 13m · Payments on-call               │
│ Source       │ │                                                   [Snooze] [Pause] [Actions ▾]   │
│ Notifies     │ │   ‖ 1 paused rule ▸                                                              │
│ Status       │ │ ▾ Checkout …                                                                     │
└──────────────┘ └──────────────────────────────────────────────────────────────────────────────────┘
```

- **Summary counts** use the SummaryStrip pattern from Home (`.summary-pill.*`). Each pill is a
  filter shortcut.
- **One incident banner** (`IncidentBanner`, the style guide's "surface an active-problem
  explanation" pattern) shows the worst firing alert as a sentence: its value against its
  threshold, how long it has been firing, and one-click handoffs.
- **When nothing fires**, the band collapses to one line: "Nothing firing · last alert resolved 3h
  ago." The timeline then opens only on request.
- **Time scope is labelled.** State is always *now*; the timeline, sparklines and incident counts
  cover the picked range. Production's header time picker silently applies to some panels and not
  others.
- **Revised 2026-10-21: no title, pills or banner.** On review, the band's "Firing now" title,
  its summary pills and its incident banner came out. The State facet's counts and the first row,
  sorted worst first, already say what is firing now. The Rules tab's own count ("23 · 12 firing")
  went the same day; the configuration tabs keep theirs. The band is now the stale
  line, and then either the timeline (open while an unsilenced rule fires) or, when nothing fires,
  the one line above. "Updated …" moved to the page bar (D16). With no state left in the band, its "state as of now" label
  went too; the timeline's head names its range. The sketch above predates this. Home's alert card
  still leads with the worst firing rule (`worstFiring`, `bannerFacts`).
  - **Revised 2026-12-17 (the user's call): the timeline is Insights'.** See D4's revision. The
    band is now the stale line and, when nothing fires, the one line above, without its "Show
    timeline"; while a rule fires and the data is fresh, nothing stands between the banners and
    the rules. The band's skeleton (the timeline's three lanes) went with it, so a quiet day's line
    arrives after the first load rather than in a held place (R44 weakened for that one line).

## D3. The rules list

**Frame.** The explorer frame from ErrorsView: a facet rail, a search bar and results. The
benchmark's complaint was that "every offering re-teaches its own filter pattern", and this is the
pattern Logs, Traces and Errors already teach. Rows expand in place, as production's do (Q5).

**Facets.** State, Severity, Group, Service, Source (Metrics / Logs / Traces / Synthetic / SLO;
D18), Type (Static / Anomaly), Notifies (contact point or integration), Status (Active / Paused) and
Suppressed. Facets carry counts and keep values at 0 when a link seeds them, as on Errors.

**Search.** `TableQuerySearch` with `name:`, `group:`, `service:`, `label:` and free text, the same
`field:value` language as Home and Infra.

*Revised 2026-11-26, then 2026-12-02.* From 2026-11-26 the bar was the Logs/Traces/Errors
`QueryBuilder` (`AlertsQueryBuilder`), its chips and the rail one selection, with recents, example
queries and value suggestions. *On 2026-12-02, at the user's request, the bar went back to the shared
table search*: **`TableQuerySearch`, the same field as Home's services search** (`.svc-search`, its
placeholder built from the fields, its colouring, its error timing, applied as it is typed), with
the fields above — `name:`, `group:`, `service:`, `label:` / `label.<key>:` and free text
(`RULE_SEARCH_FIELDS`) — so `?q=` links from before the chip bar read as they did. Its text is the
URL's `q`; the count ("4 of 21 rules") sits under it while anything filters, as on Home. The chip
bar's pieces went with it (`AlertsQueryBuilder`, `useRecentSearches`, the chip ↔ selection bridge, the
bar's field catalog and examples).
**State counts** (2026-12-03, the user's call) sat between the timeline and the list, a tile per state
that searched for it; they were removed on 2026-12-14, again the user's call. What stays is the search
they set: `state:<word>` (critical, warning, pending, error, nodata, normal, off) is a search field read
only when named, so a plain "error" still searches names, and `ruleStateWord` gives it its word.
The bar and the rail are **two filters, applied together**: the list is the rules the rail's
selection keeps that the search also matches. A rail tick writes the search back unchanged, so it
never clears the bar; Clear all (and the empty state's Clear filters) clears both. The empty state
lists the search after the rail's values. The chip bar's `alert=` name filter and the service page's
`svc=` link become the search's words (`pay`, `service:checkout`), so both keep filtering — `svc` had
been read past since 2026-11-26. The rail's 14 filters, each a `control` (the name filter it had
before the bar took names, `alert`, is gone; the rail opens on State and Enabled, then Group — moved
down from the top at the user's request, 2026-12-02):
- **checkbox lists** (`FacetGroup`): Group, State (Firing / Pending / Normal), Health (ok / error),
  Source, Type, Receiver group, Receiver type, Mute group;
- **tri-state toggles** (`FacetToggle`, All then the two values): Enabled (On / Paused, renamed from
  Any / On / Off at the user's request, 2026-12-02), Has receiver, Muted now, Notification
  grouping;
- **a text box** (`FacetText`): Query contains (substring);
- **a section per tag key** (`tag.<key>`): the rule's own labels and its alerts', each value whole
  ("Payment API health" is one value, not three, since 2026-12-28).
Four **quick chips** sit above the list: Firing, Switched off, No receiver, Muted now. There is **no
separate Severity filter** — State is that dimension. Counts still sit over every rule and keep a
seeded value at 0. Old links keep working: the old facet keys fold onto the rail's (`status`→
`enabled`, `suppressed`→`muted`, `notifies`→`receiver_group`, the old `state` values onto State /
Health / Enabled), `alert` and `svc` onto the search, and `severity` and `group_by` are read past.

**Group by.** Group (the default, as production) | Service | Contact point | None. "Service" is read
from the query's `service` matcher using our PromQL and LogsQL parsers. A Code-only rule without one
lands under "No service". Decided at sign-off (Q7): derived only, no service field in the editor.

*Revised 2026-10-21: no Group by.* The control is gone. Grouping is a classification people make,
the group they put a rule in, not one derived from its service or its contact points, so the list
always groups by each rule's own group. The Service facet and the `service:` search still narrow by
service (Q7 stands for those), and an old link's `group_by` is read past. "New rule" is the app's
primary action button, `.hbtn.primary.run-btn`, as Run is on Logs and Traces. *Revised 2026-10-23:*
New rule left the toolbar for two banners above the timeline (above the rules since 2026-12-17, the timeline Insights'), "Create a rule from a template" and
"Create a rule from scratch"; the toolbar is the search alone.

*Revised 2026-11-24: no groups at all.* The list is one list. A rule's group is shown as the first
of its tags when the row is expanded (`group: Payments`), and the Group facet and the `group:`
search still narrow to one. Within a state, the rule furthest past its threshold comes first (the
row's "4.8×"), then the name, so the incident leads its tier; groups used to put it first by sorting
the group with most firing ahead. Paused rules are listed after every other rule; they folded into
one line at the list's end ("‖ N paused rules") until 2026-12-02, when the user had the fold removed.

*Revised 2026-11-24: pins.* Each row has a pin right after its state chip. A pinned rule moves to the
head of the list, and the pinned rules sort worst first among themselves, then the rest worst first.
A pinned paused rule leads with the other pins, like any pinned rule. A pin is the
viewer's own arrangement of the list, like an open row, not part of the rule. Production has no pins
and its API has nowhere to keep one, so pins live in this browser (`utils/alerts/pins.js`, its own
localStorage key, outside the store's overlay of edits) and don't reorder a teammate's list. Unset,
the pin shows on the row's hover or focus, as the Logs drawer's field pins do; set, it stays,
filled in the brand's blue. Pinning or unpinning says where the row went in a toast with Undo (D16),
since the row moves away from the pointer ("Pinned … to the top", "… back in its place by
severity", "… back with the paused rules at the end"). Focus goes with the pin's button, and the
row stays drawn wherever it sorts; from the keyboard the page follows it (an Undo or ⌘Z too), and
from a pointer the page stays put, holding off the browser's scroll anchoring. Deleting a rule
drops its pin, and the delete's Undo brings both back; a new rule never takes a deleted rule's id,
so no pin passes to it. A pin made in another tab arrives through the `storage` event.

*The cost:* a pinned rule at OK sits above an unpinned critical one, so CLAUDE.md rule 3 holds only
within the pins and within the rest. That is the viewer's own choice and is undone by a click; the
incident still leads everything unpinned.

**Row anatomy:**

| Element | Content | Replaces |
|---|---|---|
| State chip | `StatusBadge` with D1's label. A snooze or mute chip sat under it until 2026-12-02, when the user moved it under the name (below) | "normal" / "firing" badge |
| Pin | Right after the state chip: pins the rule to the head of the list (`aria-pressed`) | (none) |
| Name | A link to the rule page (its group is a tag in the expanded row) | plain text |
| Sentence | `Error % > 3% critical, > 1% warning, for 5m`, from `describe.js`, above the raw query | raw PromQL alone in the expanded row |
| Value | `14.2%` coloured by state, `4.7×` threshold, a sparkline over the range, and a delta vs the previous period | `0.29535866` |
| Since | "Firing 13m" / "OK for 3d" / "Last fired 2h ago", small (11px, muted) under the name since 2026-12-02 — a column of its own until then — followed on that line by any snooze or mute chip ("Snoozed · 26m left", "Muted until 19:30"), shrunk to 10px to sit on it | (none) |
| Snooze | A menu: 5m / 15m / 30m / 1h / Custom…, on every rule since 2026-12-02 (firing and pending rows only until then; a quiet rule can be snoozed ahead of trouble, and a paused or read-only one shows it disabled, saying why); icon-only since 2026-11-26, its name in `title`/`aria-label`. Third — View, Edit, Snooze, Actions, the user's order | icon-only "Snooze" |
| View | The rule's page: an eye alone, its name in `title`/`aria-label` (2026-12-02); first of the controls | (the name link only) |
| Edit | A link to the editor, a pencil alone, named in `title`/`aria-label` (2026-12-02; it carried its word for an hour); inert, with the reason, on a read-only rule. Pause / Resume stood beside Snooze as an icon-only button from 2026-11-26 until then, when it went back into Actions | part of the row's switch |
| Notification history | A link to the rule's sends (Notifications tab), a clock alone, named in `title`/`aria-label`, after Edit (2026-12-03; an Actions item until then) | an Actions item |
| Actions | A menu behind a vertical ⋮ alone, its word for a screen reader and the title (2026-12-03; "⋯ Actions ▾" until then): Pause / Resume, Clone, Copy link, Delete… (Edit left it for its own button 2026-12-02, Notification history 2026-12-03; Pause / Resume was out of it 2026-11-26 – 2026-12-02) | the switch and five icons |

- **Paused rules are listed with the rest**, after every other rule. From the first build until
  2026-12-02 they folded into one line at the list's end ("‖ N paused rules ▸"; one per group until
  2026-11-24), since seven of production's nine demo rules are paused (R47); the user had the fold
  removed, so every rule has its row.
- **"Health: ok" disappears.** It appeared on every row in production. Only a failing health
  shows, as the Rule error state.
- **Rows expand in place** (decided at sign-off, Q5; production's behaviour). The drawer we
  proposed was set aside: expansion keeps the rule beside its neighbours, and it is what current
  users expect.
  - **The whole row toggles**, not only the chevron. Production's Collapse is `collapsible: "icon"`,
    so only a small chevron expands it (R12). The row is a button with `aria-expanded`; Enter or
    Space toggles it. The name stays a real link to the rule page, so ⌘-click opens it in a new tab.
    The Snooze and Actions menus don't toggle the row.
  - **The expanded panel is production's details panel, restyled**. It carries everything the main
    platform's panel shows and leads with D3's sentence above the raw query, so a glance needs no
    PromQL and a check still has it (the sentence replaced PromQL outright until 2026-11-26, when the
    query came back under it to match production). *Revised 2026-12-02 (the user's call):* the
    sentence shows only for a rule made from a template, as "From templates, alert when…"
    (`ruleDescription`, keyed on the `template` label Browse Templates puts on a rule); a rule
    written from scratch opens on its source and query. The rule page's head leads the same way;
    the editor keeps the bare sentence, since it has its own "From template ·" line. Seven seeded
    rules are a template's rule — 501, 506, 511 and 512 (Error rate is high) and 502, 505 and 507
    (p90 latency is high), same thresholds and hold — and carry its label, so those two cards read
    In use, and the editor opens them on its "moved off the template's settings" block: each is the
    template narrowed to one service:
    - source and type;
    - what it watches, a row per scope under its own label — Service, Endpoint, Host — each a chip
      (on the row, under the name, until 2026-12-02, when the user moved them here);
    - the raw query (mono, as production shows it);
    - Check every / Fire after / Re-notify every;
    - notification grouping, On or Off;
    - Notifies: a line per contact point, its name then each destination as a chip with its own
      integration's mark — every Slack channel, and every email address apart, though production
      keeps them comma-separated in one `to` — then the rule's own (one-off) destinations. It sat
      in the row, under Since, until 2026-12-02, when the user moved it here: the row had room for
      one name, and a contact point can hold several channels and addresses;
    - Mutes (the label was "Snoozes & mutes" until 2026-12-02), with the time left on each; a
      snooze still lists here, its chip saying Snoozed;
    - tags, the rule's group first;
    - "last evaluated" (R8).
  - **Alerts past two fold** (the user's call, 2026-12-03): the first two show, with Show all ⌄ at
    the head's right (Show less ⌃ to fold them again); opened, the list stops at its fifth row and
    scrolls the rest.
  - **Instances follow**, one row per label set: state chip, distinguishing labels, value against
    threshold with a sparkline, since. Production's "Traces ↗ / Logs ↗" handoffs move onto these
    rows, opening in place rather than a new tab.
  - **The panel's footer** has "Open rule", "Notification history" and "Open in Explore".
  - **More than one row can be open at once.** `rule_id` in the URL expands that rule and scrolls
    it into view, as production does.
  - **The cost:** a long panel pushes the rows below it down. (Sticky group headers kept the
    place until the groups went, 2026-11-24; the open row's own background marks it now.)

## D4. The alert timeline, which replaces "Recent Alerts"

**Revised 2026-12-28 (the user's call): the timeline is dropped from the UI.** It stood above the
Rules list, moved under Insights' figures on 2026-12-17, and came off the page on 2026-12-28 when
Insights became one searchable table (D11 revised). `AlertTimeline` and `useOpenRule` remain in the
tree, rendered by nothing, should a lane view be wanted again. The firing intervals it read still
feed the Insights table and the notification log (D15).

Production stacks the count of firing alerts per rule into an area chart, with a searchable legend.
It answers "how many" but not "which, when, and together with what". Its y-axis is a count
labelled 0.2, 0.4…

**Here it becomes swimlanes:**

- **Lanes and bars.** One lane per rule that fired or pended in the range; a rule with several
  firing series expands into one lane per series. Bars mark firing intervals in the severity
  colour, pending stretches are hatched info, suppressed stretches carry a neutral overlay, and
  small ticks mark notifications sent.
- **Reading a bar.** Hover shows start, end, duration and peak value. A click opens the rule page
  with `alert_id` set and the range focused on that bar.
- **Shared mechanics.** Drag zooms through `useTimeFocus`, as every chart does. Lanes sort by
  severity, then start time. Five lanes show (eight until 2026-10-21), then "Show N more" from the
  series budget, and "Show less" back to five.
- **Severity colour is legitimate here.** The bars are states, not series identities: the same
  reasoning as Home's health strip.

The cost is a new component, plus firing intervals from the data layer. The Insights table and the
notification log are built from those same intervals, so the three can never disagree (D15).

- **Revised 2026-12-17 (the user's call): the timeline moved from the Rules tab to Insights.**
  - Production: "Recent Alerts", the stacked count, sits on the alerts list above the rules.
  - Options: (a) keep it above the rules, folded; (b) move it to Insights, where the range's
    history is; (c) both.
  - Chosen (b), the user's call. In Insights it stands under the four figures and over the table,
    open on arrival (folded on Rules, where it competed with the list), and holds every rule that
    fired or pended, its SLO rules too, as Insights' table lists them (Rules leaves them out, D18).
    A bar still opens its rule focused on that stretch and a drag still sets the page's range
    (`useOpenRule`, shared by both tabs). Its styles moved to `alert-timeline.css`, which the
    component brings.
  - The cost: the Rules tab no longer shows when things fired, only what fires now; seeing the
    stretch of an incident beside its rule takes a tab change, or the rule's page.

## D5. The rule page

Production's rule page has:

- the title "Alert", not the rule's name;
- the expanded-row summary, now with "Condition: greater than 0.1";
- a read-only query panel whose tabs cannot be clicked;
- a chart with the series in green, only the primary threshold drawn in red and a legend entry
  named "-";
- a "Common:" line.

Its ways out are small and conditional:

- a "Traces ↗" or "Logs ↗" link on an instance row, which opens a new tab at ±5 minutes around
  the alert, for APM-metric and log/trace rules only;
- a "details ↗" icon in the legend, for Quick-model rules only.

It shows no firing history, no notifications, no "firing since" and no last-evaluated time. A
notification's `?alert_id=` link does not highlight the instance it was about; production reads
`notifyTime` and `incidentTime` from such links but ignores `alert_id`.

```
CubeAPM / Alerts / Payments / payment-service error rate          [↻] [Auto: Off ▾] [Last 1 hour ▾]
[Critical] payment-service error rate                    [Snooze ▾] [Pause] [Edit] [Actions ▾]
Error % of payment-service > 3% critical, > 1% warning, for 5m · every 1m · Payments · Payments on-call
▌Firing for 13m. 14.2% now, 4.7× the 3% threshold. payment-service's Redis pool is failing.
▌[Open payment-service] [Failing traces] [Error logs] [Open in Explore]
[Overview] [Instances 1] [Notifications 2] [Definition]
┌ Error % ─────────────────────────────────────────────────── Compare [Previous period ▾] ┐
│ series in palette colours over warning/critical bands; firing stretch shaded; "now" line │
│ state strip ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░▒▒███████████  (OK · pending · firing)          │
└──────────────────────────────────────────────────────────────────────────────────────────┘
[Now 14.2% · ↑ vs 0.4%]  [Firing for 13m]  [Incidents 1 · 0 previous]  [Notifications 2]
Recent events: 15:18 Fired · 15:18 Sent to Payments on-call ✓ · 15:13 Pending · …
```

**Tabs:**

- **Overview.** The chart via `LegendLineChart` or `MiniChart` with `overlays` and `yTop`, since
  both already take them. A state strip sits on the same time axis, there are KPIs with deltas, and
  recent events.
- **Instances.** One row per label set: state, value against threshold, since, last notified.
  `?alert_id=` selects and scrolls to its row and isolates its series in the chart.
- **Notifications.** The Notifications tab's component, filtered to this rule.
- **Definition.** The editor in read-only mode, with clickable tabs (this fixes reference bug R3 in
  `docs/explore/reference/metrics-editor.md`), plus the settings, receivers, mutes and access, and
  an Edit button.

**Handoffs out**, each tested the way Errors' are:

- **Service page:** the scope's service.
- **Traces:** filtered by service + endpoint, plus `status_code=ERROR` for an error-rate rule or a
  duration floor for a latency rule.
- **Logs:** the service, at level error.
- **Errors:** the service and endpoint.
- **Explore:** the exact query. This one is always available, so a Code-only rule still has a way
  out.

The banner's root-cause sentence comes from the incident profile the rest of the app already
explains.

**As built (P3), where it differs from the above:**

- **Definition** is a read-only `GeneratedQuery` with a summary of the model, under Quick / Advanced
  / Code (or Builder / Code) tabs that click. Explore's editors are untouched; read-only modes for
  them were not needed.
- **Explore is not always available.** #437's query, `(x default 0)[5m]`, does not parse in
  Explore's PromQL parser. Its "Open in Explore" button is disabled with the title "Explore can't
  read this query yet" instead of opening Explore on a parse error. Every other seeded query
  opens. The fix belongs in Explore's parser.
- **Traces for a latency rule** has no duration floor. The Traces search had no numeric
  comparison when this was built; it has one now (`duration:>=8.8ms`, the range comparisons in
  `docs/decisions/query-builder-phase8.md`), but the hand-off has not been taught to use it. It
  lands on the service and endpoint's spans around the alert.
- **Logs for a service rule** lands empty, because the Logs mock names the service `payment` and
  holds no payment error records. A log-source rule (504) lands on its records.
- **Compare** offers Off or Previous period.
- **Revised 2026-12-22 (the user's calls): the banner moves into Overview, unfilled; the head names no group.**
  - **Production:** no banner and no group on the rule page (above).
  - **Options:** (a) as drawn above: the banner between the head and the tabs, on every tab, and
    the group as a chip after the head's sentence; (b) the banner at the top of Overview only,
    and no chip.
  - **Chosen:** (b), both the user's calls. The page opens on Overview, so the banner is still
    the first thing under the tabs; Instances, Notifications and Definition open on their own
    content. The crumbs ("Alerts / Payments / …") already name the group. In Overview the banner has
    no fill, the chart card's light border and corners, 16px over the chart (the user's call,
    the same day); its severity is the pulsing dot's, red or amber.
  - **The cost:** the banner's ways out (service, traces, logs, errors, Explore) are a tab away
    from Instances and Definition; the group is not read with the rule's sentence.

## D6. The editor: one page, production's four stages as sections, a preview that stays in view

*Since 2026-12-22 (the user's call; D8 revised) the steps are "Query & evaluation", "Details",
"Receivers" and "Mutes & access", the timings in the first; this section's earlier text keeps
the titles it was written with.*

Production's editor is a four-step wizard:

- the preview draws only on **Generate Graph**;
- the threshold is typed beneath the graph;
- name, receivers and mutes come on later steps, out of sight of the data.

It also has no unsaved-changes guard. Empty rows silently disable **Next** behind a red border.
Switching Code → Quick throws the query away. Dropdowns stay open on Escape, sometimes three at
once. The back arrow is `history.back()`.

- **(a) Restyle the wizard.** Parity, but every problem above remains.
- **(b) One page, Explore's vertical layout:** editor, preview, then the rest. The preview scrolls
  away exactly when `for` and the name, which depend on it, are being set.
- **(c) One page with numbered sections and a sticky preview rail.** **Chosen** (Q4).

```
CubeAPM / Alerts / New rule                                                       [Last 1 hour ▾]
┌ Alert when Error % of payment-service is above 1% (critical above 3%) for 5 minutes, checked ┐
│ every minute. Notify Payments on-call and remind every hour while it fires.  [Cancel][Save rule]│
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌ 1 Query & condition ───────────────────────────┐ ┌ Preview ─────────────────────────────────┐
│ Type   [Static | Anomaly]                       │ │ series (palette) over warning/critical    │
│ Source [Metrics | Logs | Traces | Mobile]       │ │ bands; where this rule would have fired,  │
│ [Quick | Advanced | Code]                       │ │ shaded                                     │
│ CALCULATE [Error % ▾]  WHERE service = payment… │ │ Would have fired once in this range,      │
│ GROUP BY  [—]          Generated query ▸        │ │ for 13m (22% of it).                       │
│ Warning  when [above ▾] [1 ] %                  │ │ Series · Common: service=payment-service  │
│ Critical when [above ▾] [3 ] %       Remove     │ │ Notification preview ▸                    │
├ 2 Evaluation & details ────────────────────────┤ └───────────────────────────────────────────┘
│ Check every [1m ▾] · fire after [5m ▾] · re-notify every [1h ▾]
│ Name  [{{ .Labels.service }} error rate] [Insert label ▾] → "payment-service error rate"
│ Group [Payments ▾]     Tags [team = alpha ×] [+ Add tag]
├ 3 Notifications ───────────────────────────────┤
│ Notify [Payments on-call ×] [+ Contact point] [+ One-off destination]
│ Send   [One notification for all series ▾]
├ 4 Mutes & access ──────────────────────────────┤
│ Mute during [Quiet hours ×] [+ One-off window]     Access (•) By role  ( ) Specific people
└────────────────────────────────────────────────┘
```

- **The sentence at the top is the rule.** It is generated by `describe.js`. Each bold token jumps
  to its field, so a reviewer can read a whole rule without opening a section.
- **Sections keep production's order and content**, as in "What stays exactly as production has
  it". A completed section can collapse to its one-line summary.
- **Query editing reuses Explore's editors.**
  - Metrics uses `MetricsEditor` (Quick / Advanced / Code). Production renders the same editor
    inside its alert editor (`metrics-editor.md`, "The same `Cne` appears… the alert rule
    editor"). It needs `latencyInMs` threaded through and the "(millis)" labels (divergence #3);
    any incoming model must be stripped of `options` (divergence #2).
  - Logs and Traces use `LogsEditor` (Builder / Code).
  - Mobile is deferred from v1 (Q6). Its button stays in the datasource bar, disabled, with
    `title="Mobile alerts aren't available yet"`, so the four-source layout matches production.
- **Datasource rules hold.** Anomaly accepts Metrics only. The other sources are disabled with a
  `title` that says why, rather than silently greyed out.
- **Log, trace and mobile rules need a closing pipe.** Production saves them as `<query> as result
  | filter result: <op> <threshold>`, which works only if the query ends in a `stats` or `math`
  pipe, and nothing says so. The Builder starts with `stats count()` and the Code tab says when the
  closing pipe is missing.
- **Validation speaks.** A disabled Save lists what is missing, and each item links to its field.
  Leaving with unsaved changes asks first, on both route changes and `beforeunload`.
- **Access (section 4) includes custom permissions in v1** (Q6). These are production's "Role
  Based" / "Custom" choice, and rows of team or user plus Viewer / Editor. Production's rule holds:
  at least one complete Editor row before saving. The playground configures no teams or users, so
  the prototype seeds a few mock ones.
- **One page serves three uses.** New, Edit and Clone share it. Clone prefills "Copy of …" with no
  id.
  - Production's clone also copies a PAUSED status the editor never shows. Ours shows status at
    the top ("This rule will be saved paused") and lets you change it. *Revised 2026-12-16 (the
    user's call):* the note stays, the control to change it is gone; see "No status control"
    below.
- **Saving** returns to the new rule's page with a toast. Production returns to the list,
  silently.

The cost is a wider layout. Below roughly 1280px the preview drops under section 1, Explore-style.
*(Until 2026-12-16: the preview has been folded into the head since, and the steps take the
page's width at every size; see "The preview folds into the head" below. The sketch is the
design as first drawn: the Insert label menu beside Name went on 2026-12-17, as did the summary
and runbook fields, and the Group field became the first tag; see D8.)*

**As built (P4):**

- **The guard needs no data router.** The app runs on a plain `BrowserRouter`, where
  react-router's `useBlocker` is unavailable. A dirty editor registers a guard
  (`utils/leaveGuard.js`) that App's own ways out ask first: the sidebar, Home and sign-out. The
  page covers the rest itself: its crumbs (and Cancel, until it left the head on 2026-12-16),
  Back (with a copy of its history entry to step back onto) and closing the tab
  (`beforeunload`).
- **What is missing waits for the first Save.** A new rule does not open covered in red. Before
  Save is pressed, only what was typed wrong shows inline: a query that won't run, a threshold
  that isn't a number, a reserved tag. The head said "N to finish" until 2026-11-11; each step says
  it now, in the bar since 2026-12-16, once the step is left or Save is pressed, or (since
  2026-12-17) once Continue, or a step past it, is pressed while it holds something missing.
- **Status is a two-way control in the head**, Active / Paused, rather than a line that appears
  only for a paused clone.
  **Revised 2026-12-16 (the user's call): no status control.** The head's row is the name, then
  Cancel and Save (the folded preview since, below); the Active / Paused pair and the hairline after it are gone, so the line it
  was chosen over is what remains. Production has no status control either, and its clone copies
  a paused status silently (R41). The options were to move the control into a step, to start
  every clone active, or to keep production's data and only say it; the choice is the last. A
  new rule saves active. A stored rule keeps its status, which Pause and Resume change on its
  page and in the list. A clone keeps the one it copies. A rule that will be saved paused (a
  clone of a paused rule, or a paused rule being edited) still says so in the box under the name
  ("This rule will be saved paused: it won't be evaluated or notify anyone until it's resumed
  from its page"), so R41 stays answered: what production does silently, ours says. The cost:
  the editor can no longer pause a rule (a new one, or an active one being edited), nor save a
  paused clone or a paused rule running; each takes Pause or Resume on the rule's page or in the
  list once it's saved.

**Revised 2026-11-11 (product review): the four sections are a vertical stepper.** The page asked
for steps rather than one long form, with the preview kept on the right — which keeps (c)'s point,
a preview in view while the thresholds, hold and name are set, and drops production's faults
listed above (Next never stops on what is missing, and nothing is out of sight for good). *(The
preview left the right on 2026-12-16 for the head, folded, and the steps then turned to run across
the top of one panel, one showing; see both below. What the bullets here say of a step's header
holds of its place in that bar, but for the one-line summary, which the bar does not carry. Since
2026-12-17 the steps open in order and Continue stops on a step with something missing, saying
what; see "The steps open in order" below. And since the same day the bar is drawn as the user's
reference draws one: the mark holds no number, a line under it does ("Step N"), and "N to finish"
stood under the title until the user dropped that line the same day, what is left then shown
on the mark; see "the bar as the user's reference draws one" below.)*

- **One step is open at a time**; every step's header stays in view with its mark (its number, a
  check once it has been seen and holds nothing missing), its title, its one-line summary and
  "N to finish". Any step opens from its header, in any order. A stored rule (Edit, Clone) opens
  with every step already done. *(In order since 2026-12-17: a step opens once every step before
  it holds nothing missing.)*
- **The open step ends with its own way on**: Back, Continue, and on the last, Save. Continue never
  stops; a step left with something missing says so on its header and beside its fields. *(Since
  2026-12-17 it stops on a step with something missing: the step says what, and focus goes to the
  first of it.)*
- **Focus follows the step**: Back, Continue and a header hand it to the new step's header; the
  sentence's tokens, the list of what is missing and Insights' Tune open the step a field is in
  and focus the field. *(Since 2026-12-17 a field in a step the order holds back takes them to
  the step holding it, and to its first missing field.)*
- **The head is a banner**: the rule's name as a blank to fill in, the sentence under it, and at
  its right Cancel (outlined) and Save (solid). The status it saves with (Active / Paused, as
  glyphs named by their labels) and a hairline stood before them until 2026-12-16 (see "No
  status control" above). Save stays solid and answers with
  the list of what is missing (R22). The head carries no count of its own (removed on review,
  2026-11-11): a step left with something missing says so on its header. *(Cancel and Save left
  the head on 2026-12-16 for the folded preview; the last step's Save answers with the list, in
  the same box. See "The preview folds into the head" below. Since 2026-12-17 it looks off while
  anything is missing, still answering; see "The steps open in order".)*
  **Revised 2026-12-16 (the user's call): a rule started from scratch waits for its sentence.**
  Until step 1 holds a query and a threshold, the sentence could only read back a query nobody
  chose and "anything at all". It comes in once step 1 is complete (left with nothing missing,
  or Save pressed with nothing missing in it) and then stays, so the page doesn't jump as step 1
  is edited again. Stored rules, clones and every prefilled way in (a template, a card, a query
  bar, a suggestion) show it from the start, unless moved off their template (the template block
  then speaks for them, as below). The list of what is missing still shows in the box when it is
  up; a rule from scratch saves active, so the paused note never does. Production has no
  sentence at all. The options were to keep it from the start, to bring it in as soon as a
  threshold is typed, or to wait for the step; the choice is the last, since a sentence that
  appears mid-typing moves the page under the cursor. The cost: while step 1 is being built,
  nothing reads the rule back as a whole; the open step and the preview's verdict are what there
  is. And the sentence comes in above the bar, so leaving step 1 moves the bar down by its height
  and the gap under it, once (57px at full width, more where the sentence wraps): under the
  pointer when step 2 is chosen from the bar (*found on review, 2026-12-17*). Holding the bar
  still instead would scroll the sentence in under the held row, out of sight as it arrives.
- **The preview folds into the head, where Cancel and Save stood.** **Revised 2026-12-16 (the
  user's call).** The preview no longer stays on the right. The row's right holds one box,
  folded by default, as tall as the name beside it: the first series drawn small in its chart
  colour, the verdict ("Would have fired twice · 13m", "Wouldn't have fired", "No threshold
  yet", "Can't run this query"), a dot in the tier's severity with "firing now ·
  warning" (or "· critical") when the range runs to now and ends inside a firing stretch. A range
  runs to now when it reaches the current minute, as every preset does and so does a zoom into
  the newest buckets; one picked to end earlier says nothing of now, though it stops inside a
  stretch (*on review, 2026-12-16*; *2026-12-17*: not the axis's test of whether it can count back
  from now, which held a day that stopped half an hour ago to be now, and a zoom that ends this
  minute not to be), the tier in words so the hue is never alone (D17), "Suggests 100 ms" when the range offers a threshold (D7), and an
  eye, struck through while open (`HeadPreview`; *a chevron pointing down until 2026-12-17, see the last revision below*). It shows no name: "Preview", the word it opened on, is
  said to a screen reader only, before the verdict, as the button's name (*the user's call,
  2026-12-17*). The box gives way before the name: the name keeps 240px,
  and as the row narrows the suggestion's words go first, then the verdict ellipses; the tier's
  words are never cut. The box opens the preview itself in a layer under it, over the steps, on
  the popovers' raised surface: right edges aligned, 600px wide or the page's width, as tall as
  the scrolling area and the window leave and scrolling inside itself past that. Unlike the
  module's dropdowns it is not portalled to the body: it hangs from the held row, and fitting
  itself to the scrolling area and the window is what keeps it on screen. It folds on the box
  pressed again, on Esc wherever focus is (focus back on the box when it was in the layer), on a press
  elsewhere and when focus moves to something else. Focus falling back to the page is not a
  move: a press on something that takes no focus leaves it there (Safari's and macOS Firefox's on
  any button, the box's own included; every browser's on the time panel's title or a dialog's
  backdrop), and the press was already judged (*on review, 2026-12-16*). Two things count as on
  top of it, not elsewhere: the page's time picker (the range is the preview's own) and a dialog
  over the page, the Expand modal it opened or the leave guard, which hands focus back into the
  layer when it closes; while either is up Esc is theirs, wherever focus is, as it is an open tip
  or menu's in the layer. Folded,
  nothing of the chart is drawn. The box and the layer speak for one answer at a time, read with
  the thresholds and range it was worked out for: while a newer one is on its way, the last one
  stays, dimmed, never the old answer read against the new draft (which could say, for a moment,
  what the preview never found). The verdict is said aloud from the box once per answer (the
  layer's sentence is no longer live, so it is not said twice). Only what the evaluator reads
  reruns the preview: the query and its tiers, the interval, the hold, the labels it reads
  (severity, SLO, burn speed) and a quick query's model. Typing the name or description (or,
  until 2026-12-17, the summary, when its field went), or changing receivers, mutes, folder,
  tags or access, does not, so the box, in view in the held
  row while all of them are edited, does not flicker (*widened from the name alone on review,
  2026-12-16*). The steps take the page's width. Cancel
  and Save leave the head: the crumbs and Back are the way out, guarded as before, and the last
  step's Save is the one Save, still answering with the list of what is missing in the head's box
  (R22). Insights' Tune lands as before (D11), and the suggestion now shows in the box; Use is
  one click into the layer. *(The steps then turned to run across; see the next bullet.)*
  - **Production:** the preview is drawn only in step 1, after Generate Graph, above the
    threshold, and is gone on the later steps; the header holds a back arrow and the title, no
    Cancel and no Save; Done saves from steps 3 and 4.
  - **Options:** (a) keep the rail (the 2026-11-11 layout); (b) fold the rail in place, a bar on
    the right that opens down; (c) fold it into the head at the buttons' place, a box that says
    the verdict and opens a layer over the steps. For Tune, the layer could also open itself on
    arrival.
  - **Chosen:** (c), the user's call, so the steps have the width and the head carries the
    answer. Tune's layer stays folded: folded by default holds everywhere, and a press in the step
    would fold it at once; the box names the suggested threshold instead.
  - **The cost:** the chart is no longer in view while the thresholds, the hold and the name are
    set, which was the point of D6's original (c), the sticky rail, and of the 2026-11-11
    revision; the verdict is, in words, live, and
    the chart is one click away, but a press in the step folds it, so watching the line against a
    threshold being typed means reopening it. The box names itself only to a screen reader (since
    2026-12-17): to the eye it is known by its line, its verdict and its eye (its chevron until
    the revision below), and "No
    threshold yet" on a new rule says least about what it is. Open, the layer covers the right of the steps (most
    of their width at 900px and under). An edit loses its one-press save: Save is at the end of
    step 4, reached from the bar or by Continue, where production's Done shows on steps 3 and
    4. No control says "leave without saving" any more; the crumbs say where, and the guard asks.
  - **Revised 2026-12-17 (the user's calls): an eye at the box's end, struck through while open,
    and no rule under the page bar.** The chevron is an eye (Lucide's `Eye`, 14px, muted), for
    what a press does: show the preview; open, it is struck through (`EyeOff`, in secondary ink),
    for what a press then does: hide it, as step 3's secret headers pair `Eye` with "Reveal" and
    `EyeOff` with "Hide" (`DestinationCard`). Nothing turns where the chevron turned half a turn
    open; open, the box also says so by its strong border. And the page bar's rule
    under the crumbs is gone on the editor: the held row under it is the page's header, and its
    card-coloured foot already covers what scrolls under. index.css rules off the page bar unless
    a tab strip follows it, which carries its own rule under its tabs (the rule's page runs its
    crumbs into its name row), or the layout Logs, Traces and Errors stitch to the bar: so under
    a `.svc-main`, the trace page, Home, Dashboards and Explore, whatever starts them. The
    editor's own sheet takes the rule off the form alone
    (`.card-crumbs:has(+ .svc-main.ae-page)`), so every other `.svc-main` page keeps it, the
    editor's not-found and SLO pages too.
    - **Production:** neither arises there: it has no folded box (the preview is drawn in step 1
      only, as above), and the page bar is the redesign's.
    - **Options:** (a) keep the chevron and the rule; (b) an eye in the chevron's place, and no
      rule under the bar on the editor; (c) (b) with an eye struck through while the layer is
      open; (d) no rule under the bar on every page.
    - **Chosen:** (c), the user's calls: (b) first, then the eye struck through while open the
      same day, once review had found that step 3 already pairs the two eyes, so the open box's
      plain eye said "show" on a press that hides, and that under a pointer the strong border is
      also the box's hover, which left the eye's ink alone to tell open from folded. (d) reaches
      pages the user did not point at, most of whose content starts under the bar with nothing
      held to divide it.
    - **The cost:** an eye can read as "visibility" rather than "open"; the box's
      `aria-expanded` and `aria-haspopup` still say what it does to a screen reader. The icon
      swaps as the box is pressed (both 14px, so nothing moves). The crumbs and the name row now read as one header, as the rule page's
      crumbs and name row do, so the editor's top differs from the pages whose content follows
      the bar under a rule (Infrastructure, Browse Templates, Home, Dashboards, Explore, the
      trace page), its own not-found and SLO pages included, and the Dashboards builder, whose
      held head (the title, Cancel, Save) is like its own; what scrolls under the
      held row passes under a band of card colour with no line at its foot, as before. The rule
      had been hiding a seam: on a 2x screen a hairline of the step bar's blue mark showed where
      the held row meets the page's top edge as it scrolled under, so the row's card now starts
      1px above that edge, where the page clips it, its content where it was (*found checking,
      2026-12-17*).
  - **Revised 2026-12-18 (the user's call): typing a threshold opens the preview.**
    - **Production:** the chart sits in step 1 above the thresholds, always drawn, so a value is
      tried against it as it is typed; here it had been folded into the head, a press away.
    - **Options:** (a) keep it folded until pressed; (b) open it as a threshold value is typed,
      over the steps as the box opens it; (c) (b), but without taking focus and ending above the
      thresholds, so the value typed and the chart are both in sight.
    - **Chosen:** (c), the user's call. A value typed into Warning or Critical (anything but an
      emptied field) opens the layer; focus stays in the field. Opened this way it ends 10px above
      the thresholds (`data-ae-preview-keep` on `TierRows`), asking for 440px, the whole chart and
      its axis: with less room the page scrolls the thresholds down once as it opens, as far as
      keeps the field typed into in view, and the layer takes what is left; with less than 160px
      there, now or after a scroll brings the thresholds up, it folds rather than reach over
      them (on review).
      Moving between the thresholds, or into a condition's menu, keeps it up; a press or focus
      anywhere else folds it, as before. Esc or the box folds it and it stays folded while the
      typing goes on, until focus comes back to the thresholds from elsewhere. Opened from the
      box, it is as before: focus moves in, full height.
    - **The cost:** the layer comes up unasked over the query, so while typing a value the query
      above is covered at the right; it folds with the next press elsewhere. Clearing a value
      (the cross) does not open it, nor does Use on a suggestion.
  - **Revised 2026-12-18, later the same day (the user's call): focus in a threshold opens it.**
    - **Production:** as above; its chart is in view before a value is typed.
    - **Options:** (a) keep waiting for a typed value; (b) open as a threshold's value takes
      focus, typed into or not.
    - **Chosen:** (b), the user's call: the chart is what a first value is read off, so it is up
      before one is typed. Focus in Warning's or Critical's value (a press, Tab, the editor
      taking you to a missing threshold, or the cross handing focus back) opens it, with
      everything above kept: focus stays in the field, the layer ends above the thresholds,
      moving between them keeps it up. Typing asks again. Esc or the box folds it and it stays
      folded while focus stays in the thresholds; focus leaving them (not the window losing
      focus to another app or tab) and coming back opens it again.
    - **The cost:** it now comes up whenever focus lands in a value, including on Tab through
      the step and after the cross, so the query's right side is covered more often than before;
      the condition selects alone do not open it.
- **The steps run across, one showing.** **Revised 2026-12-16 (the user's calls).** The four steps
  are one panel: a bar of the four across its top, over a hairline, and under it only the step
  showing, its fields and its way on (`EditorStepper`). The bar kept the headers' mark (its
  number, the brand fill while showing, a check once done), title and "N to finish" (drawn as the
  user's reference draws a stepper since 2026-12-17; see the revision below), and any step
  opens from it, in any order (in order since 2026-12-17; see the next bullet). The
  one-line summaries the headers carried since 2026-11-11 went
  on review: the bar names the steps, the fields say what they hold, and the sentence reads the
  rule back. It was four equal columns, each step centred in its own with its words under its
  mark, so the marks held still whichever step showed, and "N to finish" sat beside the title, on
  its line, so the bar never changed height under the cursor (as when a step's last missing field
  is filled while it shows) and kept no empty line under the titles for it (*the user's call,
  2026-12-16: it was a line of its own, kept under every title*); since 2026-12-17 each mark leads
  its column and every step keeps three lines under it, the last of them where it stands (see the
  revision below). The bar is inset 18px above and 11px below (7px until 2026-12-22, the user's call), the marks low and the words close
  over the hairline (the user's calls). Short of room a line gives way, to an ellipsis, and is
  whole in the step's hover title, the showing step's too (*on review*). The title is on the step's face, inside the button, where it is a
  tooltip only: on the button a screen reader reads it again as the button's description, and on
  the column as the list item's name (*on review, 2026-12-17*; it had moved from the button to
  the column). A line joins each mark to the next, filled once the step before
  it is complete (seen, with nothing missing), whether it is showing or not, so a step finished in
  place says so before it is left, and a stored rule's line runs full. Focus follows the step as
  before, to its place in the bar, and Back and Continue bring the bar into view, whole and clear
  of the held head row, so the next step starts at its top (at 900px and under, where the row
  wraps to two lines, the page's scroll padding follows it: *fixed on review, 2026-12-16*). Every
  step stays mounted, hidden while another shows, as production's do. At 720px and under (since
  2026-12-17 wherever the panel is narrower than the 640px the words need; see the revision
  below) the bar keeps its marks and lines (the words for a screen reader and in each step's
  hover title; since 2026-12-17 the last step as wide as its mark), a step
  not showing with something left in it rings its mark in critical and wears a "!" (a shape as well
  as the hue, *on review*: the ring alone was the hue alone; the "!" holds 4.5:1 on its fill, white
  on the light theme's red and the darkest ink on the dark theme's, as D17's solid chips do), and
  the panel names the step showing in a heading, a screen reader's otherwise.
  - **Production:** antd's Steps across the top of one card, titles only ("Query" → "Settings" →
    "Receivers" → "Mutes & Permissions"), not clickable: a step is reached by Next and Previous,
    and Next stays disabled until the step is valid.
  - **Options:** (a) keep the vertical stepper (2026-11-11); (b) production's bar, titles only and
    steps reached in order; (c) a bar that keeps the headers' content, summaries included, and
    opens any step, each step as wide as its words beside its mark, production's look; (d) the
    same in four equal columns, the words under the marks; (e) (d) without the summaries.
  - **Chosen:** (e). Across, one showing, and no summaries are the user's calls; the marks, "N to
    finish" and any-order opening are kept from 2026-11-11 (any order until 2026-12-17). (c) was
    built first and dropped: a step
    as wide as its words moved every mark by about 30px whenever the step showing changed (its
    summary hid) and as a summary filled in. (d) came next; its summaries went on review.
  - **The cost:** what a step holds is read by opening it. The sentence, once it shows (a rule
    from scratch has none until step 1 is complete), reads back the query, the thresholds, the
    hold, the interval and who is told; the folder, the grouping, mutes and access only their
    steps say. Narrow there are no words in the bar at all: a step's "!" says something
  is left in it, not how much. A step's fields no longer
    sit under its title. The bar is not held like the head row: at the foot of a long step it is
    scrolled away, and where you are shows again on Continue or by scrolling up. The marks were
    centred in their columns, so the first did not line up with the fields' left edge (it does
    since 2026-12-17).
  - **Revised 2026-12-17 (the user's call: the bar "exactly like" a stepper they gave as
    reference): the bar as the user's reference draws one.** Each step is a button whose mark
    leads its column, its words left-aligned under the mark on three lines: "Step N" (12px,
    secondary), the title (15px/500, primary) and where the step stands (12px): Completed in the
    healthy ink once done, In Progress in the brand while showing, Pending muted until then, and,
    once what is left in it shows (left behind, stopped at, or Save pressed), "N to finish" in
    critical ink in their place, the showing step's too. The mark says the same in shape, 22px
    round: a white check on the brand once done, a 2px brand ring round a 10px brand dot while
    showing, a pale brand disc (the brand 28% into the card) otherwise; it holds no numeral, the
    first line does. A 1px line runs from 4px past each mark to 4px short of the next (3px and touching both since
    2026-12-22, the user's call), level with
    their centres: `--border-strong`, the brand once the step before it is complete. Steps 1 to 3
    share the width and the last is as wide as its words (a quarter at most), so the first mark
    sits on the fields' left edge and the last words end as far from the panel's right; every
    step keeps its three lines, so the marks hold still and the bar keeps its height whatever they
    say. A step not showing answers a pointer with a 3px halo of the brand round its mark, outside
    any ring it has (no underline). A locked step fades only once done (below). The words need
    the panel 640px wide, a little over the 625 that three columns of "Evaluation & details" and
    the last step's words take; under that the bar keeps its marks and lines, the panel's width
    deciding rather than the window's (as below; *on review*: the nav's expanded rail takes 116px
    of the window, and at 760px it cut three of the four titles, the last one's too, where the
    window's 720px was the switch). Narrow, a step not yet done rings its pale disc in the muted
    ink, as the marks then name the steps alone and the disc is 1.4:1 on the card (1.5:1 light; *on review*).
    In forced colours the marks and lines keep their shapes in the theme's colours: Highlight for
    the brand and the halo, the theme's text for the other rings, and narrow, for the "!" a disc
    of the theme's text (*on review*: the halo had taken a pending mark's only ring). Each step's
    hover title gives its title and where it stands ("Query & condition: In Progress"), and a
    screen reader hears its words ("Step 1 of 4: Query & condition, In Progress"); the done step's
    ", done" is now its Completed.
    - **Production:** antd's Steps, not clickable (§6), whose default draws a numbered disc per
      step, a check once finished, the title beside it and a line to the next; no state in words.
    - **Options:** (a) keep the bar (numerals centred in four equal columns, the title and "N to
      finish" on one line); (b) the reference as drawn, in its own indigo, green and grey; (c) the
      reference's anatomy, states and words in the app's tokens: the brand for its indigo, the
      healthy ink for its green, muted for its grey, with "N to finish" taking the standing's line
      when something left shows, and a done step held back fading as before.
    - **Chosen:** (c). The reference, its anatomy and its words (Completed, In Progress, Pending)
      are the user's call; the tokens, "N to finish" on the standing's line, the last step as wide
      as its words, the halo, keeping the fade for a done step, and the panel's width as the
      switch to marks alone are ours. The app's tokens have no indigo: its brand is blue and its
      one accent violet (the Rules tab's source tag); indigo is only among the charts' series
      colours (`CHART_PALETTE` and the palettes like it), which say which line is which and
      never where anything stands. So the reference's indigo, which marks where a step
      stands, is the brand.
    - **The cost:** the bar is taller, 136px where it was 80px (three lines under each mark where
      there was one), so a step's fields start 56px lower. Completed, In Progress and Pending say
      in words what the marks say in shape, as the reference does. A locked step not yet done
      looks like one that would open until a pointer finds it (only the refused pointer, the
      missing halo and its hover title tell them apart; a press answers as before). The bar gives
      up its words sooner than at the window's 720px: under a 766px window with the nav's rail
      folded (the default), under 882px with it expanded (777px and 893px where scrollbars take
      room, as on Windows: the page keeps its scrollbar's gutter, `scrollbar-gutter: stable`, so
      the panel's width never turns on whether the page scrolls, where the words making it scroll
      had narrowed the panel into the marks, which then fit; *on review*). That gutter is an
      11px strip at the page's right edge, kept even when nothing scrolls, on those systems.
  - **Revised 2026-12-17 (the user's call): no line for where a step stands.** The third line
    under each title (Completed, In Progress, Pending, "N to finish") is gone from the eye: a
    screen reader still hears it ("Step 1 of 4: Query & condition, In Progress") and the hover
    title still gives it. The marks say it in shape, as before, and what is left in a step not
    showing, once it shows, is drawn on its mark at every width, a critical ring and a "!" at its
    shoulder, as the narrow bar drew it since 2026-12-16 (*ours*: the count had no other place).
    The bar is 112px, 24px less; 110px once "Step N" sat 4px over the title rather than 6px
    (the user's call, the same day); 108px at 2px (the user's call, 2026-12-18); 112px with 4px more under the words (the user's
    call, 2026-12-22); 106.5px with the marks a quarter smaller, 16.5px
    round, their ring 1.5px round a 7.5px dot and the check 9px (the user's call, the same day).
    - **Production:** antd's Steps say no state in words (above).
    - **Options:** (a) keep the line; (b) drop it, and with it "N to finish"; (c) drop it and
      draw what is left on the mark, as narrow.
    - **Chosen:** (c). Dropping the line is the user's call; the ring and "!" at every width are
      ours.
    - **The cost:** the bar no longer says how much is left in a step, only that something is
      (the count is in the hover title, the held Continue's title and the stop note); the step
      showing says nothing of it on the bar, its fields saying what is missing. The reference's
      words for each state are gone from the eye.
- **The steps open in order.** **Revised 2026-12-17 (the user's call).** A step opens only once
  every step before it holds nothing missing; going back is always open (`stepOrder.js`'s
  `stopFor`, which the bar's lock and a press's stop both read, so they cannot disagree).
  Continue stops at the first step with something missing, which is the step showing unless an
  earlier one has been emptied since (the name, from the head): that step shows, its missing
  fields say so beside them (the bar said "N to finish" beside its title, then under it, until
  2026-12-17; once another step shows, its mark rings in critical with a "!"), and focus goes to the
  first of them, on the control that takes its value (a threshold's value, not its condition; the query's editor,
  not the tabs above it; a card's first field, not its Send test or Remove (its Receiver Type, Test or Delete since 2026-12-17); a setting's select,
  not its InfoTip: the controls a link lands on carry `data-ae-focus`, and short of one it is the
  field's first control that takes a value, on review 2026-12-17). A screen reader hears the
  stop from a live region that stays in the page: the step, how many are left and the first
  ("Query & condition: 1 to finish. Set a Warning or a Critical threshold, or both."), since the
  field focus lands on does not always say what is wrong with it; the words stand until the
  draft next changes, so they never come back by themselves or outlast what they said. In the bar, a step held back is locked: no
  answer to hover, the pointer refused, and its hover title and, to a screen reader, its name
  saying which step to finish first ("Receivers: Pending; finish Evaluation & details first"; "Notifications" until 2026-12-17).
  Its face and its line faded until 2026-12-17; since then only a done one's do (its check kept),
  as one not yet done already says Pending, as the reference draws its pending steps. It
  stays a button a keyboard reaches (`aria-disabled`, not `disabled`), and pressing it does what
  Continue does at the step that holds it back. Every other way forward is held the same way: the
  sentence's tokens and the template block's links take a field in a held step to the step that
  holds it. Back and the bar's earlier steps are never held. The list Save answers with is
  first shown on the last step, so a link in it to an earlier step is not held; it stays up, and
  once one of its links has taken you back, a link to a later step is held like the sentence's.
  Going back is always open even past a step left incomplete: the name, step 2's, can be emptied
  from the head on step 4, and step 3 still opens; Continue from there stops at step 2. A stored
  rule that holds nothing missing (every seeded rule but #437) opens all four steps as before.
  - **Production:** antd's Steps, not clickable; Next disabled until the step is valid, with
    nothing said of what is wrong (R22; "Empty rows silently disable Next behind a red border",
    above).
  - **Options:** (a) keep any order, and a Continue that never stops (2026-11-11); (b)
    production's: Continue disabled until the step is complete, the bar's steps ahead not
    clickable; (c) Continue always pressable, staying and saying what is missing, and the bar's
    steps ahead locked but pressable, answering the same; (d) (c), with the steps ahead disabled
    outright.
  - **Chosen:** (c). The order is the user's call. A disabled Continue says nothing of why, the
    fault (R22) this design set out to answer, so Continue answers as Save does. A locked step
    stays pressable so that a press on it, by pointer or keyboard, learns why rather than nothing.
  - **The cost:** a step's fields can no longer be seen or set before the steps before it are
    complete: whom to notify waits on a threshold and a name. A stored rule holding something
    missing is held the same way: #437's query, which Explore's PromQL parser (the editor's too) can't read (PLAN Known gaps),
    keeps its steps 2–4 locked until the query is changed, where before they opened (though the
    rule could not be saved either way). Pressing past a step never opened marks it red at once, as
    leaving it would. A step done and then held back (an earlier step emptied) keeps its check,
    faded.
  - **Revised 2026-12-17 (the user's call): a way on that cannot go on looks it.** Continue, and
    Save on the last step, look off while a step up to the one showing holds something missing:
    as the app's disabled primary does (the muted brand at .38, the pointer refused), mixed into
    its colours rather than faded with `opacity`, so a keyboard's focus ring keeps its strength.
    Its hover title says what is left, step by step as the bar counts it, then the first of it
    ("Query & condition: 1 to finish. Set a Warning or a Critical threshold, or both."; Save's
    names every step with something missing; `stepOrder.js`'s `heldNote`). It stays a button a
    keyboard reaches (`aria-disabled`, not `disabled`), heard as unavailable with the title as its
    description, and a press still stops at what is missing and says so, as above. It turns solid
    as the last of it is filled in. A query a parser refuses is named there by the parser's
    reason, without the whole query its words quote ("The query cannot be parsed: unexpected
    token "["; want ")"." on #437, whose words run to 392 characters and made a 424-character
    title, read after the button's name whenever focus lands on it; on review). In full the words
    show under the query in the Code tab and in the head's preview (its title, and its layer
    opened: "The preview can't run this query: …"), and a screen reader hears them in the stop
    note; the Builder shows no parse error of its own, so the title keeps the reason, cut past
    160 characters, never inside a character or an escape. In forced colours (a Windows contrast theme) the mix gives way to the
    theme's own colours, so the look is given as `GrayText`, a disabled button's.
    - **Production:** Next disabled until the step is valid, saying nothing of why (R22).
    - **Options:** (a) keep Continue and Save solid, answering when pressed (as revised above);
      (b) production's, disabled outright; (c) off to look at, still pressable, with a title that
      says why.
    - **Chosen:** (c). The look is the user's call; staying pressable keeps the answer to R22: a
      press, by pointer or keyboard, learns why rather than nothing.
    - **The cost:** a button that looks off still answers a press, with the pointer refused over
      it, as the bar's locked steps already are. A new rule opens on a Continue that looks off
      until a threshold is set. The rule page's fade for `.hbtn[aria-disabled]` (.45), which
      reaches the editor with its chart, is undone on it so the two do not stack.
- **The type sits with the thresholds.** **Revised 2026-12-16 (the user's call).** Static / Anomaly
  moves from the top of step 1 to just above Warning and Critical, under the query and anything
  wrong with it: it decides what the thresholds compare (a value, or deviations from the expected
  band), so it is read with them, and the step opens on the query.
  - **Production:** the Kind radio is the first thing in step 1, above the query editor.
  - **Options:** (a) keep production's order; (b) under the query, just above the thresholds;
    (c) a labelled row inside the thresholds' grid.
  - **Chosen:** (b), the user's call.
  - **The cost:** Anomaly limits the query to Metrics, and the control that does so now sits under
    the source tabs it disables; their titles still give the reason ("Anomaly rules watch Metrics
    only."). The order no longer follows production's.
- **A rule started from a template says so**: the head's sentence box names where the template
  lives, at its right ("From template · APM · Services"). The rule is held against what the
  template sets (`utils/alerts/templateDrift.js`) — data source and query, alert type,
  thresholds, hold, check interval. Changing any of those takes the sentence box away and brings up a block in its place
  (`TemplateBanner`), a hint ("You've moved off the template's settings") with each change as the
  template's value against the new one, a link to its field, and Restore template settings, which
  takes the block away again. Name, folder, tags, details, receivers, mutes and access are the
  viewer's own and never count.

## D7. Conditions drawn on the chart, and checked against the range before saving

**Static:**

- **Two named tiers.** Production stores the base condition plus an optional "additional
  condition" that tags `severity=critical`. We show them as named tiers ("Warning when…",
  "Critical when…"); at least one is required. The mapping round-trips:

  | Rows filled | Stored as |
  |---|---|
  | Only Warning | base condition |
  | Only Critical | base condition + tag `severity=critical` |
  | Both | base = warning, additional = critical |

  **Revised 2026-12-17 (the user's call: an icon for the link, a cross or a bin, centred in the
  row): a cross empties a tier.** A tier holding a value has a cross right after it, before
  anything said wrong with it (`X`, an `.hbtn icon-only` square as tall as the value box beside
  it, centred in the row), named for its tier by `aria-label` and `title` ("Clear the Warning
  threshold"). It was a
  "Clear" link, which `.ae-link`'s `align-self: flex-start` pinned to the top of the row, above
  the centre of the controls beside it. The cross goes with the value it empties, so focus goes
  to that value rather than falling to the page (it fell with the link).
  - **Production:** nothing empties a condition but deleting its number by hand.
  - **Options:** (a) keep the link, centred; (b) a cross; (c) a bin.
  - **Chosen:** (b). An icon centred in the row is the user's call, a cross or a bin; the cross
    is ours: it is what removes a tag, a header, an access row and a destination in the same
    editor, and a bin would say the tier goes, where only its value does.
  - **The cost:** an icon where there was a word: the name and the hover title say it.

- **The six operators stay verbatim**, as words in the select. The sentence shows the symbol.
- **Thresholds carry their unit.** The suffix follows the CALCULATE choice: `%` for Error %, `ms`
  for latency (Quick latency is in milliseconds while the APM charts show seconds), `req/min` for
  RPM, "deviations" with a one-line explanation for anomaly. Production shows no unit at all.
- **The preview draws tiers as bands** with `thresholdBands`. That helper covers two thresholds,
  higher-is-worse. It gains a single-threshold form and a lower-is-worse form, for an RPM drop or
  Apdex, both tested the way `thresholdBands.test.js` tests the current one.

**Anomaly:** "above by / below by / above or below by **N** deviations". The preview draws the
expected range as a neutral band. That range is mean ± N·σ over the trailing window, and it is not
a severity, so it is never a status hue. Breaches are marked.

**Backtest:** "will this be noisy?" is answered before saving.

- **What it does.** The preview evaluates the condition per bucket over the picked range. Our
  PromQL engine already supports comparison with `bool`. It applies Fire after and Check every,
  then shades the stretches where the rule would have fired: "Would have fired 18 times in the last
  7 days, firing 98.8% of the time".
- **The suggestion.** If that share passes 50%, a hint offers the range's p95 as a threshold, and
  one click applies it.
- **Why it matters.** Production's own demo rule fires 98.8% of the week (its Stats tab), which is
  exactly the chronic miscalibration the New Relic benchmark asked us to flag on SLOs.

**As built (P4): the preview is the evaluator.** Running the draft's query through Explore's
engine and backtesting per bucket would have been a second evaluator beside the one that writes
the rule's history, and the two would disagree about where the rule fired. So the preview calls
`previewRule` (data/alerts.js), which evaluates the draft over the window with the same state
machine, the same ticks and the same readings as a saved rule, starting a Fire after early so a
condition already holding is already firing.

- **Bindings.** A seeded query, a Quick model, a monitor or an SLO reads the incident profiles, as
  before. Anything else is bound to Explore's engines (`data/alertsEngine.js`): the query runs in
  epoch-aligned 6-hour chunks on the rule's own schedule, cached. A reading at an instant is
  therefore the same whichever window asked, and the 8-day history of a saved rule reuses what its
  preview computed.
- **What it reports.** It runs 350 ms after the draft stops changing (at once the first time),
  dims rather than blanks while it works, and says: "Would have fired N times, for X (Y% of it)",
  whether it would be firing now (on a range that runs to now), and, above 50%, a threshold at
  the range's 95th percentile.
- **The anomaly band needs a profile**, so an anomaly draft on a Code query shows no band (PLAN
  Known gaps).

## D8. Names, tags and groups

- **Name.**
  - Production explains Go templating in a paragraph (`{{ .Labels.service }}`, and
    `{{ index .Labels "host.name" }}` for dotted keys).
  - Here, an **Insert label** menu listed the labels the preview's series actually carry and
    inserted the right syntax, until 2026-12-17 (below). The rendered name shows beneath the field
    for the first few series.
  - The note "env is added to notification titles automatically" stayed, as a hint, until
    2026-12-17 (below).
- **The name and grouping are one decision.** In production a templated name needs Notification
  Grouping set to Off, and the only warning is a red hint on a different step. Here, inserting a
  label switched **Send** to "One notification per series" and said why beside the field. A name
  with labels in it, typed, has been warned of beside the field from the first build, with **Send
  one per series** one press away, and again beside Send on step 3; since 2026-12-17 (the menu
  gone) those warnings are the only way Send changes with the name. *Since 2026-12-17 (D9
  revised) Send is production's Notification Grouping, On | Off, and both warnings read
  production's "Notification Grouping should be Off for variables in Alert Name to be replaced
  properly.", step 2's with "Turn Notification Grouping off".*
- **The name is a field alone.** **Revised 2026-12-17 (the user's calls).** The Insert label menu
  beside it and the environment note under it are gone; under it are only what is wrong with it,
  the name as the first few series would read, and the grouping warning.
  - **Production:** a 640px input under one paragraph of help: both spellings, and that the
    environment joins titles when the query returns an `env` label, so the name should not
    carry `{{ .Labels.env }}` (R29: a wall of text with a typo).
  - **Options:** (a) keep both; (b) remove both; (c) remove both and move their words into an
    InfoTip on the label, as Tags has.
  - **Chosen:** (b), the user's calls.
  - **The cost:** nothing on the page gives Go's spelling for a label, so a templated name is
    written from memory or from production's docs; one written wrong shows as written, or as
    `<no value>`, in the line under the field. Adding a label no longer switches Send (only the
    menu did): the warning asks, one press. And nothing on step 2 says the environment joins
    notification titles; only the head's notification preview notes it, and only when the
    preview's first series carries `env`. A name carrying it shows it twice in every title.
- **Group.** A combobox of existing groups, with "Create 'X'".
  - **Revised 2026-12-17 (the user's call): the group is the first tag.** The field went, and
    with it the line under it, "A new group, “X”, is created when the rule is saved". The group
    shows as the first row of Tags, the label it is stored as: `group = Default Group` on a rule
    begun from scratch; on one from a template, its Sub-domain (docs/decisions/alerts-page.md);
    from a service's card or the Errors drawer, the group most of the service's rules are in,
    else its name (D13); from another entry point, the group it names (Infrastructure from a
    host's CPU), else Default Group (the Logs bar, and the service page's Create and the Rules
    tab's Start from a service, whose suggestion names none); the rule's own on an edit or a
    clone. Its key is fixed (the input's frame, no fill,
    secondary ink) and it has no remove, since every rule has a group; its value is one of the
    groups, suggested as it is typed, or a new name, and left empty the rule is filed under
    Default Group, as its placeholder says. The tags' help joins production's words for tags and
    for the group, its "shown together on the alerts page" giving way (on review) to the Rules
    tab's Group filter, the list having had no groups since 2026-11-24. A second tag keyed
    `group` is refused where it is typed, naming the row to set instead ("has its own row, first
    under Tags: set the group there"; on review it said "the first tag already", which a screen
    reader's numbering of the user's own tags from 1 contradicted, then "set in its own row
    above", which the head's list above the steps contradicted). The draft keeps the group apart from the tags (`draft.group`), so nothing it is
    saved as changes.
    - **Production:** a Group field of its own beside the tags (§6.4), whose help says groups are
      listed together and a new name creates one; its tags' help names `group` reserved.
    - **Options:** (a) keep the field; (b) the group as the first tag, its key fixed; (c) a tag
      like any other, removable.
    - **Chosen:** (b), the user's call. (c) would let the group be removed on screen while the
      rule is still saved under Default Group, and come back on the next edit.
    - **The cost:** a new group is no longer announced before Save, and most new rules name one
      no rule has yet (in the seed, Default Group and every template's Sub-domain), so a rule is
      filed in a new group unremarked, a mistyped one too; the Rules tab's Group filter then lists
      it. The rule's page still shows the group apart from its tags, in its head and under Group;
      the Rules list already showed it as the first of an open row's tags, as the editor now
      does, and narrows to one group by that filter. Its key's fixed look is new on the page.
- **Tags.** Key/value rows. Reserved keys (alertgroup, alertname, rule_id, query) are rejected
  inline with the reason; so are `severity`, which the thresholds set, and `group`, which names
  its own row. Since 2026-12-17, while one stands, Continue and Save look off and say it in
  their title, still pressable (D6, "a way on that cannot go on looks it"), where production's
  Next disables, silent (R22).
- **Description and runbook.** These are new: a summary line and a runbook link, which the rule
  page and the notification preview show.
  - The API already carries `annotations.summary` and `.description`; the demo's synthetic rules
    use them. Production cannot edit them.
  - Whether the write schema accepts them is in PLAN.md's "Needs from the backend".
  - **Revised 2026-12-17 (the user's call): the editor sets the description alone.** Step 2 ends
    on the description; the summary line and runbook link it also set went.
    - **Production:** none of the three.
    - **Options:** (a) keep all three; (b) the description alone, a rule's summary and runbook
      kept as they are (a template's summary still arrives with its rule; a stored rule keeps its
      own; both still show on the rule's page, the summary in the notification preview); (c) the
      description alone, and saving drops the other two.
    - **Chosen:** (b). Removing the fields is the user's call; (c) would delete what a stored
      rule holds on its next save, unasked. A clone, though, is a new rule, and starts without
      its source's summary and runbook (on review, 2026-12-17): copied, they would ride along
      unseen (R41's fault), a summary naming the source's service heading every notification of
      a copy made for another. Its description, which step 2 shows, comes across.
    - **The cost:** a summary or runbook can no longer be written, changed or cleared here: a
      rule from scratch, a card's, a query bar's or a clone has neither, a rule from a template
      carries the template's summary unseen until the preview's notification or the rule's page
      shows it, and a stored rule's stay as stored (501, 502 and 514 carry both; 503 and the
      monitor rules 426, 427, 428, 432 and 433 a summary), however the rule is edited: 503's
      "Errors above 1% for half an hour" stays when its threshold or hold changes. A clone of
      502 for another service loses its runbook link with the summary. A webhook payload has
      the summary to read only where a template set one or a stored rule already carries one,
      so the card's variables list the description too, and its placeholder reads the rule's
      name and status (D9).
- **Step 2's fields take its width.** **Revised 2026-12-18 (the user's call).**
  - **Production:** antd's form, its inputs 640px at most and the three timings at their own
    widths.
  - **Options:** (a) keep the 640px cap and the timings at 110, 130 and 110px; (b) every field
    the step's width: the timings sharing the row in equal parts, the name and description
    uncapped.
  - **Chosen:** (b), the user's call: the timings wrap only when a part would fall under 140px.
    The tags keep their key and value widths (not asked).
  - **The cost:** on a wide window a select's few characters ("1m") sit in a long field, and
    a name line runs past a comfortable measure.
- **The timings move to step 1.** **Revised 2026-12-22 (the user's call).**
  - **Production:** Check every, Fire after and Re-notify every open its Settings step, with
    the name and the group; the query and its thresholds are a step before.
  - **Options:** (a) keep them in step 2 with the name, tags and description; (b) put them in
    step 1, under the thresholds, the steps renamed "Query & evaluation" and "Details".
  - **Chosen:** (b), the user's call: how often the rule is checked and how long a breach
    holds before firing are read against the thresholds and the preview above them, so they
    stand where those are set. Step 1 is "Query & evaluation", step 2 "Details" (the user's
    "Query & Evaluation", in the steps' sentence case). The row keeps its equal parts. A
    timing a stop or Save names now takes the editor to step 1. Under the query, step 1 has
    two headed parts, as step 3's Receivers is headed (a label, its help under it; the user's
    call, the same day): "Condition" over the type and the thresholds ("Alerts will fire when
    query results satisfy this condition, at Warning, at Critical, or both", production's
    Condition help extended to the two tiers) and "Evaluation" over the timings ("How often
    the query is checked, how long the condition must hold before the alert fires, and how
    often it is sent again while firing"; the words ours). Each is a `section` named by its
    heading.
  - **The cost:** step 1 grows a row and parts further from production's order; Re-notify
    every, which is about the notifications, sits a step before them.

## D9. Notifications: contact points

**List.** Each contact point shows:

- its name and its integrations as icon + label + target summary (`Slack #payments-oncall`,
  `Email · 2 recipients`, `Webhook api.example.com`);
- "Used by N rules", which links to Rules filtered by it;
- **its last delivery result from the notification log** (✓ 2m ago, or ✗ failed 1h ago). This is
  new, and it makes a broken webhook visible before an incident does.

**Drawer.** The editor is a right drawer built on App's `SettingsDrawer` dialog: role=dialog, focus
trap, Esc, restored focus. It holds:

- the name;
- integrations added from a labelled type grid (the seven types);
- per-type fields;
- **Send test**, with the result inline;
- per-integration "Notify when resolved".
- *Since 2026-12-17 (below, revised) each integration is production's receiver card: "Receiver
  Type", "Test" and "Delete", "Send notifications for resolved alerts".*

**Delete.** While the contact point is in use, Delete is disabled with the reason and a link to the
rules. Production disables it silently.

**Editing a shared contact point says what it touches.** Save reads "Save · changes routing for 3
rules". Production re-routes every rule that uses the group without a word.

**Integration types:**

- A type the server has not enabled is listed, disabled, with "Not enabled on this server", rather
  than missing, as production does by hiding it.
- **Jira is in v1** (Q6). It has production's "Project" and "Issue Type" pickers with their
  refresh links, over mock projects: changing the project clears the issue type and loads that
  project's types. On the playground Jira is off and simply absent.
- Secrets such as the PagerDuty integration key are masked, with Reveal.
- The webhook payload gets a variable reference and a rendered preview. *Since 2026-12-17 the
  reference lists the description beside the summary, which only a template sets now (a stored
  rule keeps its own; D8), and
  the payload's placeholder reads `{{ .CommonLabels.alertname }} is {{ .Status }}`, which every
  rule fills, in place of the summary.* *Both went on 2026-12-17 with production's card (below,
  revised): production has neither.*

**In the rule editor**, "Notify" is a multi-select of contact points plus "One-off destination", an
inline integration card.

- **At least one destination is required**, as in production, but the editor starts with none
  chosen and says so. Production starts with an empty **Webhook** card, the least common choice.
- **Production's inline form misleads.** It shows a chosen group's receivers as disabled inputs,
  which look editable and aren't, and its "Add more" always adds the first group in the list, so
  duplicates appear.
  - **Revised 2026-12-17 (the user's call): step 3 is production's Receivers, in its words and
    journey.**
    - Production (reference §6.5, §7, and the playground on the day): a step called "Receivers",
      "Choose from pre-defined Receiver Groups or define custom receivers for this alert"; rows of
      one select, "Custom" or a Receiver Group, with "Add more" and "Remove"; a chosen group's
      receivers shown read-only, Test and Delete off; Custom's cards, each "Receiver Type" first,
      "Add Receiver" adding a Webhook card; picking Custom copies the groups' receivers into
      editable cards; a new rule starts on Custom with one empty Webhook card. Then "Notification
      Grouping", On | Off, with its help and its warning for a templated name.
    - Options: (a) keep ours, "Notify" over contact points plus a one-off destination; (b)
      production's words over our flow; (c) production's words and journey, keeping what we
      already put right.
    - Chosen (c), the user's call. The step title is "Receivers"; the card's labels, help texts,
      checkboxes and the Test answers are production's (the answers on the card, not in a toast).
      Kept from ours: email addresses checked; the PagerDuty key and secret headers masked with
      Reveal (R35); "Add more" offers only a group not yet chosen, and goes when all are (R32);
      a chosen group's cards are drawn read-only and dimmed, not as live inputs. Changing a card's
      Receiver Type empties it, as production's does. Test is off while the card cannot send, as
      production's is, its hover title saying what the card still needs. The webhook warnings
      carry production's "Connect with PagerDuty" and "Connect with Slack" links. The contact
      point drawer uses the same card, so its integrations now read the same way. Choosing a
      group from Custom starts without the rule's own cards; a rule stored with both (the editor
      allowed both until this day) keeps its own, editable under the groups' read-only ones, and
      saves both, rather than dropping them unseen on its next save (on review). The head's
      sentence and the preview's "To" count only receivers that can send, so the empty Webhook
      card is nobody yet, and call a rule's own receivers "custom receivers". Each select, Remove,
      Test and Delete carries a name of its own ("Receivers, row 2", "Remove Platform team",
      "Test receiver 1, Webhook"), and a press that takes the focused control away hands focus to
      the row or card that took its place.
    - The cost: the editor starts with an empty Webhook card rather than nothing chosen, so a new
      rule's first gap in step 3 is a webhook URL, the least common choice (R23 reopened by the
      user's call). The webhook payload's variable reference and rendered preview went, since
      production has neither; `WEBHOOK_VARIABLES` and `renderWebhookPreview` stay for their tests.
      Production's footer (Previous, Next, Done) is not taken: the request was the step only.
  - **Revised 2026-12-18 (the user's call): each receiver says whose it is.**
    - **Production:** every chosen group's receivers drawn as full read-only cards, one after
      another under the rows, naming no group; a rule's own cards untitled.
    - **Options:** (a) as production; (b) a group's cards under its own row, in a box each;
      (c) a line per receiver under its group's row, its cards behind a disclosure; (d) (c)
      without the cards.
    - **Chosen:** (c), the user's call on the design as drawn (the options' ranking ours).
      Under each group's row, on a rule down the left, a line per receiver: its type and where it
      sends (a channel, an address or a count of them, a host, a project and issue type), the
      list named "‹group› receivers" (it also said "· sends resolved" until 2026-12-24, removed
      at the user's request: it is the default, and the settings below say it); a group with none
      says so. Then "Show receiver settings" (Hide while open; `aria-expanded`, the group named
      to a screen reader), which draws that group's read-only cards in place, indented, and
      "Edit in Contact points", which opens the Contact points tab in a new tab so the draft is
      kept. What is shown is kept per group, never per row. The cards are named for their group
      ("Payments on-call receiver 1", their Receiver Type, Test and Delete too). Each option in
      the select says where its group sends (`contactPointText`), so groups are told apart, and
      found by a channel, a host or a lone address (several read "N recipients"), while choosing; Custom's says "Receivers for this alert
      only". A rule's own cards are titled, in step 3 only (not the contact point drawer's integrations), "Receiver 2 · Webhook · hooks.slack.com" ("Not set"
      until a target is filled in), the title naming the card's group, and numbered from 1
      apart from the groups'; a stored rule with both heads its own "Custom", "Sent as well as
      the Receiver Groups above". Picking Custom says to a screen reader how many receivers it
      copied from how many groups.
    - **The cost:** a group's settings are a press away rather than in view, and the Contact
      points tab opens on its list, not on the group (it takes no search from the address). The
      line says where a receiver sends, not its payload or headers. Long lists of a rule's own
      cards are not folded (their titles tell them apart; folding would move how a missing
      field is reached).
  - **Revised 2026-12-22 (the user's call): step 3's cards take their width.**
    - **Production:** the receiver forms at antd's widths, the type select and lists 256–260px,
      the text fields 640px at most.
    - **Options:** (a) as before; (b) in step 3 every field the card's width, the drawer's
      cards as they were; (c) (b) in the drawer too.
    - **Chosen:** (b), the user's call ("the complete width of the container"), the drawer
      left as it was (not asked, and narrower). The Receiver Type select runs up to Test and
      Delete, which sit on its line; Recipient, Project, Issue Type and Team, the addresses, URL
      and payload, and a header's name and value, take the rest.
    - **The cost:** a select's few characters ("Webhook") sit in a long field, and the same card
      reads at two sets of widths, step 3's and the drawer's.
  - **Revised 2026-12-22 (the user's call): "Contact points" is "Receiver groups".**
    - **Production:** the tab, its drawer and step 3 say "Receiver Groups" (§8).
    - **Options:** (a) keep "Contact points" (Grafana's word, taken at sign-off); (b) rename the
      tab alone; (c) rename the tab and every place the word is shown.
    - **Chosen:** (c): the user asked for the tab, and its count, search, New, empty state,
      drawer, Delete, the rule page's "no receiver group", the Notifications log's column, the
      template variable's help and step 3's "Edit in Receiver groups" follow, so one thing has
      one name (the extent ours). Sentence case, as the other tabs; step 3's select keeps
      production's "Receiver Groups". The URL's `tab=receiver-groups` was production's
      already. Code names (`ContactPointsTab`, `contactPointText`) and this document's earlier
      text keep the old word.
    - **The cost:** "receiver" now names both a group and one destination in it ("Payments
      on-call receiver 1"), where Contact points and receivers were two words.
  - **Revised 2026-12-22 (the user's call): a receiver group is made from step 3.**
    - **Production:** step 3 only chooses among groups; a new one is made on the Contact
      points page, which leaves the draft (§8).
    - **Options:** (a) as production, with "Edit in Receiver groups" the way out; (b) a link that
      opens the tab in a new browser tab; (c) "New receiver group" in step 3, opening the tab's
      own drawer over the editor.
    - **Chosen:** (c), the user's call. The button sits on the first row, after Add more; the
      drawer is `ContactPointDrawer` as the tab has it, so its fields, checks and Save are the
      same. What it saves is the user's to keep (it is in the tab at once) and is chosen for this
      rule: added as a row beside the groups chosen, or put in place of Custom while Custom's
      cards are untouched. Custom with receivers typed keeps them and says the new group is in
      the select, since choosing a group from Custom drops its cards (ours). No Undo on its
      toast, as the draft may already send to it.
    - **The cost:** the group is saved before the rule; cancelling the rule leaves it in
      Receiver groups, to delete there.

**As built (P5):**

- **The order is health first.** A contact point whose last send failed heads the list, with a red
  edge, the error and when it failed; then the busiest. Each integration shows its own last send
  over the 8-day horizon, so a contact point with one broken integration out of two says which.
- **The drawer's integrations are the rule editor's destination cards,** so a one-off destination
  and a contact point's integration cannot drift apart.
  - Refresh links are simulated, because the lists are fixed.
  - Headers that carry a credential are masked with Reveal.
- **"Used by N rules"** opens to the rules, as links, and to the Rules tab filtered by the contact
  point (`?notifies=`).

**As built (P7), then revised:** P7 made retiring a contact point in use one change — its rules
opened in Rules all selected, and the bulk bar's Contact points… moved them at once. Bulk changes
came out on review (2026-10-23), so the link is "Show them in Rules" again and the refusal reads
"Used by 3 rules: move them to another contact point first."

**Revised 2026-12-28:** an SLO that sends its burn-rate alerts to a receiver group is a user of it
too: "Used by 3 rules and 1 SLO", the SLO a link to its drawer. It is counted once, not as the rules
it generates, which the Rules tab does not list; and it counts with its alerts off, because it keeps
its receivers and the store refuses the delete.

## D10. Suppression: Snooze, Mute schedules and Pause, each defined once

| | What it is | Where it is set | How it shows |
|---|---|---|---|
| **Snooze** | Stop notifications for this rule from now until a time (an Alertmanager silence) | Row, expanded panel and rule page: 5m / 15m / 30m / 1h / Custom… | "Snoozed · 23m left" chip, Unsnooze action, SNOOZE rows in Notifications |
| **Mute schedule** | Recurring quiet windows (time, duration, weekdays, timezone) | Mute schedules tab; per rule in section 4 | "Muted until 07:00" chip while active; MUTE rows in Notifications |
| **Pause** | Stop evaluating the rule | Actions menu | Paused state; listed after every other rule (folded into one "‖ N paused rules" line until 2026-12-02), unless the viewer pinned it |

- **State and notifications stay separate.** Snooze and mute silence notifications, not state. A
  snoozed rule that is firing still reads Critical, with the overlay chip, and sorts below the
  unsuppressed firing rules.
- **A mute schedule is drawn as a week grid:** seven rows of 24 hours, with its windows shaded.
  Overnight windows wrap, and the timezone shows beside the viewer's own. It also says "Active now,
  ends 07:00" or "Next: today 21:00". Production says only "Start at 21:00 · Mute for 10h ·
  Everyday".
- **Active and scheduled snoozes are listed** on the Mute schedules tab, each with its remaining
  time and Unsnooze. Production shows a snooze only as a chip inside an expanded rule. It has no
  list, and its "×" ends a snooze at once with no confirmation and no undo. Here Unsnooze offers
  Undo.
- **Custom snooze keeps production's fields:** a start time (now, or later, which makes it a
  scheduled snooze) and a duration. It adds a "Reason" note, which the notification log shows.
  Production records no author or comment.
- **As built (P5):** each schedule shows its windows in words and as a compact week, "Muting now ·
  ends today 15:00" or "Next: today 21:00" in the viewer's time, and its zone beside the
  viewer's. The snooze list holds the snoozes in force (soonest to end first), then the scheduled
  ones, each with its reason and author. Unsnooze there makes the Rules tab's change, so it says
  the same and offers the same Undo.
- **Revised 2026-12-22 (the user's call): the mute window card is framed as a receiver card.**
  The card is step 4's and the Mute schedules drawer's alike, so both change.
  - **Production:** an interval card (§9.2), the same in the wizard and the drawer: Start at,
    Mute for, Every and Timezone at their own widths, no title, a right-aligned danger
    "Delete".
  - **Options:** (a) as before: a filled card, "Mute window" and an icon-only remove, the three
    fields at their own widths and heights, the days inline with their legend, the week at
    520px; (b) step 3's receiver card: no fill, a title, Delete, every field the card's width,
    each part headed as a field is.
  - **Chosen:** (b), the user's call ("basis our recent section container components"), its
    details ours. The title reads "Mute window 1 · 21:00 for 10h · Mon–Fri · Asia/Calcutta"
    ("Not set" until it has a start and a length; a run of three or more days as a range,
    `windowSummary` in muteWeek.js), names the card to a screen reader, and has Delete on its
    line ("Delete mute window 1"). Start at, Mute for and Timezone share their row as step 1's
    timings do, at one height so their labels line up. "Every" and "Week" are headed with their
    help under them ("No day ticked means every day."; the zone's hours and when it is next
    active), the week the card's width. Above the cards, "Mute during" has its help between
    the label and the select, as Receivers has; "Add a one-off mute window" is a button, as Add
    Receiver is, and so is the drawer's "Add a mute window". The text Delete is production's
    again (ours had become an icon-only ×). Save landing on a window with something missing
    skips the head, so focus goes to Start at, not Delete (on review).
  - **The cost:** the card is taller by the two headings, and the week's hours are wider apart
    than the compact week on the Mute schedules tab.
- **Scope stays the whole rule**, as in production.
  - Later idea: "Snooze this series only" from an instance row. Alertmanager silences take label
    matchers, so the backend already allows it.

## D11. Insights (production's Stats)

**Production.** ID, Group, Alert Name, Incidents, Total Time (minutes), and Total Time % with a bar,
sorted by incidents.

- **The demo's one row is a symptom nobody flags.** The rule fired 18 times and was firing 98.82%
  of the week.
- **Its source is the `ALERTS` series** the evaluator writes, read with three PromQL queries, so a
  rule that never fired has no row.
- **The definitions are never explained.** An incident is a transition into firing; total time is
  minutes spent firing.

Every cell links to the rule.

**Here:**

- **The range's Recent Timeline** stood under the figures and over the table (from 2026-12-17,
  the user's call; D4 revised) *until it was dropped on 2026-12-28 (see "Revised" below).*
- **Columns.** The same, plus:
  - median incident duration;
  - notifications sent;
  - a delta vs the previous period on Incidents and Total time (rule 6).
- **Flags.**
  - **Always firing** (≥ 50% of the range): miscalibrated.
  - **Flapping** (many short incidents).
  - **Never fired** across a long range: possibly dead.
- **Each row offers Tune.** It opens the editor with the preview set to the same range and the
  suggested threshold showing (D7). *(Since 2026-12-16 the preview is folded into the editor's
  head, and the suggestion shows in its box, "Suggests 100 ms"; Use is one click into it. D6.)*
- **Every rule appears**, joined from the rules list, so "Never fired" can be said at all.
- **Column definitions** sit in `InfoTip`s on the headers.
- **A summary strip on top:** incidents, firing time, failed notifications.

**As built (P6):** the flags are `insightFlags` (utils/alerts/insights.js), one pure function that
the data module and the tests share.

- **Always firing:** 50% of the range or more.
- **Flapping:** 6 or more incidents, a median under 10 minutes, and at least 4 an hour.
- **Never fired:** over a day or more, no incident and no pending stretch either. A rule that went
  pending is alive.
- **Order and comparison.** Rows lead with the flagged, then sort by incidents. Changes are shown
  as neutral arrows, never a status hue. Over a week there is no comparison: the previous week is
  past the evaluated history.

**Revised 2026-12-28 (the user's call): Insights is one searchable table, framed like the services
table.** The All/Flagged toggle and the Recent Timeline (D4) both come off. In their place: the
shared query field (`TableQuerySearch` over one `rule` column, as Home and Infra have it), with
`SearchCount` under it. Each flag is a tag chip on the rule (`svc-tag`, as the services table draws
them), so a noise label is also a filter — free text, or `rule.flag:flapping`, `rule.group:Platform`,
`rule.id:508`. Tune becomes a boxed icon at the row's end (a wrench, as the Errors table's row
actions are; an SLO rule's is the external-link to its SLO). Download CSV moves to the panel head's
right and still exports every rule. The summary strip becomes the service page's scorecard row
(`KpiCardRow`), dropping its "↑N vs the previous period" lines (the one place the tab parts from
rule 6; the table's per-rule deltas stay). Failed notifications carries a `critical` status as the
service cards carry theirs — neutral on screen, those cards having dropped the severity border on
2026-12-02. The columns, the flag rules and the Tune behaviour above are otherwise unchanged. (The
strip's cards were pared to bare label + figure on 2026-12-29: the "N always firing" note under
Flagged rules came off too, the user's call, leaving the breakdown to the table's flag chips.)

**Revised 2026-12-29 (the user's call): two ranked bar lists between the strip and the table.**
*Most incidents* — the five rules with the most incidents, each linked, largest first (a rule that
never fired is left out). *By group* — the five groups whose alerts spent the most time firing,
their alerts and incidents rolled up (so a group's total can run past the range, since it sums
across the group); `byGroup`'s `n` caps the list, the roll-up itself stays whole. Both are `RankBars` (a name, an optional muted count, a value, over
a magnitude bar) in the shared `.two-col` grid, so they stack on a narrow window. The bar is the
brand blue the table's `CellBar` uses — a length, not a severity: the mock's amber/purple/red would
have read as status, so they are dropped (rule 2). `topIncidents` and `byGroup`
(`utils/alerts/insights.js`) are the roll-ups; the firing total reads in `formatElapsed`, the tab's
own unit, not the mock's flat hours.

The same day, the **Notifications** column was pared back (the user's call): its "vs previous" delta
came off — principle 6 only ever promised that delta on incidents and firing time — and any failed
sends dropped to their own line under the count (`N failed`, still the one severity hue) rather than
trailing it inline.

## D12. Notifications (production's Notification History)

**Production.** Alert Name, Receiver (the full webhook URL), Status, Details (empty) and Timestamp,
filtered by Status (ALL / SUCCESS / ERROR / MUTE / SNOOZE) and Alert.

- **Fired or resolved is never said.** The API record (`id, rule_id, rule_name, receiver_type,
  receiver_data, status, details, created_at`) has no such field; see PLAN.md, "Needs from the
  backend".
- **Pagination** is 20 rows with a red "Load more", and search runs only over the loaded pages.
- **MUTE and SNOOZE** share one grey tag.
- **Details** open in a modal of raw text.

**Here:**

- **A log with an Event column:** Fired, Resolved, Reminder, Muted, Snoozed, Failed.
- **The receiver as icon + contact point + integration.** The full target sits in `title` and in
  the expanded row.
- **Details** that say *why*: the error text for a failure, the schedule for a mute, who snoozed
  and until when.
- **Links** to the rule and the instance.
- **Facets:** Status, Event, Rule, Group, Contact point, Integration.
- **The URL** reads production's `rule_id`, so the rule row's history link lands where production's
  does. Production writes no other filter to the URL; ours writes its facets in our own dialect,
  using production's status values (SUCCESS / ERROR / MUTE / SNOOZE).
- **Paging** is the platform's: twenty rows, then twenty more as the list's end scrolls near
  (`useRevealRows`), under "Showing N of M". It was "Show 20 more · Show all" until 2026-11-05.
- **Rows expand in place**, matching the rules list (Q5). This replaces production's raw-text
  Details modal. The expansion shows the payload, the full target and, for a failure, the error
  text in a scrollable mono block.

**As built (P6):**

- **Event and Status are two columns.** Event is what the message was about (Fired, Reminder,
  Resolved); Status is what became of it (Sent, Failed, Muted, Snoozed). A muted resolve then
  still reads as a resolve, which one combined column could not say.
- **One component in two places.** The same log serves the Notifications tab and the rule page,
  where it drops the Rule column.
- **Integration** joined the URL's facet keys.

## D13. Entry points in, and handoffs out

**Production's entry points.**

- **Where they live.** The ⋮ menu of every *titled* chart (about 750 of them), every table (one
  item per column), scorecards and dashboard panels. Also the Logs / Traces / Mobile Traces query
  bars, the Synthetic Monitors bell, and Clone.
- **What they carry.** All pass only `{model, query, datasource}` in router state. Name, group,
  tags, receivers and a threshold are never prefilled.
- **The downsampling trap.** On an install with metric downsampling on, the playground among
  them, APM charts pass a raw query full of `$__…` placeholders. The editor then opens on Code
  under a "The query contains variables that are not supported in alerts." banner with a "Fix
  query" button.
- **Explore offers none**, because its chart has no title and so no menu.

**In:**

- **Service, Infra and Browser cards.** `CardMenu` already offers "Create Alert", "Create Alert
  (<total>)" and "Create Alert - <column>"; today those toast "not part of this prototype yet".
  - An `alertPayloadForCard()` modelled on `explorePayloadForCard()` builds the Quick model:
    calculate, service, endpoint and `latencyInMs`. Because it sends a model and never a raw
    query, the placeholder banner cannot happen.
  - It defaults the tiers to the `status.js` thresholds that colour that card, so the new rule
    fires exactly when the card turns amber or red.
  - It suggests a name and group from the card ("payment-service p90 latency", group =
    service). Production prefills neither.
- **Logs and Traces.** "Create alert" opens the editor with the current query as a Builder model
  plus `stats count()`, which is what production does. This retires the mock
  `components/explorer/AlertDrawer.jsx`.
- **Mobile Traces** keeps the menu item, disabled with "Mobile alerts aren't available yet", until
  the Mobile datasource lands. It was deferred at sign-off.
- **Errors drawer.** "Alert on this error": a count of that exception, from the Traces source.
- **Explore results toolbar.** "Create alert" from the committed query (ARCH D14 deferred this from
  Explore itself).
- **Home.** The summary strip gains firing alerts, and the incident banner links to the rule. The
  benchmark's onboarding item "set an alert rule (2 of 7 services)" reads coverage from this module.
- **Service page.** The header gains "2 rules · 1 firing", linking to Rules filtered by the
  service. The settings drawer's mock Alerts tab (Alert channel, Suppression window, Auto-resolve
  after) becomes that service's real rules plus a Create button.

**Out:** the rule page's handoffs (D5). All of them go through `openLink`, the way Errors' do.

**As built (P4):**

- **Service cards.** `alertPayloadForCard` reads the card exactly as its Explore item does and
  watches the card's scope as one series. Its tiers are inclusive (`>=`), because a badge turns
  amber at its warn figure. It names the rule ("payment-service p90 latency") and files it where
  that service's rules already are.
- **Infrastructure.** A host's "CPU Used %" chart is an Advanced rule over
  `system_cpu_utilization × 100`, the metric Explore reads, at the host table's own 70% / 85%.
  The other Infrastructure charts keep their toast until their metrics reach the store.
- **Logs and Traces.** The bar's query goes through `toExploreLogsQuery`, the same LogsQL
  Explore gets, with `| stats count()` when it has no pipe of its own.
  - Mobile Traces lists the item, disabled, with "Mobile alerts aren't available yet".
- **Browser cards** say alerts on browser metrics come later and point to Logs, since the store
  has no browser metrics to watch.
- **Deferred to P7 (7a):** the Errors drawer, Explore's toolbar and the service header.

**As built (P7):**

- **Errors drawer.** "Alert on this error" watches the metric counter, not the Traces source above:
  `sum(rate(cube_apm_errors_total{service, exception})) * 60`, an Advanced model read as
  "JedisPoolException rate" in errors a minute, warning above 1/min held for 2 minutes. The span
  store samples rows, so a count of one exception there was sparse, and over some hours empty
  while the drawer counted hundreds; the counter reads at every minute.
- **Explore's toolbar.** "Create alert" sends the active tab's model while the chart still draws
  what it spells, so the rule opens on the same builder; otherwise the committed query, in Code
  (`alertPayloadForExplore`).
- **Home.** A nudge about the worst firing rule: a card filled with the panel tint, no outline or shadow, the
  severity in a tinted icon and the facts' own words rather than a red bar, the rule's name, its value
  against its threshold (the condition it met, where there is no multiple: "critical when equal to
  0") and for how long on a line of their own, and Open rule. Nothing while
  nothing fires. *Revised 2026-10-23:* the "Alerts firing" pill and the coverage line ("Alert rules
  watch 6 of 7 services", with the missing service's rule) came out on review, Home's summary strip
  with them, and the red banner became this nudge.
- **Service page.** The settings drawer's Alerts tab lists the service's rules worst first and
  offers Create, seeded with what the service lacks: error rate, then p90 latency, then throughput —
  never a copy of a rule it has. *Revised 2026-10-23:* the header's "6 rules · 5 firing" link came
  out on review.

## D14. The URL

`utils/alertsUrl.js` reads production's dialect and ours, the way `errorsUrl.js` does:

- **Production's dialect, kept.**
  - `tab`.
  - `rule_id`: on Rules it expands that rule and scrolls it into view, as production does; on
    Notifications it is the rule filter.
  - `alert_id`, the instance a notification links to. Production ignores it; we select that
    instance.
  - `notifyTime`, which centres the range on ±30 min when the link is old, as production does.
  - `incidentTime`, which anchors the investigation handoffs, as production does.
  - `config`, the PagerDuty connect return.
- **`time`** is read once on a cold load and never written; App owns the range. Production's
  `refresh` is a cache-buster, and is ignored.
- **Ignored on purpose:** `service`, `index`, `name`, `kind`, `view`, `env`, `refresh`, `category`,
  `host`, `sv`.
  - These are the APM page's sticky keys, and production carries them into every module. The study
    link (`/alerts?service=cubedemo-web&index=cube:error&name=…&view=graph`) lands on the plain
    rules list there, so it must here.
  - It follows that **our own service filter cannot be called `service`**.
- **Our own keys** (facets, search; group-by until 2026-10-21, D3) are written in a fixed order with `replace`, while
  the path is `/alerts`.
- *Revised 2026-11-04:* **one path of ours**, `/alerts/templates`, Browse Templates
  (docs/decisions/alerts-page.md). Production has no template route; `templates` is claimed before a
  segment can be read as a rule id (ids are numeric). Its keys — `sub`, `domain`, `q`, `type`,
  `source`, `urgency` — follow the rules above: fixed order, `replace`, none of the ignored ones.
- **The create-from-context payload** rides in App state with a nonce, as Explore's handoffs do
  (decided at sign-off, Q8).
  - As in production, the prefilled editor's address (`/alerts/new`) can't be shared, and a
    reload returns a blank editor. The unsaved-changes guard (D6) warns before that reload.
  - If URL state sync lands platform-wide (`docs/decisions/query-builder-phase8.md`), this is one
    of its consumers.

## D15. Data: production-shaped, a function of the window, one source for every view

- **Shape.** `src/data/alerts.js` returns the backend's JSON shapes: rules with `alerts[]`, receiver
  groups, mute groups, silences and alert logs. `utils/alerts/model.js` maps them to view models:
  state, severity, scope, sentence. Integration replaces the data module with fetches and nothing
  else.
- **Time.** Following `time-range-windowing.md`, alert state is evaluated **per instant** from the
  shared incident profile, as `healthHistoryForWindow` does, and never from a window mean.
  - The payment rules cross their thresholds on the incident's 4-minute ramp, 22 minutes ago, then
    turn Pending, then fire after their `for`.
  - order-service and shipment-service fire Warning on p90 (188 ms and 165 ms against 150).
  - Thresholds come from the exported `THRESHOLDS`.
  - A quiet window fires nothing.
- **One evaluator, two bindings.** A rule reads the incident profiles when one describes it (seeded
  queries, Quick models, monitors, SLOs) and Explore's engines when none does
  (`data/alertsEngine.js`). Either way the same state machine reads it, and the editor's preview
  reads it too (D7).
- **One source of truth.** Firing intervals are computed once. The timeline, the rule-page strip,
  Insights' counts and the notification log are all derived from them: a notification every
  `repeatInterval` while firing, plus Resolved, MUTE inside a schedule, SNOOZE inside a silence, and
  one ERROR from a deliberately broken webhook. They cannot disagree.
- **A rule's chart is what its evaluator read.** Each point is the rule's query at its bucket's
  close, on the rule's own schedule, not the bucket's mean. A 5-minute rule holds each reading for
  five minutes. This is what production's rule graph draws: the expression at each step.
  - The line crosses its threshold where the state strip turns.
  - The newest point is the reading the state was decided on, so the banner, the Now KPI, the
    legend and the alert's `value` are one number at every range, under one rounding.
  - A bucket mean could not do that. Over Last 7 days the last bucket spreads the 22-minute
    incident over hours and sits under the threshold the rule is firing over.
  - This is where a rule's chart and the service page's differ on a wide range. The service page
    draws aggregates (how the stretch went); a rule's chart draws readings (what the rule saw).
    Over Last 1 hour they are the same line within the jitter.
  - Set on 2026-10-16, after the P3 session found the legend and the banner a reading apart
    (15.8% against 15.6%).
- **Every state, at least once.** The seed covers critical, warning, pending, OK, no data, rule
  error, paused, snoozed and muted. Each source and type appears: metrics, logs, traces, anomaly,
  and synthetic-managed rules (production's "Synthetic down - …").
- **One alternative was considered and set aside.** We could emit the `ALERTS` series into
  `metricsStore` and run production's Recent Alerts and Stats queries unchanged, the way Explore
  runs production's builders byte-exact.
  - The cost is engine support for `increases_over_time`, `default_rollup` and `label_join` /
    `label_copy` / `label_set`.
  - Instead we compute intervals in JS and keep production's queries in the reference, ready for
    the backend.
- **Edits.** Rules, contact points, schedules and snoozes created in the prototype live in an
  overlay over the seed. The repo has both precedents:
  - Saved queries keep theirs in React state, for the session only.
  - Theme and the Errors rail width persist in `localStorage`, inside try/catch.
  - Decided at sign-off (Q9): `localStorage`, inside try/catch, under a versioned key, so a
    demo survives a reload. A seed change bumps the version and discards stale edits rather
    than mixing them in.
- **Tests** pin three points, as the other data modules do: Last 1 hour (which rules fire and since
  when), a quiet absolute window, and the ends of a wide window.
  - None of them assumes the hour. `BASE_TIME` is the wall clock at load. Quiet hours mute 509 from
    21:00 to 07:00 IST, and 509 flaps, so its state is read rather than pinned.
  - Every alert suite has passed at 54 instants across one day, run under a fake clock (a preload
    that moves `Date`, `FAKE_NOW_MS=… node --import <preload> <bundle>`). Run that again after
    seeding anything that depends on the hour.

## D16. Live data, loading, empty and failure states

- **Live without the setting.** The rules list refreshes on its own, because alerts are live, and
  shows "Updated 12s ago". PageBar's auto-refresh still governs the charts. *Revised 2026-10-21:*
  the line sits in the page bar ahead of Auto, on every tab, and reads "Updated just now" for the
  whole first minute, then "Updated 3m ago".
- **One quiet failure line instead of a toast per poll.** During this study's network outage,
  production stacked nine "Failed to fetch alerts: AxiosError: Network Error" toasts, one per
  background poll. Here a failed refresh shows one inline line, "Couldn't refresh, showing data
  from 15:02 · Retry", and the last good data stays visible.
- **Loading** uses skeleton rows (the HomeSkeleton precedent). Space for the timeline is reserved,
  so nothing jumps when it arrives. *Since 2026-12-17 the timeline is Insights' and the Rules
  tab reserves nothing above the list; a calm day's one line arrives after the first load (D2
  revised).*
- **Every change confirms itself.** In production only "Test" ever shows a success toast; save,
  delete, pause, snooze and unsnooze all succeed silently.
  - Here each confirms in a toast.
  - The reversible ones (pause, snooze, unsnooze, delete of a snooze) offer **Undo**.
- **Deleting says what it does:** "Delete rule" — "It stops evaluating and notifying. Its
  notification history is kept." — [Cancel] [Delete rule]. Production's dialog ends in a generic
  "Yes".
- **As built (P7): bulk changes, then removed.** P7 built them (R17; production has none): a
  select box per row and a bar that changed the selection as one change with one Undo. On review
  (2026-10-23) they came out, with the count line above the rules; a rule changes from its own
  menus. ⌘Z / Ctrl+Z undoes while an Undo toast is up, since the toast is beyond keyboard reach
  in the 4.5 s it shows.
- **The time picker shows only where the range applies:** Rules (its timeline; since 2026-12-17 its calm line, "no alert fired in the last 1 hour"), Insights (its timeline since that day),
  Notifications and the rule page.
  - Production shows it on Receiver Groups and Mute Groups, where it does nothing.
  - PageBar gains a way to omit it; other pages are unchanged.
- **Empty states** answer the UX review's three questions (§2.6): what goes here, why it is empty
  now, what fills it.
  - No rules yet: "Start from a service" lists services without coverage, each with a suggested
    rule.
  - No matches: the filter that emptied the list, with a clear button.
  - Nothing firing: the last resolution time.

## D17. Accessibility and keyboard

- **Labels.** Every icon-bearing control has visible text or `title` + `aria-label` (rule 4).
- **Menus** use CardMenu's roving focus. Drawers and dialogs use SettingsDrawer's (`trapTab`, Esc,
  restored focus).
- **Colour is never alone.** Every state chip and timeline bar carries its word, as text or `title`
  ("Status: Critical").
- **Shortcuts:**
  - `/` search and `n` new rule.
  - `↑/↓` move between rule rows; Enter or Space expands or collapses one.
  - `Esc` closes menus and dialogs.
  - Each appears where it applies, as `kbd` hints, the way `RawQueryInput` does.
- **Tabs** use the shared `ViewTabs`: roving focus, ←/→ between tabs, and a labelled tab panel.
- **Both themes:** colours come only from `var(--…)` tokens.

**As built (P7, the verification pass):**

- **Focus never falls to the page when its control leaves.** A deleted row hands focus to the row
  that took its place; a deleted contact point or schedule to the next one;
  PagerDuty's connect swap to the new state. A
  destination card just added takes focus at its first field; a failed Save in either config
  drawer moves focus to the first thing to finish, as the editor's does.
- **Seg-toggle radio groups** (Static / Anomaly, access mode, Insights' filter; the editor head's
  Active / Paused until it left on 2026-12-16) are one Tab stop with the arrows between options.
- **Solid chips hold 4.5:1**: the dark theme's bright red and blue, and amber in either theme, take
  the darkest ink; the light theme's deeper fills keep white.
- **Narrow windows**: the tab strip tightens below 1100 px and drops its icons below 860 px instead
  of clipping Notifications; Insights' table fits its card so Tune
  stays in view.
- **Left for the app**: focus after a route change and a skip link, the facet rail's mouse-only
  group headers, and the toast's fixed 4.5 s.

## D18. Rules that other modules manage

Two kinds of rule are created outside the editor. Both are in v1 (decided at sign-off, Q6).

**Synthetic-monitor rules.**

- **What they are.** Production's "Synthetic down – <monitor>" rules: Advanced model
  `max(cube_synthetic_monitor{id="N"}) by (id, group, name)`, condition `== 0`, tags
  `kind=synthetic` and `severity=critical`.
- **In the list** they carry a "Synthetic" source chip and "From monitor <name>".
- **They can be edited here, as in production.** The editor opens with a one-line note: "Created
  from the monitor 'Docs'. Changes apply to this rule only."
- **From the monitor's side** (built 2026-12). The alert button on `/synthetic` and on a monitor's
  page lists the rules that watch it, each with its state, and creates one when there are none.
  The rule page's "Open monitor" goes back (`docs/decisions/monitors-page.md`).

**SLO burn-rate rules.**

- **Production hides them.** The SLO drawer's "Alerts" switch creates multi-window, multi-burn-rate
  rules with "Receivers for Fast Burn alerts" and "Receivers for Slow Burn alerts", but production
  does not list them in Alerts, so a firing burn alert has no home there.
- **Revised 2026-11-26: they are left off the Rules tab.** They belong to their SLO, so the Rules
  tab (`RulesTab`, `isSloRule`) filters them out of the list, the firing band, the timeline and the
  facet counts; the Source facet no longer offers "SLO". They keep their own rule page (reached by
  URL, and from the SLO they belong to), where the data is unchanged. This supersedes the "appear
  in Rules, read-only" treatment below, which held until then.
- **How they read where they still appear (the rule page):**
  - an "SLO" source chip and "From the SLO for <service> <endpoint>";
  - one rule per objective and speed, error or latency × fast or slow;
  - fast burn reads Critical and slow burn reads Warning, following production's own copy ("deliver
    critical alerts (when budget is being consumed fast)", "non-critical alerts (when … slowly)").
- **What you can do with them.** Snooze, because it holds notifications, not configuration.
  Notification history. "Edit in SLO", a link to the SLO's drawer
  (`/slo?tab=…&service=…&endpoint=…`). No Pause, Edit, Clone or Delete, because those would contradict the SLO's own switch.
- **Data.** The prototype derives them from seeded SLO configs in production's `/slos` shape; the
  evaluator still fires payment-service's fast burn during the incident, and the SLO page
  (`docs/decisions/slo-page.md`) shows it where the Rules tab no longer does. Integration needs the backend to
  expose them; see PLAN.md, "Needs from the backend".

## Decisions taken at sign-off (2026-10-15)

| # | Question | Decision |
|---|---|---|
| Q1 | Tab labels | **Rules / Insights / Contact points / Mute schedules / Notifications.** The strip uses the service page's `.view-tabs` pattern through a shared `ViewTabs`, extracted from Browser's accessible copy; both existing pages move onto it unchanged. |
| Q2 | Severity of a firing alert with no label | **Warning (amber).** Critical needs the critical tier or `severity=critical`. |
| Q3 | Landing | **"Firing now" band** above the rules: summary pills, incident banner, timeline. *Revised 2026-10-21: the title, pills and banner removed; the band keeps the timeline (D2). Revised 2026-12-17 (the user's call): the timeline is Insights' (D4).* |
| Q4 | Editor layout | **One page with a sticky preview**; stacked below ~1280px. *Revised 2026-11-11: a vertical stepper beside it. Revised 2026-12-16: the preview folded into the head, where Cancel and Save stood; the steps take the width, across the top of one panel, one showing (D6).* |
| Q5 | Rule row click | **Expand in place, as production** (not the proposed drawer). The whole row toggles; the name stays a link. Notification rows follow suit. |
| Q6 | v1 scope | **In:** per-rule custom permissions, Jira, SLO burn-rate rules in the list (read-only; later dropped from the Rules tab, 2026-11-26 — see D18), editing synthetic-managed rules. **Deferred:** the Mobile datasource (shown disabled). |
| Q7 | Service of a rule | **Derived from the query's matchers**; "No service" otherwise. No editor field. |
| Q8 | Create-from-context prefill | **App state with a nonce**, like Explore's handoffs; not encoded in the URL. |
| Q9 | Prototype edits | **`localStorage`, versioned.** |
