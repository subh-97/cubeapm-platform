// How a profile is coloured, searched and compared, in words and in colours: a
// colour is a kind, a share or a direction, and never how bad something is.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mergeTrees, patternOf, treeOf } from '@/utils/flame'
import { CATEGORIES } from '@/utils/frames'
import { differenceText, frameDifference, sayDifference } from './diffText'
import { COLOR_OPTIONS, DIFF_LEGEND, VIEW_OPTIONS, diffPaintFor, inView, legendFor, levelWord, paintFor, searchOf } from './flameLook'

const frame = (name, category, self) => ({ name, category, self, value: self })

test('a view fades what it is not about and never the root', () => {
  const kept = view => CATEGORIES.map(c => c.id).filter(id => inView(view, frame('f', id, 1)))
  assert.deepEqual(kept('full'), CATEGORIES.map(c => c.id))
  assert.deepEqual(kept('only-my-code'), ['app'])
  assert.deepEqual(kept('infrastructure'), ['runtime'])
  // Each kind of code is in exactly one of the narrower views.
  const narrow = VIEW_OPTIONS.filter(o => o.keeps).flatMap(o => o.keeps).sort()
  assert.deepEqual(narrow, CATEGORIES.map(c => c.id).sort())
  assert.ok(VIEW_OPTIONS.every(o => inView(o.id, { name: 'all', category: null })))
})

test('each colouring says what its colours mean', () => {
  const kinds = legendFor('library', new Set(['app', 'runtime'])).legend
  assert.equal(kinds.length, 2, 'only the kinds that are there')
  assert.equal(kinds[0].hue, paintFor('library', 100)(frame('f', 'app', 1)).hue)
  const heat = legendFor('heatmap').legend
  const amounts = [0, 4.9, 5, 10, 15, 20, 90].map(self => paintFor('heatmap', 100)(frame('f', 'app', self)).amount)
  assert.deepEqual([...new Set(amounts)], heat.map(h => h.amount))
  assert.ok(amounts.every((a, i) => !i || a >= amounts[i - 1]))
  assert.deepEqual(paintFor('function', 1)(frame('f', 'app', 1)), paintFor('function', 1)(frame('f', 'runtime', 9)), 'one function, one colour')
  assert.match(legendFor('function').legendNote, /carry no meaning/)
  assert.equal(COLOR_OPTIONS.length, 3)
})

const merged = mergeTrees(
  treeOf([{ path: ['steady'], value: 500 }, { path: ['grew'], value: 100 }, { path: ['shrank'], value: 300 }, { path: ['gone'], value: 50 }]),
  treeOf([{ path: ['steady'], value: 502 }, { path: ['grew'], value: 400 }, { path: ['shrank'], value: 100 }, { path: ['fresh'], value: 50 }]),
)
const WHOLE = Math.max(merged.baseline, merged.head)
const child = name => merged.children.find(c => c.name === name)

test('a comparison is coloured by its direction, and stronger the more of the total it is', () => {
  const paint = name => diffPaintFor(WHOLE)(child(name))
  const [more, less, same] = DIFF_LEGEND.legend
  assert.equal(paint('grew').hue, more.hue)
  assert.equal(paint('shrank').hue, less.hue)
  assert.equal(paint('steady').hue, same.hue)
  assert.ok(paint('grew').amount > paint('fresh').amount)
})

test('a difference in words is measured from the baseline, whichever way round', () => {
  assert.equal(differenceText(4e8, 2.16e10, 'ns'), '+21.2 s (54.0×)')
  assert.equal(differenceText(2.16e10, 4e8, 'ns'), '-21.2 s (54.0× lower)')
  assert.equal(differenceText(9.9e9, 1.021e10, 'ns'), '+310 ms (3%)', 'under twofold a percentage says more than 1.0×')
  assert.equal(differenceText(4.94e9, 4.8e9, 'ns'), '-140 ms (3% lower)')
  assert.equal(differenceText(1e6, 1000001, 'count'), '+1 (<1%)')
  assert.equal(differenceText(7, 7, 'count'), 'No change')
  assert.equal(differenceText(0, 5, 'count'), 'Only in compared')
  assert.equal(differenceText(5, 0, 'count'), 'Only in baseline')
  assert.equal(frameDifference(child('steady'), WHOLE, 'count'), 'Unchanged')
  assert.equal(sayDifference('gone', child('gone'), WHOLE, 'count'), 'gone, baseline 50, compared 0, Only in baseline')
})

test('a search finds functions by pattern, whatever the case, and says when it is not one', () => {
  const functions = [{ name: 'G1RemSet::scan' }, { name: 'java.lang.Thread.run' }]
  assert.deepEqual([...searchOf(patternOf('g1'), functions).names], ['G1RemSet::scan'])
  assert.equal(searchOf(patternOf('g1'), functions).matches({ name: 'java.lang.Thread.run' }), false)
  assert.equal(searchOf(patternOf(''), functions).names, null)
  assert.equal(searchOf(patternOf('('), functions).error, true)
})

test('a group is called what its language calls it', () => {
  assert.deepEqual(['method', 'class', 'package'].map(l => levelWord('java', l)), ['Function', 'Class', 'Package'])
  assert.ok(['go', 'nodejs', 'python'].every(r => levelWord(r, 'method') === 'Function' && levelWord(r, 'class')))
})

test('no severity and no raw colour anywhere in the section', () => {
  const dir = join(process.cwd(), 'src/components/profiles')
  for (const f of readdirSync(dir).filter(f => /\.(jsx?|css)$/.test(f) && !f.includes('.test.'))) {
    const source = readFileSync(join(dir, f), 'utf8')
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(source), `${f} has a raw colour`)
    assert.ok(!/var\(--(critical|warning|healthy)/.test(source), `${f} uses a severity's colour`)
  }
})
