// SQL tokenizer, for highlighting the normalised statements Query Insights
// shows: pg_stat_statements text (PostgreSQL, constants replaced by `$1`,
// `$2` …) and the `?` other normalisers write.
//
// It speaks the Explore lexers' contract, so `GeneratedQuery` and `CodeEditor`
// paint it with no new styling: tokens are `{ type, value, start, end }`,
// covering the text end to end, and `type` is always one of the `ex-tok-*`
// class names explore-controls.css already colours. What a token is in SQL
// terms rides along as `kind`, for the formatter and anything else that needs
// more than a colour.
//
//   kind          type        ex-tok hue
//   keyword       keyword     keyword (also a type name after `::`)
//   function      function    function
//   identifier    word        plain ink (bare, "quoted", schema.table)
//   string        string      string ('…', E'…', $$…$$)
//   number        number      number
//   placeholder   macro       name (`?`, `$1` — a value to be substituted,
//                                   which is what a PromQL macro is too)
//   operator      operator    operator; a wildcard `*` is 'star' (same hue)
//   punctuation   paren | bracket | brace | comma (`,` and `;`) | operator (`.`)
//   comment       whitespace  plain ink, as the Explore lexers treat comments
//   whitespace    whitespace
//   error         error       squiggle: an unterminated string, quoted name
//                             or comment (`unterminated: true`), or a stray char
//
// Like the Explore lexers it is a reading aid, not a parser: it classifies from
// local context and never throws. A misjudged word only changes its colour.

// Words coloured as keywords. Words that are as often column names (`level`,
// `name`, `key`, `value`, `type`, `time`, `status` …) are left out on purpose:
// a column painted as syntax misleads more than a keyword left plain.
const KEYWORDS = new Set(`
  select from where join inner left right full outer cross natural lateral on using
  group by order having limit offset fetch first next rows row only asc desc nulls last
  insert into values default update set delete returning merge matched conflict do nothing
  begin start transaction commit rollback savepoint release end abort
  isolation committed uncommitted repeatable serializable deferrable
  for share nowait skip locked of
  and or not in is null true false unknown as distinct all any some exists between symmetric
  like ilike similar escape isnull notnull overlaps
  case when then else
  union intersect except with recursive materialized
  over partition window filter within preceding following unbounded
  create alter drop truncate table index view sequence schema database extension role user
  grant revoke to privileges if cascade restrict constraint primary foreign references unique check
  add column rename temporary unlogged concurrently tablespace
  analyze analyse vacuum verbose freeze explain reindex cluster refresh
  copy lock notify listen unlisten show reset discard prepare execute deallocate
  declare cursor close move call function procedure trigger returns replace
  interval collate array local session no tablesample
  current_date current_time current_timestamp localtime localtimestamp current_user session_user
`.trim().split(/\s+/))

// Keywords that are also functions: `LEFT JOIN` but `left(name, 3)`.
const FUNCTION_KEYWORDS = new Set(['left', 'right', 'replace'])

// After these, a name followed by `(` is a table or an alias with its column
// list, not a call: `INSERT INTO orders (…)`, `AS t (a, b)`, `ON t (col)`.
const NAME_BEFORE_PAREN = new Set([
  'into', 'table', 'references', 'with', 'recursive', 'exists', 'on', 'using', 'as', 'index', 'view', 'only',
])

