// Layout for normalised SQL statements.
//
// Two steps, both working on `tokenizeSql`'s tokens so nothing inside a string
// literal, a quoted name or a comment is ever touched:
//
//   collapseSpacing — undoes the normaliser's token spacing (`count ( * )` →
//   `count(*)`, `( ? )` → `(?)`, `a , b` → `a, b`) and folds every run of
//   whitespace into one space. The result is one line (a `--` comment keeps the
//   line break it needs), which is what a table cell shows.
//
//   formatSql — the same, then for anything longer than a glance a line per
//   clause: a break before FROM, WHERE, GROUP BY, ORDER BY, HAVING, LIMIT,
//   each JOIN, SET, VALUES, RETURNING and UNION, at the top level only, and
//   WHERE's own AND / OR on lines of their own, indented two spaces.
//
// Neither changes a statement's tokens, only the whitespace between them, and
// neither changes case: the text stays the statement the database saw.

import { tokenizeSql } from './tokenizeSql.js'

// A statement at most this long, with no JOIN, reads best on one line.
const ONE_LINE_MAX = 60
const INDENT = '  '

const JOIN_MODIFIERS = new Set(['LEFT', 'RIGHT', 'FULL', 'INNER', 'OUTER', 'CROSS', 'NATURAL'])
const SET_OPERATORS = new Set(['UNION', 'INTERSECT', 'EXCEPT'])

const isPunct = (t, chars) => !!t && t.kind === 'punctuation' && chars.includes(t.value)
const isLineComment = t => !!t && t.kind === 'comment' && t.value.startsWith('--')
const keyword = t => (t && t.kind === 'keyword' ? t.value.toUpperCase() : '')

// What the whitespace between `prev` and `next` becomes.
function gap(prev, next) {
  if (!prev || !next) return ''
  if (isLineComment(prev)) return '\n'
  if (isPunct(prev, '([')) return ''
  if (isPunct(next, ')],;')) return ''
  if (isPunct(prev, '.') || isPunct(next, '.')) return ''
  if ((prev.kind === 'operator' && prev.value === '::') || (next.kind === 'operator' && next.value === '::')) return ''
  if (prev.kind === 'function' && isPunct(next, '(')) return ''
  return ' '
}

/**
 * `text` on one line with the normaliser's spacing undone: no space inside
 * brackets or between a function and its `(`, none before `,` and one after,
 * every other run of whitespace one space. Only whitespace changes.
 */
export function collapseSpacing(text) {
  const toks = tokenizeSql(text)
  let out = ''
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    if (t.kind === 'whitespace') { out += gap(toks[i - 1], toks[i + 1]); continue }
    out += t.value
    const next = toks[i + 1]
    if (isPunct(t, ',') && next && next.kind !== 'whitespace' && !isPunct(next, ')],')) out += ' '
  }
  return out
}

// Token index → the indent of the new line that starts there.
function clauseBreaks(toks) {
  const sig = []
  toks.forEach((t, i) => { if (t.kind !== 'whitespace' && t.kind !== 'comment') sig.push(i) })
  const at = k => toks[sig[k]]

  const breaks = new Map()
  let depth = 0
  let caseDepth = 0
  let clause = ''
  let between = false     // a BETWEEN waiting for its AND
  let updating = false    // an UPDATE (not FOR UPDATE) is open, so SET starts a clause
  let statementStart = false

  for (let k = 0; k < sig.length; k++) {
    const t = at(k)
    if (isPunct(t, '([')) { depth++; continue }
    if (isPunct(t, ')]')) { depth = Math.max(0, depth - 1); continue }
    if (depth > 0) continue

    const brk = (indent) => { if (k > 0 && !breaks.has(sig[k])) breaks.set(sig[k], indent) }

    if (isPunct(t, ';')) {
      statementStart = true
      clause = ''; caseDepth = 0; between = false; updating = false
      continue
    }
    if (statementStart) { brk(''); statementStart = false }

    const w = keyword(t)
    const prev = keyword(at(k - 1))
    // A CASE expression's WHEN … AND … is not a clause.
    if (w === 'CASE') { caseDepth++; continue }
    if (w === 'END' && caseDepth > 0) { caseDepth--; continue }
    if (caseDepth > 0) continue

    if (w === 'UPDATE' && prev !== 'FOR' && prev !== 'KEY') updating = true

    const clauseStart = (name) => { brk(''); clause = name; between = false }
    switch (w) {
      case 'FROM':
        // Not `DELETE FROM`, not `IS DISTINCT FROM`.
        if (prev !== 'DELETE' && prev !== 'DISTINCT') clauseStart('FROM')
        break
      case 'WHERE':
      case 'HAVING':
      case 'LIMIT':
      case 'RETURNING':
      case 'VALUES':
        clauseStart(w)
        break
      case 'GROUP':
      case 'ORDER':
        if (keyword(at(k + 1)) === 'BY') clauseStart(w)
        break
      case 'SET':
        if (updating) clauseStart('SET')
        break
      case 'UNION':
      case 'INTERSECT':
      case 'EXCEPT':
        clauseStart('')
        break
      case 'SELECT':
      case 'INSERT':
      case 'UPDATE':
      case 'DELETE': {
        // The statement after a WITH's last `)`, or a UNION's next SELECT.
        const afterSetOp = SET_OPERATORS.has(prev) || ((prev === 'ALL' || prev === 'DISTINCT') && SET_OPERATORS.has(keyword(at(k - 2))))
        if (isPunct(at(k - 1), ')') || afterSetOp) clauseStart('')
        break
      }
      case 'JOIN':
        if (!JOIN_MODIFIERS.has(prev)) clauseStart('JOIN')
        break
      case 'BETWEEN':
        between = true
        break
      case 'AND':
      case 'OR':
        if (w === 'AND' && between) { between = false; break }
        if (clause === 'WHERE' || clause === 'HAVING') brk(INDENT)
        break
      default:
        // LEFT [OUTER] JOIN and the rest break before their first word.
        if (JOIN_MODIFIERS.has(w) && !JOIN_MODIFIERS.has(prev)) {
          let j = k + 1
          while (j < sig.length && JOIN_MODIFIERS.has(keyword(at(j)))) j++
          if (keyword(at(j)) === 'JOIN') clauseStart('JOIN')
        }
    }
  }
  return breaks
}

/**
 * `text` laid out for reading. Spacing is collapsed first; a statement of at
 * most 60 characters with no JOIN then stays on one line, and anything longer
 * gets a line per top-level clause, with WHERE's AND / OR indented under it.
 */
export function formatSql(text) {
  const flat = collapseSpacing(text)
  const toks = tokenizeSql(flat)
  if (flat.length <= ONE_LINE_MAX && !toks.some(t => keyword(t) === 'JOIN')) return flat

  const breaks = clauseBreaks(toks)
  const firstSig = toks.findIndex(t => t.kind !== 'whitespace' && t.kind !== 'comment')
  let out = ''
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    if (breaks.has(i)) {
      out = out.replace(/[ \t]+$/, '')
      if (!out.endsWith('\n')) out += '\n'
      out += breaks.get(i) + t.value
    } else if (t.kind === 'whitespace' && t.value.includes('\n')) {
      // The line end a `--` comment needs. What follows it continues the
      // clause, unless it starts the statement or a clause of its own.
      out += (i < firstSig || breaks.has(i + 1)) ? '\n' : '\n' + INDENT
    } else {
      out += t.value
    }
  }
  return out
}
