// The SQL tokenizer and formatter behind Query Insights' statement panels.
//
// The tokenizer must glue back into its input exactly (the highlighter paints
// its output and nothing else), and must speak the Explore lexers' type names
// so the existing `ex-tok-*` classes colour it. The formatter may only ever
// change whitespace between tokens — never a string literal, a quoted name or a
// comment.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { tokenizeSql } from '@/utils/sql/tokenizeSql'
import { formatSql, collapseSpacing } from '@/utils/sql/formatSql'

const glue = (q) => tokenizeSql(q).map(t => t.value).join('')
// Significant tokens as `type:value`, whitespace and comments dropped.
const sig = (q) => tokenizeSql(q).filter(t => t.type !== 'whitespace').map(t => `${t.type}:${t.value}`)
const tok = (q, value) => tokenizeSql(q).find(t => t.value === value)

const REPORT = 'SELECT c.name , count ( * ) AS orders , sum ( o.amount ) AS revenue FROM orders o ' +
  'JOIN customers c ON c.id = o.customer_id WHERE o.created_at > $1 AND o.status = $2 ' +
  'GROUP BY c.name ORDER BY revenue DESC LIMIT $3'

const STATEMENTS = [
  REPORT,
  'UPDATE accounts SET balance = balance - ? WHERE id = ?',
  'SELECT count ( * ) , sum ( amount ) FROM orders WHERE customer_id = ?',
  'BEGIN',
  'SELECT balance FROM accounts WHERE id = ? FOR UPDATE',
  'INSERT INTO orders ( customer_id , amount , status ) VALUES ( $1 , $2 , $3 ) RETURNING id',
  "SELECT 'it''s' , E'a\\'b' , $$ raw ' text $$ , $tag$ x $tag$ FROM t",
  '/* app=checkout /* nested */ */ SELECT "Order Items".qty , public."Users"."E""mail" FROM "Order Items" -- end\n WHERE id = $1::int',
  'SELECT a FROM t1 UNION ALL SELECT a FROM t2',
  '  \n\tSELECT  1  \n',
]

// ---------- tokenizer ----------

test('every token glues back into the input, odd inputs included', () => {
  const odd = [
    '', 'SELECT', "SELECT 'unterminated", 'SELECT "unterminated', '/* open comment', 'SELECT $$ open',
    'SELECT naïve, µs FROM t', 'a=-1', 'x->>$1', 'SELECT 1.5e3, .5, 0x1F', 'SELECT \\ #', '$ ?',
  ]
  for (const q of [...STATEMENTS, ...odd]) assert.equal(glue(q), q, q)
  // Offsets line up with the values.
  for (const t of tokenizeSql(REPORT)) assert.equal(REPORT.slice(t.start, t.end), t.value)
  assert.deepEqual(tokenizeSql(null), [])
})

test('only types the ex-tok-* classes already colour', () => {
  const known = new Set(['keyword', 'function', 'word', 'string', 'number', 'macro', 'operator', 'star',
    'paren', 'bracket', 'brace', 'comma', 'whitespace', 'error'])
  for (const q of STATEMENTS) for (const t of tokenizeSql(q)) assert.ok(known.has(t.type), `${t.type} in ${q}`)
})

test('keywords are case-insensitive; a name before `(` is a function', () => {
  assert.deepEqual(sig('select Count ( * ) from orders where id = ?'), [
    'keyword:select', 'function:Count', 'paren:(', 'star:*', 'paren:)',
    'keyword:from', 'word:orders', 'keyword:where', 'word:id', 'operator:=', 'macro:?',
  ])
  assert.equal(tok('SELECT now()', 'now').type, 'function')
  assert.equal(tok('SELECT pg_catalog.now()', 'pg_catalog.now').type, 'function')
  // LEFT the join and left() the function.
  assert.equal(tok('SELECT 1 FROM a LEFT JOIN b ON true', 'LEFT').type, 'keyword')
  assert.equal(tok('SELECT left(name, 3) FROM a', 'left').type, 'function')
  // A table's column list is not a call.
  assert.equal(tok('INSERT INTO orders (id) VALUES ($1)', 'orders').type, 'word')
  assert.equal(tok('SELECT 1 FROM t WHERE x IN (1)', 'IN').type, 'keyword')
  // A cast's type reads as a keyword; `*` between operands is multiplication.
  assert.equal(tok('SELECT $1::numeric', 'numeric').type, 'keyword')
  assert.equal(tok('SELECT a * b FROM t', '*').type, 'operator')
  for (const kw of ['BEGIN', 'COMMIT', 'ROLLBACK', 'VACUUM', 'ANALYZE']) assert.equal(tok(kw, kw).type, 'keyword')
  assert.deepEqual(sig('CREATE EXTENSION IF NOT EXISTS pg_stat_statements').slice(0, 5),
    ['keyword:CREATE', 'keyword:EXTENSION', 'keyword:IF', 'keyword:NOT', 'keyword:EXISTS'])
})

