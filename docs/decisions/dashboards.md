# The Dashboards module

Four pages under production's paths: the list at `/dashboards` (sidebar →
Dashboard), a dashboard at `/dashboards/:id`, and the builder at
`/dashboards/new` and `/dashboards/:id/edit`. The builder's panel editor is
`?panel=new&type=<type>` or `?panel=<id>` on the builder's URL. All three
pages load apart from the main bundle, as the Alerts pages do.

The reference is the production study,
`docs/dashboards/reference/Dashboards_Production_Study.pdf` (HTML source and
screenshots beside it): every screen, option and default, the grid's props,
the saved schema, and the defects D1–D16 this build fixes. What follows is
what is worth not re-deriving.

## Production's shape, kept

- **Saved schema.** A dashboard is `{ id, title, config, permissions,
  variables, panels }` — production's, less its `config.group` (see "No
  groups" below); a panel `{ id, type, title, layout:
  { x, y, w, h }, config }`; a query `{ title, unit, datasource, query, model,
  thresholds?, mappings?, hidden? }`. Type keys are production's:
  `linechart, scorecard, table, logs, markdown, bar_horizontal, pie, treemap`.
  A backend swap is a change to `utils/dashboards/store.js`, not the pages.
- **The grid** is react-grid-layout with production's props
  (`utils/dashboards/model.js` `GRID`): 12 columns, 32px rows, 8px gaps,
  vertical compaction, drag by the header, resize from the bottom-right only,
  locked in view mode. Panel height is `32·h + 8·(h−1)`.
- **Queries run through Explore's engine.** A panel's queries go through
  `utils/explore/api.js` (the mock PromQL / LogsQL backend), the same path
  Explore and the alert editor use, so a panel, an Explore chart and an alert
  preview of one query agree. The panel editor embeds Explore's
  `MetricsEditor` (Quick / Advanced / Code) and `LogsEditor` (Builder / Code),
  as the alert editor does. Line charts draw with `ExploreChart` and
  `ExploreLegend`. Mobile is listed and disabled: it is not queryable here.
- **Logs Table** reads records, not stats: `queryRecords` (added to
  `api.js`, with `filterRows` in the LogsQL engine) returns the newest
  matches. Its eight toggles are production's.

## Where this build parts from production

Each is a defect in the study (Dn) or a CLAUDE.md rule.

- **Never empty** (rule 5, D1): three seeded dashboards
  (`data/dashboards.js`), and every new query opens on something that draws.
- **No groups** — the user's call (1 Dec 2026). Production files every
  dashboard under a group: a Group field when saving, and a list of folds,
  one per group with its count (study §2, §17). Here a dashboard has no group
  and the list is every dashboard in one list, A–Z (`sortDashboards`), searched
  by title (`searchDashboards`), drawn twenty rows at a time. The search is
  Home's services search, the shared `TableSearch`, with one field,
  `dashboard:` (the title; a plain word reads it too), filling the bar up to
  New dashboard — the user's call (2 Dec 2026; a plain text box until then). A group saved
  before this is dropped the next time that dashboard is saved
  (`store.js`).
- **Saving opens the dashboard** (D2), not the list.
- **Add Column selects what it adds** (D3). (Add Secondary did too, until a
  scorecard became one value.)
- **One panel header** (D7): left title, Expand on every type but Markdown,
  then ⋮. In edit mode a grip marks the header as the drag handle, and its
  buttons sit in `.dbp-nodrag` so pressing one never starts a drag.
- **Severities, not hex** (rule 1): a threshold or mapping names
  critical / warning / healthy / info, resolved through `statusColor`. On a
  scorecard it colours nothing since 2 Dec (below); its words are the
  figure's hover text.
- **Chart palette only** (rule 2, D11): pie slices, tiles and lines use
  Explore's palette (no red / amber / green); only a bar can take a severity,
  from its thresholds.
- **A scorecard is a variant of the Service page's KPI card** — the user's
  call (2 Dec 2026). Its figure is every scorecard's (`ScoreFigure`, the KPI
  card's): the app's sans, weight 600, always in primary text, with a grey
  unit in the KPI card's proportion (13 : 30). Where the KPI card is a fixed
  30px, a dashboard scorecard's figure follows its card in both directions
  (D15), as it did before and again since that day at the user's request:
  the smaller of 20.2cqw and 93.6cqh (1.8× production's share), never under
  36px, never taller than the body (`100cqh − 14px`), so resizing a
  scorecard in the builder grows or shrinks its number — 49px on a default
  3×4 card, 100px on a 6×8, 36px on a 2×3. So a threshold or mapping no
  longer colours the figure, as the KPI card's severity never colours its
  number; the severity is in the figure's hover text ("Critical, by this
  panel's thresholds or mappings"), and a mapping's text still replaces the
  number. **One value only** — the user's call, the same day: production's
  Secondary (a smaller second figure, from a second query) is gone; a
  scorecard is a one-query type, its editor has no Add Secondary, and one
  saved with two queries shows and keeps its first. When a figure is too long
  for its card — a long latency on a two-column card — `ScorecardPanel`
  measures it and shrinks it to fit (`--fit`), down to 12px. The Expand
  modal follows the same rule. *Before:* the figure was JetBrains Mono,
  coloured by its thresholds; for a few hours on 2 Dec it was a fixed 30px,
  like the KPI card's, until the user had the card-relative size back.
- **No change line on a scorecard** — the user's call (1 Dec 2026), and a
  deliberate exception to CLAUDE.md rule 6. Production has an optional
  Change toggle (study §8, D13); this build first had the chip on by default
  ("↓2.8% vs the hour before", coloured by whether a rise is bad), then took
  it out entirely: the chip, its editor controls ("Change vs previous window",
  "A rise is"), and the second query each scorecard ran over the window
  before. A scorecard is its figures alone; its thresholds still colour it.
  If comparison context comes back, it should be argued for afresh, not
  restored from history.
- **New panels take the first free slot** (D14); production drops them full
  width under the first row and pushes everything down.
- **Variables reach queries** (D12): `{{name}}` in a query, or one click in
  the panel editor adds the variable as a filter. The selection lives in the
  URL (`?var-service=…`, `utils/dashboards/url.js`), so a link opens on the
  same view. Several values turn `label="{{x}}"` into `label=~"a|b"`; a
  multi-value variable with nothing picked matches everything.
- **Drawers close three ways** (D5): ✕, Escape, Done — never on an outside
  click, which loses half-typed rows.
- **The builder survives a reload** (D16): the unsaved dashboard is kept in
  sessionStorage per route, and leaving with changes asks first
  (`leaveGuard`).
- **Markdown is styled and safe** (D8): rendered as React elements by
  `components/dashboards/markdown.jsx`, never as HTML; unsafe links are text.
  Its title heads its text: 1.4 times the text's size and 18px at least
  (18.2px over the seed's 13px), where every other panel's title is 12.5px
  (the user's call, 2026-12-22).
- **TreeMap labels truncate** and hide on small tiles (D9).
- **Labelled actions** (rule 4, D10): Edit, Clone and Delete on the dashboard
  are text buttons; every icon button has an aria-label.
- **Create Alert carries the thresholds**: the panel's warning and critical
  thresholds become the rule's tiers (latency converted to ms), with the
  variables resolved, the same convention as every other Create Alert.
- **Deletes can be undone**, from the list and the dashboard, and a removed
  panel in the builder.

## The builder's layout and arranging

- **Nothing in a page shrinks.** The pages are flex columns that scroll
  themselves, and flex items shrink by default. The grid's panels are
  absolutely positioned, so the browser saw a grid with no content to keep
  and squeezed it (512px asked, 132px drawn): whatever followed it — the
  palette, then — slid up under the panels. `.dbd-page > *` and
  `.dbd-list > *` have `flex-shrink: 0`; keep it on anything added there.
- **Name, Save and the toolbar are pinned together** at the top of the
  builder: title, Cancel, Save; then the add-panel tray, Variables and
  Access. Production keeps the name and Save at the very bottom, under its
  palette and permissions. Permissions moved into the Access drawer
  (`AccessDrawer.jsx`): set once, they no longer sit in the canvas.
- **Adding a panel.** The tray (`PanelTray` in `PanelPalette.jsx`) holds the
  eight types as small chips, each a button and a drag source. Click: the
  panel editor opens and the panel goes in the first free space. Drag it onto
  the grid (react-grid-layout's `isDroppable`): a dashed placeholder of the
  type's size, labelled "Drop to add …", shows where it will land, and the
  editor opens for a panel there (`?panel=new&type=…&x=&y=`). The grid's layout
  at the moment of the drop — including any panel it nudged down to make room
  — is kept until the panel is added, so the result is what the placeholder
  showed; cancelling the editor drops it. An empty dashboard shows the eight
  types as large tiles instead.
- **Room to drop at the bottom:** in edit mode the grid has 120px of
  `content-box` padding under the last row, since the grid can only receive a
  drop over itself.
- **While anything moves** (drag, resize, drop) the 12 columns show as tinted
  stripes behind the panels, and a panel being resized says its size as it
  changes ("6 of 12 columns · 8 rows"). The resize corner is restyled: the
  library's dark corner vanished on the dark card.
- **Arranging from the keyboard.** In edit mode a panel's grip is a button:
  arrows move it a column left or right, or past the panel above or below
  (vertical compaction would undo a one-row move into empty space, so a
  vertical move is a swap); Shift+arrows resize it within the grid and the
  type's minimum. Each step is announced ("…4 of 12 columns wide and 4 rows
  tall, at column 2, row 14"). `utils/dashboards/layout.js`.
- **What is saved is what is drawn.** Everything the builder changes itself —
  add, drop, clone, remove, nudge — goes through react-grid-layout's own
  `compact` (and `moveElement` for a drop), so the stored layout and the
  drawn one never differ.

## Pieces

- `utils/dashboards/model.js` — types and sizes, placement, variables,
  colours, list order and search, panel defaults and validation.
- `utils/dashboards/store.js` + `hooks/useDashboards.js` — seed plus the
  viewer's edits, persisted like the Alerts store; ids never reused.
- `components/dashboards/usePanelData.js` — a panel's queries over the
  window.
- `components/dashboards/panelSeries.js` — naming across queries, table rows,
  scorecard readings, CSV.
- `components/dashboards/PanelCard.jsx` — header, menu, Expand, body; the
  panel renderers are in `panels/`.
- `components/dashboards/PanelEditor.jsx` — the panel editor.
- `components/dashboards/DashboardGrid.jsx` — the grid, its drop target,
  guides and resize readout; `utils/dashboards/layout.js` — compaction,
  keyboard moves, placing a dropped panel.
- `pages/DashboardsView.jsx`, `DashboardView.jsx`, `DashboardEditorView.jsx`.

## Not built

Legend Links (a legend row linking into a service page), Compare on a panel,
Range mappings' text templating (`{[label]}`), real teams and users behind
Custom permissions (a stand-in list), and the Mobile data source.
