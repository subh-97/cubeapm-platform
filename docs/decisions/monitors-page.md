# The Monitors pages

Three pages under `/synthetic` (sidebar, Monitors): the list, one monitor
(`/synthetic/:id`) and the form (`/synthetic/new`, `/synthetic/:id/edit`). A
monitor requests one address every 30 seconds and judges only the status code,
or runs a script in a browser every one or five minutes and judges its steps.
Production has the first kind alone, asked from one place: **locations,
response times and scripts are ours**, built at the user's request, and the two
sections on them below say how. The pages answer, in this order: is anything
failing now, what kind of failure is it, since when and how often, was anyone
told, and where to look next. The study and the design (D1 to D14, journeys J1
to J12) are in `docs/monitors/`.

What follows is what is worth not re-deriving.

## One state function, whole minutes

`src/data/monitors.js` decides a monitor's state at an instant. The list, the
page, the alert rules and Explore all read it, so a rule fires for exactly the
minutes the strip shows red. Failures start and end on whole minutes counted
back from the current one, so both checks of a minute agree and no figure
depends on the second the app was loaded.

Locations and scripts did not add a second truth. `monitorRuns(m)` is still the
monitor's state for every page, rule and Explore query, and the seeded address
monitors read exactly what they did. `locationRuns(m, id)` is the same list for
one place, and `scriptRuns(m, span)` are the runs whose results
`monitorRuns` is made of.

An edit or a pause applies from now on and never rewrites what was checked. The
alerts store does that (`saveMonitor`, `setMonitorStatus`, `removeMonitor`), not
the form, because a rule reads the same monitors. The store returns an undo for
each, which is what the messages offer. It dates each by the minute it is really
made in, not by the page's clock (Known gaps, the third). A script's run is a
whole result, so a pause leaves the run of its own minute standing and stops the
next one: pausing on a failed run used to take that run off the screen and raise
the uptime. A script saved is run at once, and that run is the minute's.

`src/utils/monitors/model.js` turns that into rows, groups and every sentence on
screen. It is pure, so the words are tested there rather than in the page.

## Locations (ours)

Eight places in four regions (`monitorLocations.js`). A monitor may name some of
them (`locations`); one that names none is checked from all eight, which is what
every record saved before this says.

- **A monitor fails when at least half of its locations do.** Fewer is one
  place's trouble with its way there. The page says so in a sentence when it
  happens, because "7 of 8" does not say whether that is bad.
- An address that fails fails everywhere at once, so the seeds' states did not
  move. A place failing on its own is `outagesOf(host)` in `monitorAddresses.js`:
  never two places at a time, so it takes a monitor down only when the viewer
  has cut it to one or two locations. São Paulo has not reached the shop for the
  last nine minutes; Storefront stays up.
- **A response time is the distance and the service's own time** (`responseMs`).
  payment's and order's addresses got slower from everywhere when payments did,
  by what that service added. A check that got no answer has none, so a line
  stops where the answers did.
- The figure is the median, and it says so. A region's is the average of its
  locations' medians, so two near places do not outvote a far one.
- The panel stands under the cards, over Checks, worst region first. Its table
  is the chart's legend: a name's colour is its line's, the same on every
  monitor, and pressing one leaves that line alone. The eight colours are picked
  out of the Browser palette rather than its first eight (`locationColor`),
  which put São Paulo and N. Virginia in nearly the same violet.
- The list has a Locations column, "8", or "7 of 8 up" when some fail. The strip
  gave up 38px for it, so the table still fits a 1386px window.

## Scripts (ours)

`type: 'browser'`, with `every` (60 or 300 seconds) and `steps`: open, click,
type, wait for, expect address, expect text. The state functions branch on
`isScript` and nothing else reads `type`.

- **A run is made from one location, the next in turn**, and is dated by when it
  ended. A script therefore has no Locations panel: its runs say where from, and
  no place is up or down on its own. When a seed runs and whose turn it is are
  read off the clock, so a link to a run finds the same one after a reload.
- **A failed step is Unhealthy; the first page not opening is Down.** The run
  stops there, and the rest are "Not reached".
- **Checkout flow fails because payments do**, and for nothing else since. Each
  run pays by `POST /v1/payments`, and `paymentFailure(t)` fails it in
  proportion to that endpoint's error rate, with the code and the wait that
  service gave. In the last hour that is 4 of 60 runs, the newest among them.
  One or two more in the week never got the page open. Login flow does not pay,
  and passes.
- **Its failures are counted in runs, not minutes**: "3 incidents, 4 runs
  unhealthy". The newest run has only just ended, so minutes would come to one
  more than the incidents lasted. The cards, Checks, Incidents ("2 failed runs")
  and the Runs table give one count. How long an incident lasted stays clock time.
