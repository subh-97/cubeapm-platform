// The tree maths, on small trees whose answers can be read off, and over the
// demo's own profiles for the rules that must hold in every one.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROOT, biggestMove, calleesOf, callersOf, changeOf, findFrame, frameId, framesOf, functionChanges, functionsOf, groupTree,
  layoutFlame, mergeTrees, namesInPattern, patternFor, patternOf, treeOf, widestFrame,
} from './flame'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { hourEarlier, profileRowsForWindow, profileTree } from '@/data/profiles'

const stack = (path, value) => ({ path: path.split('>'), value })
const small = treeOf([stack('a>b>c', 6), stack('a>b', 1), stack('a>d>b>c', 2), stack('e', 3)])
const at = (tree, ...names) => names.reduce((n, name) => n?.children.find(c => c.name === name), tree)
const nodes = tree => [...framesOf(tree)].map(f => f.node)
const adds = tree => nodes(tree).every(n => Math.abs(n.value - n.self - n.children.reduce((s, c) => s + c.value, 0)) < 1e-6 * Math.max(1, n.value))

const rows = profileRowsForWindow(REFERENCE_WINDOW)
const demo = [...new Map(rows.map(r => [`${r.service} ${r.tags['profile.type']}`, r.tags.profile])).values()]

test('stacks merge by name into a tree, largest child first', () => {
  assert.equal(small.name, ROOT)
  assert.equal(small.value, 12)
  assert.deepEqual(small.children.map(c => [c.name, c.value, c.self]), [['a', 9, 0], ['e', 3, 3]])
  assert.deepEqual([at(small, 'a', 'b').value, at(small, 'a', 'b').self], [7, 1])
  assert.ok(adds(small))
  assert.deepEqual(treeOf([stack('a', 0)]).children, [])
})

test('functions: self, and a total that counts a function once in each stack', () => {
  const again = treeOf([stack('a>b>a>c', 5), stack('a', 2)])
  const list = functionsOf(again)
  assert.deepEqual(list.map(f => [f.name, f.self, f.total, f.depth]), [['c', 5, 5, 4], ['a', 2, 7, 1], ['b', 0, 5, 2]])
  assert.equal(functionsOf(small).reduce((s, f) => s + f.self, 0), small.value)
})

test('callers and callees: both roots are the function\'s own total', () => {
  assert.equal(callersOf(small, 'b').value, 9)
  assert.deepEqual(callersOf(small, 'b').children.map(c => [c.name, c.value]), [['a', 7], ['d', 2]])
  assert.deepEqual(at(callersOf(small, 'b'), 'd').children.map(c => c.name), ['a'])
  assert.deepEqual(calleesOf(small, 'b').children.map(c => [c.name, c.value]), [['c', 8]])
  assert.equal(calleesOf(small, 'c').children.length, 0)
  assert.equal(callersOf(small, 'nobody'), null)
  assert.equal(calleesOf(small, 'nobody'), null)
  for (const p of demo) {
    const tree = profileTree(p)
    for (const f of functionsOf(tree)) {
      const up = callersOf(tree, f.name)
      const down = calleesOf(tree, f.name)
      assert.equal(up.value, f.total, f.name)
      assert.equal(down.value, f.total, f.name)
      assert.ok(adds(up) && adds(down))
    }
  }
})

test('grouping: what one class does for itself is one frame, and nothing is lost', () => {
  const tree = treeOf([stack('x.A.one>x.A.two>x.B.three', 4), stack('x.A.one>x.B.three', 2), stack('x.A.one', 1)])
  const byClass = groupTree(tree, 'class', 'java')
  assert.deepEqual(byClass.children.map(c => [c.name, c.value, c.self]), [['x.A', 7, 1]])
  assert.deepEqual(byClass.children[0].children.map(c => [c.name, c.value, c.self]), [['x.B', 6, 6]])
  assert.deepEqual(groupTree(tree, 'package', 'java').children.map(c => [c.name, c.self]), [['x', 7]])
  for (const p of demo) {
    for (const level of ['method', 'class', 'package']) {
      const grouped = groupTree(profileTree(p), level, p.runtime)
      assert.equal(grouped.value, p.total)
      assert.ok(adds(grouped), `${p.service} ${p.type} ${level}`)
      assert.ok(nodes(grouped).slice(1).every(n => n.category))
      assert.ok(nodes(grouped).length <= nodes(profileTree(p)).length)
    }
  }
})

test('two trees merged: no child wider than its parent, both totals kept, and swapping is only a change of sign', () => {
  for (const p of demo) {
    const before = hourEarlier(p)
    if (!before) continue
    const a = mergeTrees(profileTree(before), profileTree(p))
    const b = mergeTrees(profileTree(p), profileTree(before))
    assert.equal(a.baseline, before.total)
    assert.equal(a.head, p.total)
    const whole = Math.max(a.baseline, a.head)
    const [one, two] = [nodes(a), nodes(b)]
    assert.equal(one.length, two.length)
    one.forEach((n, i) => {
      assert.ok(n.value >= n.children.reduce((s, c) => s + c.value, 0) - 1e-6 * n.value)
      assert.ok(n.value >= Math.max(n.baseline, n.head) * (1 - 1e-9), n.name)
      assert.ok(Math.abs(n.value - two[i].value) < 1e-6 * Math.max(1, n.value))
      const [c, d] = [changeOf(n, whole), changeOf(two[i], whole)]
      assert.equal(c.by, -d.by || 0)
      assert.equal(c.strength, d.strength)
      assert.equal({ more: 'less', less: 'more', same: 'same' }[c.way], d.way)
    })
  }
})