// PostgreSQL's operator characters. `?` is left out: in a normalised statement
// it is a placeholder.
const OP_CHARS = new Set('+-*/<>=~!@#%^&|`')
// A multi-character operator may end in `+` or `-` only if it holds one of these.
const OP_TAIL_OK = /[~!@#%^&|`]/

const NUMBER_RE = /^(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)/
const DOLLAR_TAG_RE = /^\$(?:[A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/

const PUNCT_TYPE = {
  '(': 'paren', ')': 'paren',
  '[': 'bracket', ']': 'bracket',
  '{': 'brace', '}': 'brace',
  ',': 'comma', ';': 'comma',
  '.': 'operator',
}

const isSpace = ch => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v'
const isDigit = ch => ch >= '0' && ch <= '9'

function isIdentStart(ch) {
  if (!ch) return false
  const c = ch.charCodeAt(0)
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c > 127
}

const isIdentPart = ch => isIdentStart(ch) || isDigit(ch) || ch === '$'

// End (exclusive) of a quoted run whose opening quote is at `i`; a doubled
// quote is an escaped one, and with `backslash` so is `\x` (E'…'). -1 when the
// input ends first.
function quotedEnd(s, i, q, backslash) {
  let j = i + 1
  while (j < s.length) {
    const c = s[j]
    if (backslash && c === '\\') { j += 2; continue }
    if (c === q) {
      if (s[j + 1] === q) { j += 2; continue }
      return j + 1
    }
    j++
  }
  return -1
}

// End of a `/* … */` comment starting at `i`. PostgreSQL nests them.
function blockCommentEnd(s, i) {
  let depth = 0
  let j = i
  while (j < s.length) {
    if (s[j] === '/' && s[j + 1] === '*') { depth++; j += 2; continue }
    if (s[j] === '*' && s[j + 1] === '/') {
      depth--
      j += 2
      if (depth === 0) return j
      continue
    }
    j++
  }
  return -1
}

// A name: bare or "quoted" parts joined by `.` with nothing between them, so
// `public."Order Items".id` is one token. `t.*` stops before the dot.
function scanName(s, i) {
  let j = i
  let parts = 0
  for (;;) {
    if (s[j] === '"') {
      const end = quotedEnd(s, j, '"', false)
      if (end < 0) return { end: s.length, parts: parts + 1, bad: true }
      j = end
    } else {
      j++
      while (j < s.length && isIdentPart(s[j])) j++
    }
    parts++
    if (s[j] === '.' && (isIdentStart(s[j + 1]) || s[j + 1] === '"')) { j++; continue }
    return { end: j, parts, bad: false }
  }
}

// Raw scan: every token with its kind, names not yet told apart.
function scan(s) {
  const out = []
  const push = (kind, start, end, extra) => out.push({ kind, start, end, ...extra })
  let i = 0
  while (i < s.length) {
    const start = i
    const ch = s[i]

    if (isSpace(ch)) {
      while (i < s.length && isSpace(s[i])) i++
      push('whitespace', start, i)
      continue
    }

    if (ch === '-' && s[i + 1] === '-') {
      while (i < s.length && s[i] !== '\n') i++
      push('comment', start, i)
      continue
    }

    if (ch === '/' && s[i + 1] === '*') {
      const end = blockCommentEnd(s, i)
      if (end < 0) { i = s.length; push('error', start, i, { unterminated: true }) } else { i = end; push('comment', start, i) }
      continue
    }

    // '…', and the E'…' (backslash escapes), B'…', X'…' and N'…' forms.
    if (ch === "'" || ('eEbBxXnN'.includes(ch) && s[i + 1] === "'")) {
      const quote = ch === "'" ? i : i + 1
      const end = quotedEnd(s, quote, "'", ch === 'e' || ch === 'E')
      if (end < 0) { i = s.length; push('error', start, i, { unterminated: true }) } else { i = end; push('string', start, i) }
      continue
    }

    if (ch === '$') {
      if (isDigit(s[i + 1])) {
        i++
        while (i < s.length && isDigit(s[i])) i++
        push('placeholder', start, i)
        continue
      }
      const tag = DOLLAR_TAG_RE.exec(s.slice(i, i + 64))
      if (tag) {
        const close = s.indexOf(tag[0], i + tag[0].length)
        if (close < 0) { i = s.length; push('error', start, i, { unterminated: true }) } else { i = close + tag[0].length; push('string', start, i) }
        continue
      }
      i++
      push('error', start, i)
      continue
    }

    if (ch === '?') {
      i++
      push('placeholder', start, i)
      continue
    }

    if (isDigit(ch) || (ch === '.' && isDigit(s[i + 1]))) {
      const m = NUMBER_RE.exec(s.slice(i, i + 128))
      i += m ? m[0].length : 1
      push('number', start, i)
      continue
    }

    if (ch === '"' || isIdentStart(ch)) {
      const name = scanName(s, i)
      i = name.end
      if (name.bad) push('error', start, i, { unterminated: true })
      else push('name', start, i, { bare: name.parts === 1 && ch !== '"' })
      continue
    }

    if (ch === ':') {
      i += s[i + 1] === ':' ? 2 : 1
      push('operator', start, i)
      continue
    }

    if (OP_CHARS.has(ch)) {
      let j = i + 1
      // An operator never contains the start of a comment.
      while (j < s.length && OP_CHARS.has(s[j]) && !(s[j] === '-' && s[j + 1] === '-') && !(s[j] === '/' && s[j + 1] === '*')) j++
      // `=-1` is `=` then `-1`: a trailing `+`/`-` is not part of the operator
      // unless the operator holds one of the characters that allow it.
      if (!OP_TAIL_OK.test(s.slice(i, j))) {
        while (j - i > 1 && (s[j - 1] === '+' || s[j - 1] === '-')) j--
      }
      i = j
      push('operator', start, i)
      continue
    }

    if (PUNCT_TYPE[ch]) {
      i++
      push('punctuation', start, i)
      continue
    }

    i++
    push('error', start, i)
  }
  return out
}

/**
 * Highlighting tokens `{ type, value, start, end, kind }` covering `text` end
 * to end: joining every `value` gives back `text` exactly.
 *
 * `type` is an `ex-tok-*` class: 'keyword' | 'function' | 'word' | 'string' |
 * 'number' | 'macro' | 'operator' | 'star' | 'paren' | 'bracket' | 'brace' |
 * 'comma' | 'whitespace' | 'error'. `kind` is the SQL view: 'keyword' |
 * 'function' | 'identifier' | 'string' | 'number' | 'placeholder' |
 * 'operator' | 'punctuation' | 'comment' | 'whitespace' | 'error'.
 */
export function tokenizeSql(text) {
  const s = String(text ?? '')
  let raw
  try {
    raw = scan(s)
  } catch {
    return s ? [{ type: 'error', value: s, start: 0, end: s.length, kind: 'error' }] : []
  }

  const significant = t => t && t.kind !== 'whitespace' && t.kind !== 'comment'
  const nextSig = (i) => {
    let j = i + 1
    while (j < raw.length && !significant(raw[j])) j++
    return raw[j]
  }
  const valueOf = t => s.slice(t.start, t.end)

  const out = []
  let last = null   // the previous significant output token
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i]
    const value = valueOf(r)
    let kind = r.kind
    let type

    switch (r.kind) {
      case 'whitespace':
      case 'comment':
        type = 'whitespace'
        break
      case 'string':
      case 'number':
      case 'error':
        type = r.kind
        break
      case 'placeholder':
        type = 'macro'
        break
      case 'punctuation':
        type = PUNCT_TYPE[value]
        break
      case 'operator': {
        // A `*` where an operand belongs is the wildcard: `count(*)`, `SELECT *`, `t.*`.
        const wildcard = value === '*' && (!last || last.kind === 'keyword' || (last.kind === 'punctuation' && '(,.'.includes(last.value)))
        type = wildcard ? 'star' : 'operator'
        break
      }
      case 'name': {
        const lower = value.toLowerCase()
        const nx = nextSig(i)
        const callFollows = !!nx && nx.kind === 'punctuation' && valueOf(nx) === '('
        if (last && last.kind === 'operator' && last.value === '::') kind = 'keyword'   // a cast's type
        else if (r.bare && KEYWORDS.has(lower)) kind = callFollows && FUNCTION_KEYWORDS.has(lower) ? 'function' : 'keyword'
        else if (callFollows && !(last && last.kind === 'keyword' && NAME_BEFORE_PAREN.has(last.value.toLowerCase()))) kind = 'function'
        else kind = 'identifier'
        type = kind === 'identifier' ? 'word' : kind
        break
      }
      default:
        type = 'error'
    }

    const tok = { type, value, start: r.start, end: r.end, kind }
    if (r.unterminated) tok.unterminated = true
    out.push(tok)
    if (significant(tok)) last = tok
  }
  return out
}