test('placeholders: `?` and `$n`', () => {
  assert.deepEqual(sig('WHERE a = ? AND b = $1 AND c = $12'), [
    'keyword:WHERE', 'word:a', 'operator:=', 'macro:?', 'keyword:AND',
    'word:b', 'operator:=', 'macro:$1', 'keyword:AND', 'word:c', 'operator:=', 'macro:$12',
  ])
  assert.equal(tok('SELECT $1', '$1').kind, 'placeholder')
})

test('quoted identifiers and schema.table are one name each', () => {
  assert.deepEqual(sig('SELECT "Order Items".qty FROM public."Users" AS "a""b"'), [
    'keyword:SELECT', 'word:"Order Items".qty', 'keyword:FROM', 'word:public."Users"', 'keyword:AS', 'word:"a""b"',
  ])
  // A quoted name is never a keyword; `t.*` keeps its wildcard.
  assert.equal(tok('SELECT "select" FROM t', '"select"').type, 'word')
  assert.deepEqual(sig('SELECT t.* FROM t'), ['keyword:SELECT', 'word:t', 'operator:.', 'star:*', 'keyword:FROM', 'word:t'])
  assert.equal(tok('SELECT "open', '"open').type, 'error')
})

test('comments are kept, as whitespace, and a string is never a comment', () => {
  const q = "SELECT 1 -- note ' here\n/* a /* nested */ b */ FROM t WHERE s = '-- not /* a comment'"
  const comments = tokenizeSql(q).filter(t => t.kind === 'comment').map(t => t.value)
  assert.deepEqual(comments, ["-- note ' here", '/* a /* nested */ b */'])
  for (const t of tokenizeSql(q).filter(t => t.kind === 'comment')) assert.equal(t.type, 'whitespace')
  assert.equal(tok(q, "'-- not /* a comment'").type, 'string')
  const open = tokenizeSql('SELECT 1 /* open')
  assert.equal(open[open.length - 1].type, 'error')
})

test("string literals, with '' and the other quoting forms", () => {
  assert.deepEqual(sig("WHERE note = 'it''s here'"), ['keyword:WHERE', 'word:note', 'operator:=', "string:'it''s here'"])
  assert.equal(tok("SELECT E'a\\'b'", "E'a\\'b'").type, 'string')
  assert.equal(tok('SELECT $$ a \'b\' $$', "$$ a 'b' $$").type, 'string')
  assert.equal(tok('SELECT $fn$ x $fn$', '$fn$ x $fn$').type, 'string')
  const open = tokenizeSql("SELECT 'open")
  assert.equal(open[open.length - 1].type, 'error')
  assert.equal(open[open.length - 1].unterminated, true)
})

test('numbers and operators', () => {
  assert.deepEqual(sig('SELECT 1.5e3, .5, 42'), ['keyword:SELECT', 'number:1.5e3', 'comma:,', 'number:.5', 'comma:,', 'number:42'])
  assert.deepEqual(sig('a <> b AND c >= d AND e || f'),
    ['word:a', 'operator:<>', 'word:b', 'keyword:AND', 'word:c', 'operator:>=', 'word:d', 'keyword:AND', 'word:e', 'operator:||', 'word:f'])
  // `=-1` is `=` then `-` then `1`, as PostgreSQL reads it.
  assert.deepEqual(sig('a=-1'), ['word:a', 'operator:=', 'operator:-', 'number:1'])
  assert.deepEqual(sig("data->>'k'"), ['word:data', 'operator:->>', "string:'k'"])
})

// ---------- collapseSpacing ----------

test("collapseSpacing undoes the normaliser's token spacing", () => {
  assert.equal(collapseSpacing('SELECT count ( * ) FROM t'), 'SELECT count(*) FROM t')
  assert.equal(collapseSpacing('WHERE id IN ( ? )'), 'WHERE id IN (?)')
  assert.equal(collapseSpacing('SELECT a , b FROM t'), 'SELECT a, b FROM t')
  assert.equal(collapseSpacing('SELECT a,b FROM t'), 'SELECT a, b FROM t')
  assert.equal(collapseSpacing('VALUES ( $1 , $2 ) ;'), 'VALUES ($1, $2);')
  assert.equal(collapseSpacing('SELECT now ( ) , $1 :: int'), 'SELECT now(), $1::int')
  assert.equal(collapseSpacing('  SELECT\n\t1\n  '), 'SELECT 1')
  // A table's column list keeps its space; a keyword before `(` keeps its space.
  assert.equal(collapseSpacing('INSERT INTO t ( a , b ) VALUES ( ? , ? )'), 'INSERT INTO t (a, b) VALUES (?, ?)')
})

test('collapseSpacing leaves strings and comments alone', () => {
  assert.equal(collapseSpacing("SELECT 'a , b ( c )'  ,  x"), "SELECT 'a , b ( c )', x")
  assert.equal(collapseSpacing('SELECT /* a  ,  ( b ) */ 1'), 'SELECT /* a  ,  ( b ) */ 1')
  // A `--` comment keeps the line end that closes it.
  assert.equal(collapseSpacing('SELECT 1 -- one\n   , 2'), 'SELECT 1 -- one\n, 2')
})

