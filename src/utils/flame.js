import { categoryOf, groupName } from '@/utils/frames'

/**
 * The maths of a flame graph: trees in, trees and boxes out, nothing drawn
 * (docs/profiles/DESIGN.md 5.1, Appendix B). What a value measures and how it
 * is printed is the caller's.
 *
 * A node is { name, value, self, children }: `value` is what was measured in
 * the function and everything it called, `self` in the function alone, and
 * value = self + the children's values at every node. Children come largest
 * first, then by name, so the same profile is always drawn the same way.
 * Every function here returns new nodes and leaves its input as it was.
 */

/** The name of the frame everything hangs from. No runtime has a frame called this. */
export const ROOT = 'all'

const byValue = (a, b) => b.value - a.value || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/* ---------- naming a frame ---------- */

/** FNV-1a, 32 bits, carried on from `state` when there is one. */
export function fnv1a(text, state = 0x811c9dc5) {
  let h = state
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

// A frame's address is the hash of the names from the root to it, a line feed
// between them. The hash goes on from the parent's, so a whole tree is
// addressed in one walk. The root itself has none: '' is "not zoomed".
const addressIn = (parent, name) => (parent == null ? fnv1a(name) : fnv1a(`\n${name}`, parent))
const spell = address => (address == null ? '' : address.toString(16).padStart(8, '0'))

/** The address of the frame at the end of these names, root left out. */
export const frameId = names => spell(names.reduce((h, name) => addressIn(h, name), null))

/** Every node with its address and its parents, root first, parents before children. */
export function* framesOf(tree) {
  const stack = [{ node: tree, address: null, path: [] }]
  while (stack.length) {
    const { node, address, path } = stack.pop()
    yield { node, id: spell(address), path }
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i]
      stack.push({ node: child, address: addressIn(address, child.name), path: [...path, node] })
    }
  }
}

/** The frame with this address, as { node, id, path }, or null. */
export function findFrame(tree, id) {
  if (!id) return null
  for (const frame of framesOf(tree)) if (frame.id === id) return frame
  return null
}

/** The address of the widest frame of a function: '' when it is not in the tree. */
export function widestFrame(tree, name) {
  let best = null
  for (const frame of framesOf(tree)) {
    if (frame.node.name === name && (!best || frame.node.value > best.node.value)) best = frame
  }
  return best?.id ?? ''
}

/* ---------- trees out of stacks and trees ---------- */

/** `[{ path: [name, …], value }]` merged by name into one tree. */
export function treeOf(stacks) {
  const root = { name: ROOT, value: 0, self: 0, children: new Map() }
  for (const { path, value } of stacks) {
    if (!(value > 0)) continue
    let node = root
    node.value += value
    for (const name of path) {
      if (!node.children.has(name)) node.children.set(name, { name, value: 0, self: 0, children: new Map() })
      node = node.children.get(name)
      node.value += value
    }
    node.self += value
  }
  const finish = n => ({ ...n, children: [...n.children.values()].map(finish).sort(byValue) })
  return finish(root)
}

// Several nodes as one of the given name: their values added, children merged.
function joined(name, nodes) {
  const kids = new Map()
  for (const n of nodes) for (const c of n.children) kids.set(c.name, [...(kids.get(c.name) ?? []), c])
  return {
    name,
    ...(nodes[0]?.category ? { category: nodes[0].category } : null),
    value: nodes.reduce((s, n) => s + n.value, 0),
    self: nodes.reduce((s, n) => s + n.self, 0),
    children: [...kids].map(([kid, list]) => joined(kid, list)).sort(byValue),
  }
}

/**
 * The tree at a level of `group_by`, each node with its `category`. Frames of
 * one class that call each other become one frame, and so do siblings of one
 * class; the total stays what it was. At 'method' only the categories are new.
 */
export function groupTree(tree, level, runtime) {
  const walk = (node, name) => {
    const own = []
    const others = []
    for (const child of node.children) {
      const called = groupName(child.name, level, runtime)
      if (level !== 'method' && called === name) own.push(walk(child, called))
      else others.push({ ...walk(child, called), name: called, category: categoryOf(child.name, runtime) })
    }
    const kids = joined(name, [{ value: 0, self: 0, children: [...others, ...own.flatMap(o => o.children)] }]).children
    return { name, value: node.value, self: node.self + own.reduce((s, o) => s + o.self, 0), children: kids }
  }
  return walk(tree, tree.name)
}

/* ---------- by function ---------- */

// Every function of a tree by name, in the order a walk down it meets them.
function tallyOf(tree) {
  const byName = new Map()
  const walk = (node, above, depth) => {
    const e = byName.get(node.name) ?? { name: node.name, self: 0, total: 0, depth, category: node.category }
    e.self += node.self
    if (!above.has(node.name)) e.total += node.value
    e.depth = Math.min(e.depth, depth)
    byName.set(node.name, e)
    const next = new Set(above).add(node.name)
    for (const c of node.children) walk(c, next, depth + 1)
  }
  for (const c of tree.children) walk(c, new Set(), 1)
  return byName
}

