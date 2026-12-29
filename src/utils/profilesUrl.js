import { chipsToString } from '@/components/QueryBuilder'
import { tryParseConditions, splitQuery } from '@/utils/rawQuery'
import { concatWithAnd, hasTopLevelOr, isGroup } from '@/utils/queryTree'
import { encodeValue } from '@/utils/searchParams'
import { profileUrl, routeUrl } from '@/utils/route'
import { oneOf, paramsOf, text, timeIn } from '@/utils/urlParams'

/**
 * The query strings of the three Profiles pages (docs/profiles/DESIGN.md 4):
 * the list, one profile, and two compared. Their paths are route.js's.
 *
 * Production's keys and values, so a link copied out of it opens the same
 * profiles; `sort`, `zoom` and `per` are this app's own. As on the Browser page
 * (utils/browserUrl.js) the URL is the only copy: a page parses its search on
 * every render and corrects it to the one spelling written here, so parsing a
 * printed address prints it again. A state's keys are the address's own names.
 *
 * It knows no profiles: what a value has to be one of (a profile's sample
 * types) is passed in, so a page that only links here does not load any.
 */

const hex = (v, len) => {
  const s = text(v).toLowerCase()
  return s.length === len && /^[0-9a-f]+$/.test(s) ? s : ''
}
const toSearch = parts => (parts.length ? `?${parts.join('&')}` : '')

/* ============ The list's filter ============ */

/** The fields of the filter rail, in its order. */
export const PROFILE_RAIL_FIELDS = ['service', 'profile.source', 'profile.runtime', 'profile.type', 'host.name']

const FIELD = '[^\\s(){},|:!=~"\'*]+'
const at = (source, flags = 'y') => new RegExp(source, flags)

// Production's spellings the bar here does not read, and the ones it does. Each
// is tried where a term starts, outside quotes, brackets of values and stream
// selectors, so a value that happens to hold one of them is left as it is.
const SPELLINGS = [
  { from: at(`not\\s+(${FIELD}):in\\s*\\(`, 'iy'), to: f => `${f} not_in (`, list: true },
  { from: at(`not\\s+(${FIELD}):=`, 'iy'), to: f => `${f}!=` },
  { from: at(`not\\s+(${FIELD}):~`, 'iy'), to: f => `${f}!~` },
  { from: at(`(${FIELD}):in\\s*\\(`), to: f => `${f} in (`, list: true },
  { from: at(`(${FIELD}):!=`), to: f => `${f}!=` },
  { from: at(`(${FIELD}):!~`), to: f => `${f}!~` },
  { from: at(`(${FIELD}\\s+(?:not_in|not in|in)\\s*\\()`, 'iy'), to: whole => whole, list: true },
]
// A word or a quoted phrase standing alone searches the profile's own text: a
// word anywhere in it, as one typed in the bar does (`payment` finds
// payment-service), a phrase as whole words.
const LONE_WORD = at(`(${FIELD})(\\*?)(?=$|[\\s)|])`)
const LONE_PHRASE = at('("(?:[^"\\\\]|\\\\.)*")(\\*?)(?=$|[\\s)|])')
const KEYWORDS = new Set(['and', 'or', 'not'])

// The end of a quoted run opening at `i`, or of a bracketed one, quotes inside
// it included. An unclosed one runs to the end, for the parser to complain of.
function endOfQuote(s, i) {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') j++
    else if (s[j] === s[i]) return j + 1
  }
  return s.length
}
function endOfBracket(s, i, close) {
  for (let j = i; j < s.length; j++) {
    if (s[j] === '"' || s[j] === "'") j = endOfQuote(s, j) - 1
    else if (s[j] === close) return j + 1
  }
  return s.length
}