test('per request: each side over what it served', () => {
  const merged = mergeTrees(small, small, { baseline: 2, head: 4 })
  assert.deepEqual([merged.baseline, merged.head], [6, 3])
})

test('a change is noise under a hundredth of the profile or a twentieth of the frame', () => {
  assert.equal(changeOf({ baseline: 100, head: 100.9 }, 100).way, 'same')
  assert.equal(changeOf({ baseline: 96, head: 100 }, 100).way, 'same')
  assert.equal(changeOf({ baseline: 10, head: 12 }, 100).way, 'more')
  assert.equal(changeOf({ baseline: 12, head: 10 }, 100).way, 'less')
  assert.equal(changeOf({ baseline: 0, head: 0 }, 0).way, 'same')
  // A fixed scale: a small change is never at full strength, however alone.
  assert.ok(changeOf({ baseline: 10, head: 12 }, 100).strength < 0.2)
  assert.equal(changeOf({ baseline: 10, head: 60 }, 100).strength, 1)
})

test('largest changes, by a function\'s own part', () => {
  const list = functionChanges(mergeTrees(treeOf([stack('a>b', 5), stack('c', 1)]), treeOf([stack('a>b', 9), stack('d', 2), stack('c', 1)])))
  assert.deepEqual(list.map(f => [f.name, f.baseline, f.head, f.by]), [['b', 5, 9, 4], ['d', 0, 2, 2], ['c', 1, 1, 0]])
})

test('the move that explains a difference is never the framework around it, and never noise', () => {
  const quiet = [stack('java.lang.Thread.run>com.cubedemo.A.go>com.cubedemo.B.work', 60), stack('java.lang.Thread.run>com.cubedemo.C.other', 40)]
  const worse = [stack('java.lang.Thread.run>com.cubedemo.A.go>com.cubedemo.B.work', 260), stack('java.lang.Thread.run>com.cubedemo.C.other', 40)]
  assert.equal(biggestMove(treeOf(worse), treeOf(quiet), 'java').name, 'com.cubedemo.A.go')
  assert.equal(biggestMove(treeOf(quiet), treeOf(quiet), 'java'), null)
  assert.equal(biggestMove(treeOf([]), treeOf(quiet), 'java'), null)
  const up = treeOf([stack('java.lang.Thread.run', 500), stack('com.cubedemo.C.other', 40)])
  assert.equal(biggestMove(up, treeOf(quiet), 'java')?.name.startsWith('java.'), false)
})

test('a frame\'s address finds it and only it', () => {
  for (const p of demo) {
    const tree = profileTree(p)
    const ids = [...framesOf(tree)]
    assert.equal(new Set(ids.map(f => f.id)).size, ids.length)
    for (const f of ids.slice(1)) {
      assert.match(f.id, /^[0-9a-f]{8}$/)
      assert.equal(f.id, frameId([...f.path.slice(1).map(n => n.name), f.node.name]))
    }
  }
  const found = findFrame(small, frameId(['a', 'd', 'b']))
  assert.equal(found.node, at(small, 'a', 'd', 'b'))
  assert.deepEqual(found.path.map(n => n.name), [ROOT, 'a', 'd'])
  assert.equal(findFrame(small, 'ffffffff'), null)
  assert.equal(findFrame(small, ''), null)
  assert.equal(widestFrame(small, 'b'), frameId(['a', 'b']))
  assert.equal(widestFrame(small, 'nobody'), '')
})

test('layout: children inside their parent, narrow boxes left out, a zoomed frame full width', () => {
  const { boxes, rows: depth, zoomed } = layoutFlame(small, { width: 1000 })
  assert.equal(zoomed, null)
  assert.equal(depth, 5)
  const byId = new Map(boxes.map(b => [b.id, b]))
  for (const b of boxes.slice(1)) {
    const up = byId.get(b.parentId)
    assert.equal(up.depth, b.depth - 1)
    assert.ok(b.x >= up.x - 1e-9 && b.x + b.w <= up.x + up.w + 1e-9)
  }
  const zoom = frameId(['a', 'b'])
  const near = layoutFlame(small, { width: 1000, zoom })
  assert.deepEqual(near.boxes.map(b => [b.node.name, b.x, b.w, b.ancestor]).slice(0, 3), [[ROOT, 0, 1, true], ['a', 0, 1, true], ['b', 0, 1, false]])
  assert.equal(near.zoomed.id, zoom)
  assert.equal(near.boxes[2].id, zoom, 'the same address as when it was small')
  assert.equal(layoutFlame(small, { width: 1000, zoom: 'ffffffff' }).zoomed, null)
  // 12 wide in all, so `e` (3) is a quarter: gone when a quarter is under 2 px.
  assert.ok(!layoutFlame(small, { width: 7 }).boxes.some(b => b.node.name === 'e'))
})

test('a search is a pattern, and one written for a set of functions gives the set back', () => {
  assert.equal(patternOf(''), null)
  assert.ok(patternOf('g1').test('G1ParTask::work'))
  assert.deepEqual(patternOf('('), { error: true })
  const names = ['a.B$C.d', 'x.(*Y).z', 'find (mongodb/lib/collection.js)']
  const text = patternFor(names.slice(0, 2))
  assert.deepEqual(names.filter(n => patternOf(text).test(n)), names.slice(0, 2))
  assert.deepEqual(namesInPattern(text, names), names.slice(0, 2))
  assert.deepEqual(namesInPattern('G1', names), [])
  assert.deepEqual(namesInPattern(patternFor(['gone']), names), [])
  assert.equal(patternFor([]), '')
})