/**
 * Every function of a tree: `[{ name, self, total, depth, category? }]`,
 * largest self first. A function that calls itself is counted once per stack,
 * so no total is larger than the profile. `depth` is the nearest it comes to
 * the thread's start.
 */
export const functionsOf = tree => [...tallyOf(tree).values()]
  .sort((a, b) => b.self - a.self || b.total - a.total || (a.name < b.name ? -1 : 1))

// Where a function stands in a tree, not counting the places inside itself.
function outermost(tree, name) {
  const found = []
  const walk = (node, path) => {
    if (node.name === name) { found.push({ node, path }); return }
    for (const c of node.children) walk(c, [...path, node])
  }
  for (const c of tree.children) walk(c, [])
  return found
}

/** What a function calls, over every place it is called from, or null. */
export function calleesOf(tree, name) {
  const found = outermost(tree, name)
  return found.length ? joined(name, found.map(f => f.node)) : null
}

/**
 * Who calls a function: the same kind of tree turned round, a frame's children
 * being its callers, or null. Its root is as wide as calleesOf's, and a frame's
 * `self` is what came in from a thread that started there.
 */
export function callersOf(tree, name) {
  const found = outermost(tree, name)
  if (!found.length) return null
  const categories = new Map(found.flatMap(({ node, path }) => [node, ...path]).map(n => [n.name, n.category]))
  const merged = treeOf(found.map(({ node, path }) => ({ path: path.map(n => n.name).reverse(), value: node.value })))
  const named = n => ({ ...n, category: categories.get(n.name), children: n.children.map(named) })
  return { ...named(merged), name, category: categories.get(name) }
}

/* ---------- two profiles ---------- */

/**
 * Two trees laid over each other. A node is { name, category, baseline, head,
 * baselineSelf, headSelf, value, self, children }; `value` is its width, the
 * larger of the two selfs plus its children, so no frame is wider than the one
 * it stands on (R36). `per` divides each side by the requests it served.
 */
export function mergeTrees(baseline, head, per = { baseline: 1, head: 1 }) {
  const walk = (b, h) => {
    const names = new Set([...(b?.children ?? []), ...(h?.children ?? [])].map(c => c.name))
    const find = (side, name) => side?.children.find(c => c.name === name)
    const children = [...names].map(name => walk(find(b, name), find(h, name))).sort(byValue)
    const baselineSelf = (b?.self ?? 0) / per.baseline
    const headSelf = (h?.self ?? 0) / per.head
    const self = Math.max(baselineSelf, headSelf)
    return {
      name: (h ?? b).name,
      category: (h ?? b).category,
      baseline: (b?.value ?? 0) / per.baseline,
      head: (h?.value ?? 0) / per.head,
      baselineSelf,
      headSelf,
      value: self + children.reduce((s, c) => s + c.value, 0),
      self,
      children,
    }
  }
  return walk(baseline, head)
}

// Two quiet captures of one service differ by two or three percent. Less than
// a hundredth of the profile, or a twentieth of the frame, is that and not news.
const NOISE_OF_PROFILE = 0.01
const NOISE_OF_FRAME = 0.05
// The share of the profile a change has to be to be drawn at full strength: a
// fixed scale, so the largest of several small changes stays faint (R38).
const FULL_STRENGTH = 0.2

/**
 * Which way a merged frame went: `{ way: 'more' | 'less' | 'same', by,
 * strength }`. `whole` is the larger of the two profiles.
 */
export function changeOf({ baseline, head }, whole) {
  const by = head - baseline
  const size = Math.abs(by)
  if (!(size > 0) || size < NOISE_OF_PROFILE * whole || size < NOISE_OF_FRAME * Math.max(baseline, head)) {
    return { way: 'same', by, strength: 0 }
  }
  return { way: by > 0 ? 'more' : 'less', by, strength: Math.min(1, size / whole / FULL_STRENGTH) }
}

/** Every function of a merged tree by its own self: `[{ name, baseline, head, by, category }]`, largest change first. */
export function functionChanges(merged) {
  const byName = new Map()
  for (const { node, id } of framesOf(merged)) {
    if (!id) continue
    const e = byName.get(node.name) ?? { name: node.name, category: node.category, baseline: 0, head: 0 }
    e.baseline += node.baselineSelf
    e.head += node.headSelf
    byName.set(node.name, e)
  }
  return [...byName.values()].map(e => ({ ...e, by: e.head - e.baseline }))
    .filter(e => e.baseline > 0 || e.head > 0)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by) || (a.name < b.name ? -1 : 1))
}

// biggestMove's thresholds. The moves of a quiet service stay well under them.
const MOVED_POINTS = 8
const MOVED_OF_PROFILE = 0.08
const CARRIES = 0.6
const STANDS_OUT = 0.7

