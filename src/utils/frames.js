/**
 * What a stack frame's name says: whose code it is, and how to write it short.
 * One set of rules per runtime (docs/profiles/DESIGN.md D10), so a Go or a
 * Node.js profile is coloured and labelled as well as a Java one.
 *
 * A name is the profiler's own spelling:
 *   java     com.cubedemo.payment.dao.TransactionDao.save, GangWorker::run
 *   go       github.com/cubedemo/search-service/index.(*Catalog).Query
 *   nodejs   send (notify-service/routes/notify.js), JSON.parse
 *   python   track (analytics/api/events.py)
 */

/**
 * Whose code a frame is, in the order the legend lists them. `hue` is a place
 * in the Browser palette (chartPalette): identity, never a status colour. The
 * six are apart in lightness as well as hue, since they sit side by side.
 */
export const CATEGORIES = [
  { id: 'app', label: 'Your code', hue: 0 },
  { id: 'framework', label: 'Framework', hue: 5 },
  { id: 'client', label: 'Clients and drivers', hue: 2 },
  { id: 'library', label: 'Libraries', hue: 4 },
  { id: 'runtime', label: 'Runtime', hue: 10 },
  { id: 'telemetry', label: 'Logging and tracing', hue: 9 },
]

const starts = (name, list) => list.some(p => name.startsWith(p))
const fileOf = name => name.match(/\(([^()]*)\)$/)?.[1] ?? ''

// The JVM's own threads are C++ and are written Class::method.
const isNative = name => name.includes('::')

function javaCategory(name) {
  if (isNative(name)) return 'runtime'
  if (name.startsWith('com.cubedemo.')) return 'app'
  if (starts(name, ['java.', 'javax.', 'jdk.', 'sun.', 'com.sun.'])) return 'runtime'
  if (starts(name, ['org.springframework.', 'org.apache.tomcat.', 'org.apache.catalina.', 'org.hibernate.'])) return 'framework'
  if (starts(name, ['redis.clients.', 'org.apache.commons.pool2.', 'com.mysql.', 'org.postgresql.', 'com.zaxxer.', 'okhttp3.', 'com.twilio.'])) return 'client'
  if (starts(name, ['datadog.', 'io.micrometer.', 'ch.qos.logback.'])) return 'telemetry'
  return 'library'
}

function goCategory(name) {
  if (name.startsWith('github.com/cubedemo/')) return 'app'
  if (starts(name, ['gopkg.in/DataDog/', 'github.com/tinylib/msgp'])) return 'telemetry'
  if (name.startsWith('go.mongodb.org/')) return 'client'
  if (starts(name, ['github.com/go-chi/', 'net/http.'])) return 'framework'
  // The standard library's import paths have no host, so no dot before a slash.
  return !name.split('/')[0].includes('.') || !name.includes('/') ? 'runtime' : 'library'
}