- A script the viewer makes meets the same payments if it presses Pay now in
  this shop, since it is the shop that fails. Any other passes every step
  unless nothing answers at its first address.
- **The page knows more than for an address, so it says it**: which step, how
  often since the first one, and what the shop's own call came back with. Its
  hand-offs go to the service that step called and name the endpoint
  (`targetOfRow`).
- Latest run stands under the cards: the steps on the run's own time axis, the
  failed one open, and beside them the shop's page as it was at the step chosen.
  Pictures are drawn by the same `ShopScreen` as session replays. A page of any
  other site says that no picture was kept.
- Runs scrolls inside its panel, eight and a half rows tall. A day of a script
  is 1,440 rows, and Checks and Incidents are under them.
- **A step's hidden text is masked wherever it shows but its own field on the
  form**, like a header's value, and at one length. That takes in the pictures:
  the field, the address bar, the shop's search box, and the pages where the
  shop prints an address back. A hidden search's own results have no picture,
  because what was found says what was looked for. `shopWalk` never passes the
  value on, so nothing drawn from it can print it. Hiding a text hides it in the
  runs before it too, and is not a change of what is checked.
- **A script's rule does not wait**, where an address's waits two minutes. Each
  run is a whole journey, and Checkout flow's failures are mostly single runs:
  held for two minutes its rule would not have fired once in the hour, beside a
  description that says it fires when a step fails.

## Down and Unhealthy both count, and are always told apart

Down is no answer. Unhealthy is an answer with a code the monitor does not
accept, or a script's failed step. An incident is an unbroken run of failed
checks of either kind, shown as Down when any of it was, and every total splits
the two ("1 incident, 21m unhealthy"). Production counts only Down, so a monitor
there can read 0.00% uptime beside "0 incidents".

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

With less than about 1,245px of room the table scrolls sideways with its first
column pinned, as the SLO list's is. That cell is painted the row's own colour
(`--mon-row`), so a new row state has to set that too.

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

A check records whether it passed and how long it took, not why it failed, and
the page says so. (A script does record the step and what the shop's call
answered.) When the address belongs to a service we trace, or a Browser app, it
offers that: the service on its Errors tab, its failing traces five minutes
either side of when the failure began, its errors. These are the alert rule
page's own builders, so they land on rows. For an address none of them names an
endpoint: a health address is not one of the service's.

**No figure may reach a screen that the check did not record.** The mock knows
which code an address answered with, and production's check does not keep it, so
it stays out of sight; a header's value does too, outside the form.
`monitors.test.js` and `model.test.js` check both. The same tests used to keep
response times off as well. They guarded what production records; now that a
check here records how long an answer took, a time may show, and the only code
that may is the one a script's failed step carries.

## The form

- A field says what is wrong once it has been left with something in it; Create
  says all of it and focuses the first. The line that appears would move the
  button being pressed out from under the pointer and lose the click, so it
  waits for the release (`useAfterPress`).
- Under the pattern it says which common codes are accepted. A check matches the
  whole code, so `20` matches nothing and is refused.
- The labels stand above the fields, as in the rule editor. The design drew them
  beside.
- What to check is one address or a browser script. Both halves are kept while
  the form is open, so trying the other loses nothing; only the chosen one is
  saved and has to be right.
- A script's first step opens the page, so it cannot be moved, removed or made
  into something else. A field named like a password's starts with its text
  hidden.
- At least one location has to stay. All eight chosen saves none by name.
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
`clone` are ours, and so are a script's `run` and `step`: the run open on its
page, by the second it ended, and the step whose picture shows. Neither is
written for the latest run as it opens, and both replace, so Back leaves the
page. Copy link takes them along. A run there is none of is taken out of the
address, and the panel says "The run this link names is not kept" over the
latest. `time`, a preset or a pair of times, is taken once on arrival and never
written. Everything else in a production link is read past and removed by one
replace.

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
12. Locations, response time per location and browser scripts, with their choice
    of one or five minutes, are not in production. They were left out for that
    reason and then built at the user's request (December 2026): do not present
    them as the product's. An address is still checked every 30 seconds.
13. Not built, because production has none of them: the code or error an address
    check received, a test button, export, targets, maintenance windows, roles.

## Known gaps

- A rule on a paused monitor reads Normal, not No data. Its series still exists,
  and emptying it would drop the firing it recorded. The pause message says the
  rule cannot fire until the monitor is resumed.
- The seeded failures are placed back from the moment the app loads. After a
  pause and a later reload the incident starts that much later, cut by a pause
  that has kept its own time. For the same reason a linked run of Checkout flow
  keeps its time and its place, but may pass where it had failed.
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
