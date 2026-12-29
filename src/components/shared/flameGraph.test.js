// The flame graph as a tree a keyboard and a screen reader can use, and as
// boxes. Server-rendered, so what is pinned is its structure: which frames are
// there, what each is called, and that there is one way in with Tab. What needs
// a browser (moving the focus, zooming) is in docs/profiles/DESIGN.md 8.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import FlameGraph from './FlameGraph.jsx'
import { frameId, treeOf } from '@/utils/flame'

const TREE = treeOf([
  { path: ['main', 'handle', 'query'], value: 600 },
  { path: ['main', 'handle'], value: 100 },
  { path: ['main', 'log'], value: 299 },
  { path: ['main', 'speck'], value: 1 },
])
// A server render has no layout to run an effect after, and says so each time.
const EXPECTED = /useLayoutEffect does nothing on the server/
const html = (props) => {
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try { return draw(props) } finally { console.error = error }
}
const draw = props => renderToStaticMarkup(
  <FlameGraph
    tree={TREE}
    label="CPU time by function"
    namesOf={n => [`a.very.long.package.name.of.${n.name}`, n.name]}
    paint={() => ({ hue: 'var(--brand)', amount: 50 })}
    sayOf={n => `${n.name}, total ${n.value}, ${n.value / 10}% of the profile, self ${n.self}`}
    tipOf={n => n.name}
    legend={[{ label: 'Your code', hue: 'var(--brand)', amount: 50 }]}
    {...props}
  />,
)
const frames = markup => [...markup.matchAll(/<div data-frame="([^"]*)"([^>]*)>([^<]*)<\/div>/g)]
  .map(([, id, attrs, text]) => ({ id, attrs, text, name: attrs.match(/aria-label="([^"]*)"/)[1], level: Number(attrs.match(/aria-level="(\d+)"/)[1]) }))

test('a tree with one Tab stop, the root, and every frame named with its figures', () => {
  const markup = html()
  assert.match(markup, /role="tree"[^>]*aria-label="CPU time by function"/)
  const list = frames(markup)
  assert.deepEqual(list.map(f => f.name.split(',')[0]), ['all', 'main', 'handle', 'query', 'log'])
  assert.deepEqual(list.map(f => f.level), [1, 2, 3, 4, 3])
  assert.equal(markup.match(/tabindex="0"/g).length, 1)
  assert.match(list[0].attrs, /tabindex="0"/)
  assert.ok(list.every(f => /total \d+, [\d.]+% of the profile, self \d+/.test(f.name)))
  assert.match(markup, /Flame graph\. Use the arrow keys to move between functions, Enter to zoom\./)
})

test('a frame too narrow to see is left out, and is there once its caller is zoomed', () => {
  assert.ok(!html().includes('speck'))
  const narrow = treeOf([{ path: ['main', 'handle'], value: 9990 }, { path: ['main', 'side', 'speck'], value: 10 }, { path: ['main', 'side'], value: 40 }])
  assert.ok(!html({ tree: narrow }).includes('speck'))
  assert.ok(html({ tree: narrow, zoom: frameId(['main', 'side']) }).includes('speck'))
})

test('zoomed, the frame fills the width, its callers lie under it and it has the Tab stop', () => {
  const zoom = frameId(['main', 'log'])
  const list = frames(html({ zoom }))
  assert.deepEqual(list.map(f => f.name.split(',')[0]), ['all', 'main', 'log'])
  assert.deepEqual(list.map(f => /is-under/.test(f.attrs)), [true, true, false])
  assert.ok(list.every(f => f.attrs.includes('width:calc(100% - 1px)')))
  assert.match(list[2].attrs, /aria-selected="true"[^>]*tabindex="0"/)
  // A zoom that names no frame here is the whole graph.
  assert.equal(frames(html({ zoom: 'deadbeef' })).length, 5)
})

test('up or down: the root is the last row, or the first', () => {
  const top = markup => frames(markup).map(f => Number(f.attrs.match(/top:(\d+)/)[1]))
  const up = top(html())
  assert.equal(up[0], Math.max(...up))
  const down = top(html({ down: true }))
  assert.equal(down[0], 0)
  assert.ok(down[1] > 0)
})

test('the label is the longest spelling that fits', () => {
  const list = frames(html())
  assert.equal(list[1].text, 'a.very.long.package.name.of.main')
  assert.ok(frames(html({ namesOf: () => ['x'.repeat(400), 'y'.repeat(300), 'z'] })).every(f => f.text === 'z'))
})

test('what the search found is outlined and the rest fades', () => {
  const list = frames(html({ matches: n => n.name === 'log', dims: n => n.name !== 'log' }))
  assert.deepEqual(list.filter(f => /is-match/.test(f.attrs)).map(f => f.name.split(',')[0]), ['log'])
  assert.equal(list.filter(f => /is-dim/.test(f.attrs)).length, list.length - 1)
})

test('the colours are always explained, and none of them is a severity', () => {
  assert.match(html(), /class="fg-legend"[\s\S]*Your code/)
  const source = ['FlameGraph.jsx', 'flame-graph.css'].map(f => readFileSync(join(process.cwd(), 'src/components/shared', f), 'utf8')).join('\n')
  assert.ok(!/--(critical|warning|healthy|status)/.test(source))
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(source))
})