/**
 * The function that says where the difference between two profiles went, as
 * `{ name, now, was, nowPct, wasPct }`, or null when nothing stands out from the
 * noise. The runtime and the framework are never the answer: they carry
 * whatever the code above them does.
 */
export function biggestMove(now, before, runtime) {
  if (!(now?.value > 0) || !(before?.value > 0)) return null
  const a = tallyOf(now)
  const b = tallyOf(before)
  const rows = [...new Set([...a.keys(), ...b.keys()])]
    .filter(name => !['runtime', 'framework'].includes(categoryOf(name, runtime)))
    .map((name) => {
      const total = a.get(name)?.total ?? 0
      const was = b.get(name)?.total ?? 0
      const nowPct = (total / now.value) * 100
      const wasPct = (was / before.value) * 100
      return { name, now: total, was, nowPct, wasPct, by: total - was, points: nowPct - wasPct, depth: (a.get(name) ?? b.get(name)).depth }
    })
    .filter(r => Math.abs(r.points) >= MOVED_POINTS && Math.sign(r.points) === Math.sign(r.by))
  const most = (list, key) => Math.max(0, ...list.map(r => Math.abs(r[key])))
  if (!rows.length || most(rows, 'by') < MOVED_OF_PROFILE * Math.max(now.value, before.value)) return null
  // What carries the change and stands out by it: a controller around it grew
  // by as much, and barely moved in share.
  const carry = rows.filter(r => Math.abs(r.by) >= CARRIES * most(rows, 'by'))
  const near = carry.filter(r => Math.abs(r.points) >= STANDS_OUT * most(carry, 'points'))
  // One call path explains it equally all the way down, so this is its narrow
  // end: whose share moved most, and of equals the nearest to the thread's start,
  // then the first met on the way down.
  const least = Math.min(...near.map(r => Math.abs(r.by)))
  const same = near.filter(r => Math.abs(r.by) <= least * 1.05)
  const top = most(same, 'points') - 1
  const [pick] = same.filter(r => Math.abs(r.points) >= top).sort((x, y) => x.depth - y.depth)
  return { name: pick.name, now: pick.now, was: pick.was, nowPct: pick.nowPct, wasPct: pick.wasPct }
}

/* ---------- drawing ---------- */

/**
 * Where each frame goes: `{ boxes, rows, zoomed }`. A box is { id, node, path,
 * depth, x, w, ancestor, parentId }, `x` and `w` as fractions of the graph's
 * width and `depth` counted from the root's row. Zoomed, the frame fills the
 * width with its ancestors full-width under it. A box narrower than `minPx` at
 * `width` is left out, and everything on it. `zoomed` is null when `zoom` names
 * no frame here.
 */
export function layoutFlame(tree, { zoom = '', width, minPx = 2 }) {
  const zoomed = findFrame(tree, zoom)
  const line = zoomed ? [...zoomed.path, zoomed.node] : [tree]
  const boxes = []
  let address = null
  const start = line.map((node, depth) => {
    if (depth) address = addressIn(address, node.name)
    return { node, address, depth, path: line.slice(0, depth) }
  })
  const push = ({ node, address: at, depth, path, parentId }, x, w, ancestor) => {
    const id = spell(at)
    boxes.push({ id, node, path, depth, x, w, ancestor, parentId })
    return id
  }
  const place = (frame, x, w) => {
    const id = push(frame, x, w, false)
    let left = x
    for (const child of frame.node.children) {
      const share = frame.node.value > 0 ? (child.value / frame.node.value) * w : 0
      if (share * width >= minPx) {
        place({
          node: child, address: addressIn(frame.address, child.name), depth: frame.depth + 1,
          path: [...frame.path, frame.node], parentId: id,
        }, left, share)
      }
      left += share
    }
  }
  let parentId = null
  for (const frame of start.slice(0, -1)) parentId = push({ ...frame, parentId }, 0, 1, true)
  place({ ...start.at(-1), parentId }, 0, 1)
  return { boxes, rows: Math.max(...boxes.map(b => b.depth)) + 1, zoomed }
}

/** The pattern a function search compiles to: null for an empty one, `{ error: true }` for one that is not valid. */
export function patternOf(text) {
  if (!text) return null
  try {
    return new RegExp(text, 'i')
  } catch {
    return { error: true }
  }
}

const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The search that finds exactly these functions: '' for none. */
export const patternFor = names => (names.length ? `^(?:${names.map(escapeRegExp).join('|')})$` : '')

/** The functions a pattern written by `patternFor` names, or [] for any other. */
export function namesInPattern(text, names) {
  if (!/^\^\(\?:.*\)\$$/.test(text)) return []
  const picked = names.filter(n => text.slice(4, -2).split('|').includes(escapeRegExp(n)))
  return patternFor(picked).length === text.length ? picked : []
}