function nodeCategory(name) {
  const file = fileOf(name)
  if (!file || file.startsWith('node:') || file === 'console.js') return 'runtime'
  if (/^(notify-service|demo-nodejs-service)\//.test(file)) return 'app'
  if (file.startsWith('dd-trace/')) return 'telemetry'
  if (/^(express|body-parser)\//.test(file)) return 'framework'
  if (/^(mongodb|mysql2|bson)\//.test(file)) return 'client'
  return 'library'
}

function pythonCategory(name) {
  const file = fileOf(name)
  if (file.startsWith('analytics/')) return 'app'
  if (file.startsWith('ddtrace/')) return 'telemetry'
  if (/^(flask|gunicorn)\//.test(file)) return 'framework'
  if (file.startsWith('pymysql/')) return 'client'
  if (/^(pandas|jsonschema)\//.test(file)) return 'library'
  return 'runtime'
}

const CATEGORY_OF = { java: javaCategory, go: goCategory, nodejs: nodeCategory, python: pythonCategory }

/** The id of the category a frame belongs to. */
export const categoryOf = (name, runtime) => (CATEGORY_OF[runtime] ?? javaCategory)(name)

/** That category's entry in CATEGORIES. */
export const categoryById = id => CATEGORIES.find(c => c.id === id) ?? null

/* ---------- a Go name's parts ---------- */

// The import path runs to the last slash, and the package to the first dot
// after it: `index` in github.com/…/index.(*Catalog).Query. A major version is
// part of the path and not the package's name: chi, not v5.
function goParts(name) {
  const slash = name.lastIndexOf('/')
  const dot = name.indexOf('.', slash + 1)
  const path = dot < 0 ? name : name.slice(0, dot)
  const rest = dot < 0 ? '' : name.slice(dot + 1)
  const segments = path.split('/')
  const last = segments.at(-1)
  const pkg = /^v\d+$/.test(last) && segments.length > 1 ? segments.at(-2) : last
  // `(*Catalog).Query` or `Value.Set`; `Query.func1` is a closure and not a type's.
  const type = rest.match(/^\(\*?[^)]*\)/)?.[0] ?? rest.match(/^(\w+)\.(?!func\d)/)?.[1] ?? ''
  return { path, pkg, type, func: type ? rest.slice(type.length + 1) : rest }
}

const lastOf = (name, sep) => name.slice(name.lastIndexOf(sep) + 1)
// A package by its last two parts. The last alone is often several packages'
// name: provider, util, json.
const packageEnd = (name, runtime) => name.split(runtime === 'go' ? '/' : '.').slice(-2).join(runtime === 'go' ? '/' : '.')
const upTo = (name, sep) => (name.includes(sep) ? name.slice(0, name.lastIndexOf(sep)) : name)

/* ---------- grouping ---------- */

const GROUP_LABELS = {
  java: ['Method', 'Class', 'Package'],
  go: ['Function', 'Type', 'Package'],
  nodejs: ['Function', 'File', 'Package'],
  python: ['Function', 'File', 'Package'],
}

/** What the three levels of `group_by` are called in a runtime, finest first. */
export const groupLabels = runtime => GROUP_LABELS[runtime] ?? GROUP_LABELS.java

/**
 * A frame's name at a level of `group_by`: 'method' leaves it alone, 'class' is
 * the type or file it is in, 'package' the package. A frame with no such thing
 * (the JVM's own threads, V8's built-ins) falls under the machine that runs it.
 */
export function groupName(name, level, runtime) {
  if (level === 'method') return name
  if (runtime === 'go') {
    const { path, type } = goParts(name)
    return level === 'class' && type ? `${path}.${type}` : path
  }
  if (runtime === 'nodejs' || runtime === 'python') {
    const file = fileOf(name)
    if (!file) return runtime === 'nodejs' ? 'V8' : 'python'
    if (level === 'class') return file
    if (file.startsWith('node:') || file === 'console.js') return 'node'
    return file.split('/')[0].replace(/\.py$/, '')
  }
  if (isNative(name)) return level === 'class' ? name.split('::')[0] : 'libjvm'
  const cls = upTo(name, '.')
  return level === 'class' ? cls : upTo(cls, '.')
}

/* ---------- short names ---------- */

/**
 * The spellings of a frame, longest first: its full name, the end of it a
 * reader knows it by (`TransactionDao.save`, `index.(*Catalog).Query`, `send`)
 * and its last word. A flame graph's label is the first that fits, so what is
 * lost is the front of the name and never the useful end.
 */
export function namesOf(name, runtime, level = 'method') {
  const forms = [name]
  if (level === 'package') {
    forms.push(packageEnd(name, runtime), runtime === 'go' ? goParts(name).pkg : lastOf(name, '.'))
  } else if (level === 'class') {
    if (runtime === 'go') {
      // Spelled as a function of it, so a type is not read as one.
      const { pkg, type } = goParts(`${name}.f`)
      if (type) forms.push(`${pkg}.${type}`, type)
      else forms.push(pkg)
    } else forms.push(lastOf(name, runtime === 'java' ? '.' : '/'))
  } else if (runtime === 'go') {
    const { pkg, type, func } = goParts(name)
    forms.push(`${pkg}.${type ? `${type}.` : ''}${func}`, func || pkg)
  } else if (runtime === 'nodejs' || runtime === 'python') {
    forms.push(name.replace(/ \([^()]*\)$/, ''))
  } else if (isNative(name)) {
    forms.push(name.split('::')[1])
  } else {
    const method = lastOf(name, '.')
    forms.push(`${lastOf(upTo(name, '.'), '.')}.${method}`, method)
  }
  return [...new Set(forms.filter(Boolean))]
}

/** The one of them prose and lists use: `PatternLayout.doLayout`, `crypto.provider`. */
export function shortName(name, runtime, level = 'method') {
  if (level === 'package') return packageEnd(name, runtime)
  if (level === 'method' && isNative(name)) return name
  const forms = namesOf(name, runtime, level)
  return forms[1] ?? forms[0]
}
