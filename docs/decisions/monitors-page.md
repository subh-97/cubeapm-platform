# The Monitors pages

Three pages under `/synthetic` (sidebar, Monitors): the list, one monitor
(`/synthetic/:id`) and the form (`/synthetic/new`, `/synthetic/:id/edit`). A
monitor requests one address every 30 seconds and judges only the status code.
The pages answer, in this order: is anything failing now, what kind of failure
is it, since when and how often, was anyone told, and where to look next. The
study and the design (D1 to D14, journeys J1 to J12) are in `docs/monitors/`.

What follows is what is worth not re-deriving.

## One state function, whole minutes

`src/data/monitors.js` decides a monitor's state at an instant. The list, the
page, the alert rules and Explore all read it, so a rule fires for exactly the
minutes the strip shows red. Failures start and end on whole minutes counted
back from the current one, so both checks of a minute agree and no figure
depends on the second the app was loaded.

An edit or a pause applies from now on and never rewrites what was checked. The
alerts store does that (`saveMonitor`, `setMonitorStatus`, `removeMonitor`), not
the form, because a rule reads the same monitors. The store returns an undo for
each, which is what the messages offer. It dates each by the minute it is really
made in, not by the page's clock (Known gaps, the third).

`src/utils/monitors/model.js` turns that into rows, groups and every sentence on
screen. It is pure, so the words are tested there rather than in the page.

## Down and Unhealthy both count, and are always told apart