// ---------- formatSql ----------

test('a short statement stays on one line', () => {
  assert.equal(formatSql('BEGIN'), 'BEGIN')
  assert.equal(formatSql('UPDATE accounts SET balance = balance - ? WHERE id = ?'),
    'UPDATE accounts SET balance = balance - ? WHERE id = ?')
  assert.equal(formatSql('SELECT balance FROM accounts WHERE id = ? FOR UPDATE'),
    'SELECT balance FROM accounts WHERE id = ? FOR UPDATE')
  // …unless it joins.
  assert.equal(formatSql('SELECT 1 FROM a JOIN b ON a.id = b.id'), 'SELECT 1\nFROM a\nJOIN b ON a.id = b.id')
})

test('a long statement gets a line per top-level clause', () => {
  assert.equal(formatSql('SELECT count ( * ) , sum ( amount ) FROM orders WHERE customer_id = ?'), [
    'SELECT count(*), sum(amount)',
    'FROM orders',
    'WHERE customer_id = ?',
  ].join('\n'))

  assert.equal(formatSql(REPORT), [
    'SELECT c.name, count(*) AS orders, sum(o.amount) AS revenue',
    'FROM orders o',
    'JOIN customers c ON c.id = o.customer_id',
    'WHERE o.created_at > $1',
    '  AND o.status = $2',
    'GROUP BY c.name',
    'ORDER BY revenue DESC',
    'LIMIT $3',
  ].join('\n'))

  assert.equal(formatSql('UPDATE accounts SET balance = balance - $1 , updated_at = now ( ) WHERE id = $2 AND balance >= $1 RETURNING balance'), [
    'UPDATE accounts',
    'SET balance = balance - $1, updated_at = now()',
    'WHERE id = $2',
    '  AND balance >= $1',
    'RETURNING balance',
  ].join('\n'))

  assert.equal(formatSql('INSERT INTO orders ( customer_id , amount , status ) VALUES ( $1 , $2 , $3 ) RETURNING id'), [
    'INSERT INTO orders (customer_id, amount, status)',
    'VALUES ($1, $2, $3)',
    'RETURNING id',
  ].join('\n'))

  assert.equal(formatSql('SELECT a FROM t1 WHERE x = $1 UNION ALL SELECT a FROM t2 WHERE y = $2'), [
    'SELECT a', 'FROM t1', 'WHERE x = $1', 'UNION ALL', 'SELECT a', 'FROM t2', 'WHERE y = $2',
  ].join('\n'))
})

test('JOIN variants, BETWEEN … AND, and nothing inside parentheses', () => {
  assert.equal(formatSql('SELECT o.id FROM orders o LEFT OUTER JOIN refunds r ON r.order_id = o.id WHERE o.created_at BETWEEN $1 AND $2 AND r.id IS NULL'), [
    'SELECT o.id',
    'FROM orders o',
    'LEFT OUTER JOIN refunds r ON r.order_id = o.id',
    'WHERE o.created_at BETWEEN $1 AND $2',
    '  AND r.id IS NULL',
  ].join('\n'))

  assert.equal(formatSql('SELECT id FROM orders WHERE customer_id IN ( SELECT id FROM customers WHERE region = $1 AND tier = $2 ) OR priority = $3'), [
    'SELECT id',
    'FROM orders',
    'WHERE customer_id IN (SELECT id FROM customers WHERE region = $1 AND tier = $2)',
    '  OR priority = $3',
  ].join('\n'))

  // A CASE's AND is not WHERE's.
  assert.equal(formatSql('SELECT id FROM orders WHERE CASE WHEN a = $1 AND b = $2 THEN true ELSE false END AND c = $3'), [
    'SELECT id',
    'FROM orders',
    'WHERE CASE WHEN a = $1 AND b = $2 THEN true ELSE false END',
    '  AND c = $3',
  ].join('\n'))
})

test('nothing inside a string literal is reformatted', () => {
  const lit = "'a , b ( c )  FROM x WHERE y AND z'"
  const out = formatSql(`SELECT ${lit} AS s , other_column_name FROM some_table WHERE id = $1`)
  assert.equal(out, [`SELECT ${lit} AS s, other_column_name`, 'FROM some_table', 'WHERE id = $1'].join('\n'))
})

test('formatting only ever changes whitespace', () => {
  for (const q of STATEMENTS) {
    assert.deepEqual(sig(formatSql(q)), sig(q), q)
    assert.deepEqual(sig(collapseSpacing(q)), sig(q), q)
    // Comments survive too.
    const comments = (s) => tokenizeSql(s).filter(t => t.kind === 'comment').map(t => t.value)
    assert.deepEqual(comments(formatSql(q)), comments(q), q)
  }
})
