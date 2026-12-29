# Session Replay

What a visitor of the shop did, played back: Browser → Session Replay,
`/browser?service=cubedemo-web&tab=session-replay`. It answers, in this order:
what happened to this person, which call failed them, and why it failed. The same
tab counts the sessions by how far they got (Journey), and says what each
recording left out (Privacy).

**What is production's and what is ours.** The tab, its list, the player, the
event labels, the attributes and the agent's settings follow production's. The
**Journey**, the **Privacy** tab, the **trace beside the player** and the privacy
and storage settings are this app's own and are not in the product.

What follows is what is worth not re-deriving.

## A session is named after a trace

Every browser span already carried a `session.id`. It is now an id that can be
read back (`data/browser.js`, `sessionOf` and `browserSessionAt`), in the scheme
of the trace ids under salts of its own: a session keeps exactly one trace, and
the two ids give each other. So:

- a session's address opens after a reload, at any range, with nothing stored;
- a trace opened cold from the Traces tab finds its recording, and a recording
  its trace;
- the rest of the visit (pages, clicks, how paying went) is worked out from the
  id alone, by `replayScripts.js` for a row and `replayFilm.js` for the film. A
  row and its recording cannot disagree, since both read one plan.

One trace a session is also what lets the address say `trace=1` and no more.

## How many, and which

`data/replays.js` generates the recordings by the minute, not by the window, so
the last hour's sessions are the same ones at every range. Their number is Page
Views' own over the pages a session has, times the agent's rates: 10% from start
to finish, and 20% of the rest that have an error, from that error on. Sessions
with errors are therefore recorded nearly three times as often, and a share of
the recordings is not a share of the shoppers.

The outage reaches them as failed payments, as many as Ajax Calls says fail in
that minute. The scripts are dealt evenly rather than drawn, because an hour's
230 or so checkouts are few enough for chance to hide the outage.

`cubedemo-admin` is not recorded. Its tab says so and opens Agent Configuration.
Settings saved there change what the tab says about itself, not the recordings
already listed: they would apply to new sessions, and the data has none.

## The page says what the events say

The film is one account of the visit, and these are the places where two of them
met and disagreed:

- **A lost call shows on the page it was made from**, from the millisecond its
  event is at. A search that failed lists nothing: "Search is not working right
  now. Try again.", over the popular products, which can still be opened. One
  that had not answered yet says Searching until then. The orders pages keep what
  they had and say they could not be refreshed. The checkout's own background
  calls change nothing on it, and neither does the one an order confirmation
  makes.
- **A search is named without its words.** The Browser data has four of
  production's search endpoints (`/v1/search/happiness`), whatever was typed, so
  here the call is `GET search.cubedemo.com/v1/search` (`callTitle`), in the
  events, the trace's sentence and its spans. The trace page keeps the full one.
- **A product's page is of the code in its address**, which is any
  `SKU-` and five digits. `productForSku` gives each a product, and the page
  before lists that product, among "You might also like" when it is about
  something else, since it is what is pressed next.
- **Your orders** has the order just paid for on top, as Placed, and in the row
  that is pressed the order the kept trace is of. Neither is one of the four that
  are worked out from the customer.
- The shop's own `usr_` id is in its addresses only. The person is the `cus_` id
  the player is headed with.

## The list

Production's columns, search and two switches. Only Started, Length and Errors
sort: a week is about 150,000 rows, and everything else on a row is worked out
when it is drawn. The address keeps the column and the direction (`sort`, `dir`),
so a reload finds the list as it stood, and Previous and Next walk it in that
order (`rowsInOrder`).

**A session closed goes back to its row.** The player takes the list's place, so
the list would open at its top with twenty rows. Its history entry keeps the
session it was left for (`brwWatched`, as the Traces tab keeps its own place), and
the link back hands over the one just watched, which Previous and Next may have
changed. That row is drawn, marked, brought into view, and its link has focus. A
search, a filter or a sort makes another list and drops it. A row more than a
thousand down is not looked for, since every row above it would have to be drawn.

`SessionRows` is the table alone, and the Journey draws the sessions of a step
with it.

## The player is a screen, not a drawer

Production opens a near full-screen drawer over the list. Ours takes the list's
place and has an address (`session`), so Back closes it, a link opens it, and
Previous and Next are entries of their own. It fills the height that is left
under the tabs: the page, its controls and the events are on screen together at
1187 × 885 and at 1386 × 780. It is held to 460px at the least, and scrolls below
that.

**The clock is outside React** (`playback.js`). A playing session moves sixty
times a second, and what follows it (the picture, the clock, the slider, the
marked event) reads one fact each through `usePlayback`. The page around them
does not render while it plays.

**The address is written when the player comes to rest**: on a pause, a seek and
the end, in whole seconds (`at`), replacing the entry. A run of seeks is one
write. An event is gone to at the first whole second by which the page has
answered it (`secondAfter`: a click opens the next page in 260 ms, and whatever
else it does shows sooner), so that the address can hold the moment and the page
already shows what it did. Several events can share that second, and the one
pressed stays the marked one.

The pictures of the failed payment are at `at=134`. How long that payment took
moves with the clock by up to a fifth of a second, so the script keeps its answer
about half a second before that second at any time of day (`PAY_AT`).