Down is no answer. Unhealthy is an answer with a code the monitor does not
accept. An incident is an unbroken run of failed checks of either kind, shown as
Down when any of it was, and every total splits the two ("1 incident, 21m
unhealthy"). Production counts only Down, so a monitor there can read 0.00%
uptime beside "0 incidents".

- **Uptime divides by the minutes that were checked.** Time paused, or before
  the monitor existed, is left out and said ("3d 1h not checked"). With nothing
  checked there is no figure, not 0%.
- **The minute in progress is left out, unless the monitor changed in it.** One
  made, resumed or edited a moment ago became what it is in that minute, and its
  page would say Down beside "Nothing was checked", or Unhealthy beside 100%
  uptime and no incidents. `spanFor` counts it over the same length ending with
  that minute, on the list, the strip, the cards and the incidents alike, so its
  blocks still line up with the row above. Its rules count the minute too: the
  rule's page puts it in Recent events and Incidents.
- **Today is compared with yesterday from midnight**, for as long as today has
  run, because that is what the words beside the figure say. Every other range
  is compared with the time just before it.
- **It is cut, never rounded.** 100% is printed only when nothing failed.
- **State is now's; the range covers the strip, uptime and incidents.** When the
  range ends before now the panel says so. Monitors that failed inside the range
  still rank above those that did not, so a past range opens on what failed then.

## The list is ordered by what is wrong, and opens there

Groups by their worst monitor, monitors by state and then by failed minutes. A
group is open on arrival when something in it is failing or failed in the range.
What the reader opens or folds is kept across refreshes and ranges; a search
opens every group it keeps and has folds of its own, so clearing it gives the
list back as it was. `rank` is higher for worse, so the first click on State
puts the worst on top.

The failing monitor is the first row and nothing above the table repeats it. A
box that named it stood there; the user took it off on 2026-12-29.

A paused monitor ranks last whatever it did before, so pausing the failing one
sinks its group. The notice at the top goes too: nobody is asking about it now.

A clicked header orders the monitors inside each group as well as the groups. A
group shows no last check and no last incident, so for those two the groups stay
where they are and only their monitors move.

The search takes an address as it is pasted, scheme and trailing slash included,
because that is what people have to hand (`address: true` on the `url` field in
`MONITOR_FIELDS`). A state still has to be asked for by name, or `up` would
find "Default Group"; typing `unhealthy` alone finds nothing and says "Try
state:unhealthy" while there is one to find.

Below about 1,150px the table scrolls sideways with its first column pinned, as
the SLO list's is. That cell is painted the row's own colour (`--mon-row`), so a
new row state has to set that too.

A strip's "not checked" blocks are drawn at half strength. At full strength the
neutral is the darkest thing on a light page, and a paused monitor would shout
over a failing one. The block asks for it itself (`HealthStrip`'s `quiet`).

## The alert button is a claim, so every kind of rule counts

"No alert rule watches this monitor, so nobody is told when it fails" has to be
true. `monitorsOfRule` reads a rule's query for the monitor metrics and matches
by id, name, group or pattern; a query the parser cannot read falls back to the
text. Production's bell finds only rules that name one id.

A rule over several monitors reads "1 firing" only on the one its alert is
about. The delete dialog lists the rules made for this monitor alone, which stay
with no data, apart from those that go on without it.

## Never why, only where to look

A check records pass or fail and nothing else, and the page says so. When the
address belongs to a service we trace, or a Browser app, it offers that: the
service on its Errors tab, its failing traces five minutes either side of when
the failure began, its errors. These are the alert rule page's own builders, so
they land on rows. None of them names an endpoint: a health address is not one
of the service's.

The mock knows which code it answered with. **It must never reach a screen**, and
neither must a header's value outside the form; `monitors.test.js` checks both.

## The form

- A field says what is wrong once it has been left with something in it; Create
  says all of it and focuses the first. The line that appears would move the
  button being pressed out from under the pointer and lose the click, so it
  waits for the release (`useAfterPress`).
- Under the pattern it says which common codes are accepted. A check matches the
  whole code, so `20` matches nothing and is refused.
- The labels stand above the fields, as in the rule editor. The design drew them
  beside.
- `?clone=20` keeps a copied form through a reload. An id that names nothing
  says "Monitor not found", where production opens an empty form.
  Only on arrival: a form already open keeps what was typed when its monitor is
  deleted in another tab, and Save says "Storefront was not saved. It has been
  deleted."
- One press too many of Save saves once. The form is still on screen while the
  history steps back, and used to make a second monitor (`finished()` in
  `useLeaveGuard`).
- A header name may be anything HTTP allows, so `X_Api_Key` and `x.token` pass.
- Cancel goes back in the history to the page that opened the form
  (`location.state.from`), and so do saving an edit made from the monitor's
  page and that form's crumb to it. Going on to a second copy of it made the next Back seem dead. Create
  puts the new monitor in the form's place and hands it the form's `from`.
- Deleting from the monitor's page goes back to the list it was opened from, with
  its search. Opened from anywhere else, the list takes the page's place, so
  Back never lands on the monitor that is gone.

## The address

`utils/monitorsUrl.js`. `monitor_id` is production's: it opens that monitor's
group, marks its row and scrolls to it, and typing a search lets it go. `q` and
`clone` are ours. `time`, a preset or a pair of times, is taken once on arrival and never
written.
Everything else in a production link is read past and removed by one replace.

## Differences from production

1. Groups are ordered by severity and open where something failed; production
   is A to Z, folded.
2. A row does not unfold. Its request and accepted codes are its address's hover
   text; the rest is on the monitor's page.
3. Incidents and downtime include Unhealthy; uptime leaves out unchecked time.
4. The list's state is always now's.
5. No Active Monitors chart: the strips say it, and Explore draws it.
6. Five row controls became one alert button and one menu. The bell's menu opens
   on click, not hover.
7. Success codes start at `2..`; saving opens the monitor; a clone starts active
   even when its source is paused.
8. Header values are never shown outside the form.
9. `q` and `clone` are new.
10. GitHub Status keeps the demo's id 19 (17 in production), and Cloudflare flaps
    here where production's is always unhealthy.
11. The form refuses a header name HTTP does not allow; production saves it.
12. Not built, because production has none of them: response time, the received
    code or error, locations, a choice of interval, a test button, export,
    targets, maintenance windows, roles.

## Known gaps

- A rule on a paused monitor reads Normal, not No data. Its series still exists,
  and emptying it would drop the firing it recorded. The pause message says the
  rule cannot fire until the monitor is resumed.
- The seeded failures are placed back from the moment the app loads. After a
  pause and a later reload the incident starts that much later, cut by a pause
  that has kept its own time.
- The pages' clock is the moment the app was loaded, and Refresh and auto refresh
  do not move it: "Last check" and the strips stand still until a reload, as
  every figure in the demo does. A monitor made, paused or edited later is
  dated by the real minute in the store and reads here as done at the load.
- The Alerts pages write a date without the comma ("Dec 27 06:21").

## Open questions

Built as recommended; either can be changed on its own.

1. Should Unhealthy count as an incident? Yes here, labelled apart, because it
   already lowers uptime.
2. Should Create alert fire on Unhealthy as well as Down? Yes, it is
   production's own condition. For "no answer" only, use
   `cube_synthetic_monitor_error` with the condition 1.
