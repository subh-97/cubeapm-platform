import { ROOT, changeOf, fnv1a } from '@/utils/flame'
import { CATEGORIES, categoryById, groupLabels } from '@/utils/frames'
import { BROWSER_COLORS, browserColor } from '@/utils/chartPalette'
import { FLAME_COLORS, FLAME_VIEWS, GROUP_BYS } from '@/utils/profilesUrl'

/**
 * How a flame graph is coloured and what it fades (docs/profiles/DESIGN.md D10,
 * D11). A colour here is an identity, a share or a direction and never a
 * severity: a function that uses a lot is not a function that is broken.
 *
 * A paint is { hue, amount }: a colour and how much of it is mixed into the
 * card, in percent (flame-graph.css).
 */

/** The `View` select: each word, and the categories it keeps at full strength. */
export const VIEW_OPTIONS = [
  { id: 'full', label: 'Full stack', keeps: null },
  { id: 'only-my-code', label: 'Only my code', keeps: ['app'] },
  { id: 'libraries', label: 'Libraries', keeps: ['framework', 'client', 'library', 'telemetry'] },
  { id: 'infrastructure', label: 'Infrastructure', keeps: ['runtime'] },
].filter(o => FLAME_VIEWS.includes(o.id))

/** The `Color by` select. */
export const COLOR_OPTIONS = [
  { id: 'library', label: 'Category' },
  { id: 'heatmap', label: 'Share of self time' },
  { id: 'function', label: 'Function name' },
].filter(o => FLAME_COLORS.includes(o.id))

const FILL = 56
// Everything's own frame, and what did not change: no kind and no direction.
const PLAIN = { hue: 'var(--text-muted)', amount: 24 }

const HEAT = [
  { from: 0, amount: 7, label: 'Under 5%' },
  { from: 0.05, amount: 20, label: '5%' },
  { from: 0.1, amount: 33, label: '10%' },
  { from: 0.15, amount: 46, label: '15%' },
  { from: 0.2, amount: 62, label: '20% or more of the profile in this frame itself' },
]
const heatOf = share => HEAT.findLast(h => share >= h.from) ?? HEAT[0]

/** Whether a view keeps a frame at full strength. The root belongs to every view. */
export function inView(view, node) {
  const { keeps } = VIEW_OPTIONS.find(o => o.id === view) ?? VIEW_OPTIONS[0]
  return !keeps || node.name === ROOT || keeps.includes(node.category)
}

/** A node → its paint, in one of the three colourings. `whole` is the profile's total. */
export function paintFor(color, whole) {
  return (node) => {
    if (color === 'heatmap') return { hue: 'var(--brand)', amount: heatOf(whole > 0 ? node.self / whole : 0).amount }
    if (node.name === ROOT) return PLAIN
    if (color === 'function') return { hue: browserColor(fnv1a(node.name) % BROWSER_COLORS.length), amount: FILL }
    return { hue: browserColor(categoryById(node.category)?.hue ?? 0), amount: FILL }
  }
}

/** The words under the graph for a colouring: `{ legend, legendNote }`. `present` is the categories in the tree. */
export function legendFor(color, present) {
  if (color === 'heatmap') return { legend: HEAT.map(({ label, amount }) => ({ label, hue: 'var(--brand)', amount })) }
  if (color === 'function') return { legend: [], legendNote: 'Each function keeps one color. The colors carry no meaning.' }
  return { legend: CATEGORIES.filter(c => present.has(c.id)).map(c => ({ label: c.label, hue: browserColor(c.hue), amount: FILL })) }
}

/* ---------- two profiles compared ---------- */

const MORE = browserColor(4)
const LESS = browserColor(2)
const strengthAmount = strength => Math.round(16 + 46 * strength)

/** A merged node → its paint: which way it went, and how much of the total that is. */
export function diffPaintFor(whole) {
  return (node) => {
    const { way, strength } = changeOf(node, whole)
    return way === 'same' ? PLAIN : { hue: way === 'more' ? MORE : LESS, amount: strengthAmount(strength) }
  }
}

export const DIFF_LEGEND = {
  legend: [
    { label: 'More than baseline', hue: MORE, amount: strengthAmount(0.8) },
    { label: 'Less than baseline', hue: LESS, amount: strengthAmount(0.8) },
    { label: 'Unchanged', ...PLAIN },
  ],
  legendNote: 'Stronger color, larger share of the total. Changes under 1% are drawn as unchanged.',
}

/* ---------- the search ---------- */

/** What one row of the profile is at a level of `group_by`: a function, or the class, file or package it is in. */
export const levelWord = (runtime, level) => (level === GROUP_BYS[0] ? 'Function' : groupLabels(runtime)[GROUP_BYS.indexOf(level)])


/**
 * What a function search finds in a tree: `{ error, names, matches }`, `names`
 * the functions it matched and `matches(node)` whether a frame is one of them.
 * All empty and never matching while nothing is searched.
 */
export function searchOf(pattern, functions) {
  if (!pattern || pattern.error) return { error: !!pattern?.error, names: null, matches: null }
  const names = new Set(functions.filter(f => pattern.test(f.name)).map(f => f.name))
  return { error: false, names, matches: node => names.has(node.name) }
}