**With `at` it opens paused**, and so it does with `trace=1` or for somebody who
asked for less motion. Otherwise it starts by itself, up to five seconds before
the first failure. Back from a trace therefore lands on the same moment, still.

A session keeps its own clock (the player's body is keyed by the session), but
the side tab, the speed and Skip inactive are carried on: somebody going through
sessions reads the same thing in each.

**Keys**: Space plays and pauses when focus is on no control. Up and Down are the
session above and below in the list, as in production, except in the events list,
on a control that has Up and Down of its own (a strip of tabs has not), and in
full screen. Left and Right move the timeline by five seconds, Page Up and Down by
thirty. Escape closes the trace, then the session.

A session opened from its link, or by Up or Down, takes focus itself: the link is
gone, and the tab above, where Browser otherwise puts focus, would answer Space.
A body asks for that with `data-takes-focus`, and so does the row a list returns
to.

**Colours**: marks on the timeline are severity, through the status tokens: red
for a JS error and a failed call, amber for a slow call and a rage click. The
page being played has the shop's own colours in both themes, as a recording
would.

## The trace beside it

A call whose trace was kept has View trace. The panel takes the place of the
events, with the player still beside it: the sentence first ("payment-service
failed after 1.3 s: could not get a Redis connection."), then how long the
browser waited, then the traces drawer's own `Waterfall` on two lines a span, and
under it the span at fault with its exception. A bar here is a thin lane under its
span's text, not the ground behind it: this narrow, it would end in the middle of
a duration. `--tw-from` and `--tw-to` say where the lane is, and the other
waterfalls set neither. `traceStory.js` writes the
sentence from the trace's spans, and says "answered 404" or "most of the wait
was" for the calls that did not fail inside.

The two times differ and both are meant: the browser's is its wait, the
service's its own share of it.

For the panel to have something to say, a payment that failed for want of a Redis
connection is now followed inside payment-service (`poolFailureSpans`): the
controller, the statement that still answered, and the lookup that gave up, as
the Errors page's traces of the same failure draw it. Those traces have five
spans instead of two wherever they are shown, Browser's Traces tab and the trace
page included.

Every other call says on hover why it has no trace.

**Watch replay**, beside Check Logs on a browser trace, is the way back: the
session at that trace's second. It is not there for a session nobody recorded.
It loads apart from the trace page, which is in the main bundle.

## The Journey and Privacy

The Journey counts the list's own rows (`replayJourney.js`), so a figure is the
length of the list it opens. A session stands at the furthest step it reached and
at every one before it, so "left here" and "went on" add up. Its previous period
is counted the same way, and left out where the retention cuts it off.

Privacy reads the film: what is hidden there is what the page draws as hidden,
with the second it happened. The shop's search box is not masked, and its words
are in the events. Where recordings are kept and for how long is
`replayConfig.js`, which Agent Configuration shows too.

### What the Journey calls news

The news is the step that got worse, not the one that loses most. Shoppers
always leave most at Product, about 41%, and Checkout loses the least even in the
outage: about 12%, against 5 to 7% the hour before. So the page opens on the step
whose share is at least a quarter above the previous period's and at least five
sessions more than that share would have lost (`storyOf`), and gives the reason
from the same rows: "Of the 24 who left there, 16 saw a payment fail."

From fifteen minutes to an hour the notice is there at any time of day. Wider
ranges dilute the rise. At three and at six hours it passes at some times of day
and not at others, as the traffic around it changes. From twelve up there is no
notice, and a line says where most leave instead.

At five minutes the notice misleads. A session still going is not listed, so the
newest minutes hold mostly short visits, and Visit often reads as worse than the
five minutes before, which are complete.

- **No severity on a bar.** A drop-off has no scale in `status.js`, and 41% at
  Product is not bad news. What is judged is the share of sessions at the step
  that saw a payment fail (or, with none, an error) by `statusForErrorRate`. It
  colours the notice's icon and one dot.
- **Shares are of recordings, and are not re-weighted**: a weighted figure would
  not be the number of rows under it. The ⓘ says that sessions with errors are
  recorded more often.
- **With an error** counts errors on that step's own page, not anywhere in the
  session. Paid is not in the table, since nobody leaves by paying; picked on the
  funnel, it lists the sessions that paid.
- With no `step` in the address the one with news is shown and the address is
  left alone. Picking one, on the funnel or in the table, writes it with replace.

### Agent Configuration

The three rates and Logs with its level are production's, with its help text. The
line that puts the rates together is ours, because each is a share of what the
one before leaves.

- **A save is for new sessions**, and the form and the Privacy tab both say so.
  The Privacy tab goes on showing what its own session was recorded under.
- What is saved is App state, by app, as path patterns and source maps are, and is
  gone after a reload. What is changed and not saved is asked about before the
  tab or the drawer is left (`isChanged`; the drawer is App's), as every other
  form with a Save asks.
- The number boxes are text fields: `type="number"` hands over nothing for a
  value it cannot read, and the form has to say what is wrong with it.

## Where to look

| | |
|---|---|
| Address | `utils/browserUrl.js`: `session`, `at`, `trace`, `replay`, `step`, `q`, `filter`, `sort`, `dir` |
| Data | `data/replays.js` (which sessions), `replayScripts.js` (what one is), `replayFilm.js` (played out), `replayJourney.js`, `replayConfig.js` |
| Pages | `components/browser/replay/`; the shop is `components/shared/shop/` |