/** A query in production's spellings, rewritten in the ones the bar here reads: a link's, or one pasted into the bar. */
export function translateQuery(query) {
  let out = ''
  let i = 0
  const match = re => { re.lastIndex = i; return re.exec(query) }
  while (i < query.length) {
    const c = query[i]
    if (i === 0 || /[\s(]/.test(query[i - 1])) {
      const spelling = SPELLINGS.map(s => ({ ...s, m: match(s.from) })).find(s => s.m)
      if (spelling) {
        out += spelling.to(spelling.m[1])
        i += spelling.m[0].length
        if (spelling.list) {
          const end = endOfBracket(query, i, ')')
          out += query.slice(i, end)
          i = end
        }
        continue
      }
      const word = match(LONE_WORD)
      if (word && !KEYWORDS.has(word[1].toLowerCase())) {
        out += word[2] ? `_msg:${word[0]}` : `_msg:*${word[1]}*`
        i += word[0].length
        continue
      }
      const phrase = match(LONE_PHRASE)
      if (phrase) {
        out += `_msg:${phrase[0]}`
        i += phrase[0].length
        continue
      }
    }
    const end = c === '"' || c === "'" ? endOfQuote(query, i) : c === '{' ? endOfBracket(query, i, '}') : i + 1
    out += query.slice(i, end)
    i = end
  }
  return out
}

const dropConnector = ({ connector: _connector, ...node }) => node
const valuesOf = v => (Array.isArray(v) ? v : [...(v ?? [])]).map(String).filter(Boolean)

// Conditions the rail can show as ticks go to the rail. Only where that says
// the same thing: a term of its own at the top level, all of them AND-ed, and
// only the first on its field, because two ticks on one field mean either and
// two conditions mean both. Reading and printing share it: a condition typed in
// the bar and its tick after a reload have to be one address.
function onRail({ filters = {}, chips = [] }) {
  const ticks = new Map(PROFILE_RAIL_FIELDS.map(f => [f, valuesOf(filters[f])]))
  let rest = chips
  if (!hasTopLevelOr(chips)) {
    rest = []
    for (const chip of chips) {
      const values = !isGroup(chip) && (chip.op === 'eq' || chip.op === 'in') ? [chip.value].flat().map(String) : []
      if (values.length && values.every(Boolean) && ticks.get(chip.field)?.length === 0) ticks.set(chip.field, [...new Set(values)])
      else rest.push(rest.length ? chip : dropConnector(chip))
    }
  }
  return { ticks: [...ticks].filter(([, values]) => values.length), rest }
}

// The rail holds its ticks as Sets, by field (TracesView).
const asSets = ticks => Object.fromEntries(ticks.map(([field, values]) => [field, new Set(values)]))

const literal = v => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const tickText = ([field, values]) => (values.length === 1
  ? `${field}:=${literal(values[0])}`
  : `${field}:in(${values.map(literal).join(',')})`)

// chipsToString opens with a `{service="…"}` stream selector when it can, which
// is only read at the very start of a query and these may follow the ticks. As
// a group's children they are written as plain terms.
const termsText = chips => (chips.length ? chipsToString([{ kind: 'group', children: chips }]).slice(1, -1) : '')

/**
 * The rail's ticks and the bar's conditions as the one query production writes:
 * the ticks first, in the rail's order, then the conditions, in brackets if
 * they hold an OR the ticks would otherwise fall into. '' when there are none.
 */
export function profilesQuery({ filters, chips } = {}) {
  const { ticks, rest } = onRail({ filters, chips })
  const terms = termsText(rest)
  const bracketed = ticks.length && hasTopLevelOr(rest) ? `(${terms})` : terms
  return [...ticks.map(tickText), bracketed].filter(Boolean).join(' ')
}

/**
 * Production's query → `{ filters, chips, error }`: the rail's ticks as
 * `{ field: Set }`, the bar's conditions, and null or the reason it could not
 * be read, in which case nothing is filtered.
 */
export function fromProductionQuery(query) {
  const nothing = error => ({ filters: {}, chips: [], error })
  const said = text(query)
  if (!said || said === '*') return nothing(null)
  const ours = translateQuery(said)
  if (splitQuery(ours).pipeText) return nothing('Profiles has no pipe stages.')
  const { ok, chips, error } = tryParseConditions(ours)
  if (!ok) return nothing(error)
  const { ticks, rest } = onRail({ chips })
  return { filters: asSets(ticks), chips: rest, error: null }
}

/* ============ The list ============ */

/** What the list sorts by; `-` in front turns it round. */
export const PROFILE_SORTS = ['time', 'change', 'total', 'samples', 'size']
const DEFAULT_PROFILE_SORT = Object.freeze({ key: 'time', dir: 'desc' })

// The keys production's links used before `query`, and the field each filtered.
const OLDER_KEYS = [['services', 'service'], ['runtimes', 'profile.runtime'], ['profile_types', 'profile.type'], ['trace_id', 'trace_id']]
const commaList = v => [...new Set(text(v).split(',').map(text).filter(Boolean))]

/**
 * The list's search → `{ filters, chips, sort, time, error }`. `filters` and
 * `chips` are the explorer's own state (TracesView); `time` is the range the link
 * carries (utils/urlParams.js `timeIn`), to give App once, or null; `error` says
 * why a query was not applied.
 */
export function parseProfilesSearch(search = '') {
  const params = paramsOf(search)
  const { filters, chips, error } = fromProductionQuery(params.get('query'))
  const older = OLDER_KEYS.flatMap(([key, field]) => {
    const values = commaList(params.get(key))
    return values.length ? [values.length === 1 ? { field, op: 'eq', value: values[0] } : { field, op: 'in', value: values }] : []
  }).map((chip, i) => (i ? { connector: 'AND', ...chip } : chip))
  // They come first: concatWithAnd brackets an OR in what it adds, so theirs
  // stays a filter of its own beside a query that holds one.
  const { ticks, rest } = onRail({ filters, chips: concatWithAnd(older, chips) })
  const asked = text(params.get('sort'))
  const key = asked.replace(/^-/, '')
  return {
    filters: asSets(ticks),
    chips: rest,
    sort: PROFILE_SORTS.includes(key) ? { key, dir: asked.startsWith('-') ? 'asc' : 'desc' } : { ...DEFAULT_PROFILE_SORT },
    time: timeIn(params),
    error,
  }
}

/** State → the list's search string; no filter and newest first is ''. */
export function profilesSearch({ filters, chips, sort } = {}) {
  const parts = []
  const query = profilesQuery({ filters, chips })
  if (query) parts.push(`query=${encodeValue(query)}`)
  const { key, dir } = sort ?? DEFAULT_PROFILE_SORT
  if (PROFILE_SORTS.includes(key) && !(key === DEFAULT_PROFILE_SORT.key && dir !== 'asc')) parts.push(`sort=${dir === 'asc' ? '-' : ''}${key}`)
  return toSearch(parts)
}

export const profilesUrl = state => routeUrl({ view: 'profiles' }) + profilesSearch(state)

/**
 * The list on one service, host or type, for a link from another page: the
 * address openLink({ view: 'profiles', service, host, type }) goes to.
 */
export const profilesOfUrl = ({ service, host, type } = {}) => profilesUrl({
  filters: { service: service ? [service] : [], 'host.name': host ? [host] : [], 'profile.type': type ? [type] : [] },
})

/* ============ One profile ============ */

// The first of each is the default, and is left out of the address.
// `jvm-health` was a view of production's; like any other word it is no longer
// one, and opens the flame graph.
export const PROFILE_VIEWS = ['flame', 'top', 'sandwich']
export const FLAME_VIEWS = ['full', 'only-my-code', 'libraries', 'infrastructure']
export const FLAME_COLORS = ['library', 'heatmap', 'function']
export const GROUP_BYS = ['method', 'class', 'package']

// The frames that carry no endpoint, as production names them in the list.
export const NO_ENDPOINT = '__none__'

const TREE_KEYS = ['group_by', 'sample_type', 'endpoint']

// A profile's first sample type is what it opens on, so naming it says nothing.
// Without the profile's list a type is kept as written.
const sampleTypeOf = (v, types) => {
  const asked = text(v)
  return types && (asked === types[0] || !types.includes(asked)) ? '' : asked
}

const writer = () => {
  const parts = []
  const put = (key, value) => { if (value) parts.push(`${key}=${encodeValue(value)}`) }
  return { parts, put, choose: (key, list, value) => { if (oneOf(list, value, list[0]) !== list[0]) put(key, value) } }
}

/**
 * A profile's search → `{ sample_type, view, function_search, flame_view,
 * flame_color, group_by, endpoint, focus, zoom, trace_id }`. `sampleTypes` is
 * what the profile holds, its first one first; '' is that one. `endpoint` is a
 * list. `zoom` and `trace_id` are ids, and '' unless they look like one.
 */
export function parseProfileSearch(search = '', sampleTypes = null) {
  const params = paramsOf(search)
  return {
    sample_type: sampleTypeOf(params.get('sample_type'), sampleTypes),
    view: oneOf(PROFILE_VIEWS, params.get('view'), PROFILE_VIEWS[0]),
    function_search: text(params.get('function_search')),
    flame_view: oneOf(FLAME_VIEWS, params.get('flame_view'), FLAME_VIEWS[0]),
    flame_color: oneOf(FLAME_COLORS, params.get('flame_color'), FLAME_COLORS[0]),
    group_by: oneOf(GROUP_BYS, params.get('group_by'), GROUP_BYS[0]),
    endpoint: commaList(params.get('endpoint')),
    focus: text(params.get('focus')),
    zoom: hex(params.get('zoom'), 8),
    trace_id: hex(params.get('trace_id'), 32),
  }
}

export function profileSearch(state = {}, sampleTypes = null) {
  const { parts, put, choose } = writer()
  put('sample_type', sampleTypeOf(state.sample_type, sampleTypes))
  choose('view', PROFILE_VIEWS, state.view)
  put('function_search', text(state.function_search))
  choose('flame_view', FLAME_VIEWS, state.flame_view)
  choose('flame_color', FLAME_COLORS, state.flame_color)
  choose('group_by', GROUP_BYS, state.group_by)
  put('endpoint', valuesOf(state.endpoint).join(','))
  put('focus', text(state.focus))
  put('zoom', hex(state.zoom, 8))
  put('trace_id', hex(state.trace_id, 32))
  return toSearch(parts)
}

/** A profile, opened as `state` says: openLink({ view: 'profile', id, traceId }). */
export const profilePageUrl = (id, state) => profileUrl(id) + profileSearch(state)

/**
 * A change to a profile's or a diff's state. The zoomed frame is an address
 * inside one tree, so what draws another tree lets go of it.
 */
export const profileWith = (state, change) => ({
  ...state,
  ...(TREE_KEYS.some(key => key in change) ? { zoom: '' } : null),
  ...change,
})

/**
 * The search string that goes along to another capture: how the reader is
 * looking, and not what they were looking at in this one.
 */
export const captureSearch = ({ view, sample_type, flame_view, flame_color, group_by } = {}) =>
  profileSearch({ view, sample_type, flame_view, flame_color, group_by })

/* ============ Two profiles compared ============ */

/** As recorded, or divided by the requests each served. */
export const DIFF_PER_REQUEST = 'request'

/**
 * The comparison's search → `{ baseline, head, sample_type, function_search,
 * zoom, group_by, per }`; the two ids are '' until they are picked.
 */
export function parseProfileDiffSearch(search = '', sampleTypes = null) {
  const params = paramsOf(search)
  return {
    baseline: text(params.get('baseline')),
    head: text(params.get('head')),
    sample_type: sampleTypeOf(params.get('sample_type'), sampleTypes),
    function_search: text(params.get('function_search')),
    zoom: hex(params.get('zoom'), 8),
    group_by: oneOf(GROUP_BYS, params.get('group_by'), GROUP_BYS[0]),
    per: params.get('per') === DIFF_PER_REQUEST ? DIFF_PER_REQUEST : '',
  }
}

export function profileDiffSearch(state = {}, sampleTypes = null) {
  const { parts, put, choose } = writer()
  put('baseline', text(state.baseline))
  put('head', text(state.head))
  put('sample_type', sampleTypeOf(state.sample_type, sampleTypes))
  put('function_search', text(state.function_search))
  put('zoom', hex(state.zoom, 8))
  choose('group_by', GROUP_BYS, state.group_by)
  if (state.per === DIFF_PER_REQUEST) put('per', DIFF_PER_REQUEST)
  return toSearch(parts)
}

/** Two profiles compared, `state` being the rest of the comparison's. */
export const profileDiffUrl = (baseline, head, state) =>
  routeUrl({ view: 'profileDiff' }) + profileDiffSearch({ ...state, baseline, head })
