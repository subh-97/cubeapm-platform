/**
 * Colours for series IDENTITY — which thing this is, never how bad it is.
 *
 * Blues, purples and teals only: red, amber and green are reserved for
 * severity across the whole product, so a chart that spends them on series
 * identity makes every other severity signal ambiguous.
 */
export const CHART_PALETTE = [
  '#3B82F6', '#8B5CF6', '#14B8A6', '#F472B6',
  '#0EA5E9', '#A855F7', '#22D3EE', '#EC4899',
  '#6366F1', '#06B6D4', '#818CF8', '#F59E0B',
]

export function paletteColor(i) {
  return CHART_PALETTE[i % CHART_PALETTE.length]
}

// Opacity per pass through a palette, as two-digit hex alpha.
const CYCLE_ALPHA = ['', 'BB', '88', '66']

/**
 * Identity colour for slot `i` of a short palette of 6-digit hex colours.
 *
 * Past one full pass the hues come round again at lower opacity, the way
 * Explore's palette does, so a chart drawing more series than it has colours —
 * a fleet of hosts, a long list of endpoints — never gives two of them the
 * identical colour within the first few passes.
 */
export function cycledColor(palette, i) {
  const n = palette.length
  return palette[i % n] + CYCLE_ALPHA[Math.floor(i / n) % CYCLE_ALPHA.length]
}

// The APM service page's endpoint colours: the RED charts, and the External and
// DB tabs that list the same kind of thing. Moved here out of ServiceOverview
// when the Browser page's charts were built from the same component, unchanged,
// so an endpoint on the service page keeps the colour it has always had. It
// predates the rule at the top of this file (#34D399 is a green); bringing it
// into line would recolour every APM chart, which is a decision of its own
// rather than part of a move.
export const RED_EP_COLORS = ['#3B82F6', '#34D399', '#F472B6', '#A78BFA', '#06B6D4', '#6366F1']

// An endpoint's line colour: the seventh endpoint is visibly not the first
// (see cycledColor), and it is never `undefined`, which is what indexing the
// six colours directly gave the RED charts once more than six could draw.
export const epColor = i => cycledColor(RED_EP_COLORS, i)

/**
 * The Browser (RUM) page's series colours: one palette for every chart on it,
 * so a route or an ajax endpoint is the same colour on every tab.
 *
 * Narrower than RED_EP_COLORS on purpose. The Web Vitals charts draw their
 * lines over good / needs-improvement / poor bands painted in the status hues,
 * and a green line over the green band — or an amber one across the amber
 * band — vanishes into it and reads as a rating it is not. So there is no
 * green, amber, red or pink here at all: blues, indigos, violets and cyans
 * only, the part of the wheel no status colour lives in.
 *
 * Eight hues from a quarter of the wheel cannot all differ by hue, so the
 * order alternates light and dark as much as hue, and every neighbouring pair
 * was checked with a colour-vision simulation (protan and deutan) as well as
 * for plain legibility. Neighbours matter most because colour is keyed on a
 * row's place in the data's own order, so rows 0 and 1 are the pair most
 * often drawn together. Every hue holds at least 3:1 against both the dark and
 * the light card, because the hex is fixed: cycledColor appends an alpha, so a
 * theme-switching CSS variable is not an option here.
 *
 *   blue · deep purple · cyan · deep blue · light purple · indigo · sky · violet
 *
 * Then six more, so the longest list the page draws (the storefront's
 * fourteen routes) never comes round to a second pass. A second pass is the
 * first hue again at 73% opacity, and over the card that lands within a
 * hair of a DIFFERENT first-pass colour (a faded blue reads as the deep
 * blue), so two of fourteen lines were one colour to the eye. These six were
 * picked from the same band, under the same 3:1 rule, for the largest least
 * difference from every colour before them (OKLab), and that least difference
 * is the original eight's own:
 *
 *   slate teal · vivid purple · soft blue · mauve · bright blue · muted indigo
 */
export const BROWSER_COLORS = [
  '#3B82F6', '#8936CD', '#1AA0B9', '#0465AF',
  '#AF61F8', '#5443DB', '#0983B5', '#7960FB',
  '#2D6D76', '#B51DED', '#728DCA', '#B67ACD',
  '#105EF9', '#6E6BC7',
]

export const browserColor = i => cycledColor(BROWSER_COLORS, i)

/**
 * The Infrastructure page's per-entity colours: a host or a node, one line
 * each, on the fleet charts. The Browser palette, for the same two reasons it
 * exists: a fleet is a long list (64 hosts), and none of its lines may wear a
 * status hue — Infra paints severity on the same screen, in the hosts table's
 * status dots. The colour is keyed on a host's place in the data's own order,
 * so it is the same host on the CPU, memory and disk charts.
 */
export const infraColor = i => cycledColor(BROWSER_COLORS, i)

/**
 * Series identity for a resource and the ceilings configured around it: the
 * Runtime tab's heap, eden and buffer charts, and Infra's CPU and memory
 * allocation. Moved here out of ServiceOverview (RT_COLORS) unchanged.
 *
 * Several charts draw some combination of a limit, a committed (or requested)
 * and a used line, and they have to agree about which colour is which. A
 * reader who learns "blue is what is actually held" on one chart must not have
 * to relearn it on the next, so the colour is keyed on the series' ROLE rather
 * than on the chart it happens to sit in. `alt` is the second reading of a
 * chart that has two (unloaded classes, transmit beside receive).
 *
 * Blues, teals, purples and pinks only. Red, amber and green mean severity
 * everywhere else on this platform, and "which series is this" is not a
 * severity.
 */
export const RESOURCE_COLORS = {
  used: '#3B82F6',
  committed: '#06B6D4',
  limit: '#A78BFA',
  alt: '#F472B6',
}

/**
 * A stable colour per name within one list.
 *
 * Keyed on position in the caller's list rather than on a hash of the name, so
 * the first service in a trace is always the first palette colour — a trace
 * reads the same way every time, and two adjacent services never collide.
 */
export function colorForName(name, names) {
  const i = names.indexOf(name)
  return paletteColor(i === -1 ? 0 : i)
}

/**
 * PostgreSQL wait types (docs/query-insights/DESIGN.md D13): one colour per
 * type, the same on every chart, so CPU reads as CPU on the instance's load
 * and on one query's. Series identity only: none of them is a status hue (the
 * production chart drew IPC red, R4). A wait type this list does not name, and
 * every other slice (query, database, user…), takes `sliceColor` instead.
 */
export const WAIT_COLORS = {
  Lock: '#8B5CF6',
  CPU: '#3B82F6',
  IO: '#14B8A6',
  IPC: '#F472B6',
  LWLock: '#06B6D4',
  Client: '#818CF8',
}

/** A slice's layer colour: its wait type's, or its place in the infra palette. */
export function sliceColor(key, i) {
  const type = String(key).split(':')[0]
  return WAIT_COLORS[type] ?? infraColor(i)
}
