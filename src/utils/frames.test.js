// What a frame's name says: its category, its levels of grouping and its short
// spellings, by example in each runtime, and over every frame the demo has.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORIES, categoryById, categoryOf, groupLabels, groupName, namesOf, shortName } from './frames'
import { STACKS } from '@/data/profileStacks'

const RUNTIME_OF = {
  'payment-service': 'java', 'order-service': 'java', 'shipment-service': 'java',
  'notify-service': 'nodejs', 'demo-nodejs-service': 'nodejs', 'search-service': 'go', 'analytics-service': 'python',
}
const frames = Object.entries(STACKS).flatMap(([service, make]) => (
  [...new Set(make().flatMap(s => s.p.split('|')))].map(name => ({ name, runtime: RUNTIME_OF[service] }))
))

test('whose code a frame is, by example', () => {
  const table = {
    java: {
      'com.cubedemo.payment.dao.TransactionDao.save': 'app',
      'org.springframework.web.servlet.DispatcherServlet.doDispatch': 'framework',
      'org.apache.tomcat.util.net.NioEndpoint$SocketProcessor.doRun': 'framework',
      'org.hibernate.internal.SessionImpl.flush': 'framework',
      'redis.clients.jedis.JedisPool.getResource': 'client',
      'org.apache.commons.pool2.impl.GenericObjectPool.borrowObject': 'client',
      'com.mysql.cj.jdbc.ClientPreparedStatement.executeQuery': 'client',
      'com.fasterxml.jackson.databind.ObjectWriter.writeValue': 'library',
      'java.lang.StringBuilder.append': 'runtime',
      'sun.nio.ch.SocketDispatcher.read0': 'runtime',
      'com.sun.crypto.provider.HmacCore.engineDoFinal': 'runtime',
      'G1ParTask::work': 'runtime',
      'ch.qos.logback.classic.PatternLayout.doLayout': 'telemetry',
      'datadog.trace.common.writer.PayloadDispatcherImpl.addTrace': 'telemetry',
    },
    go: {
      'github.com/cubedemo/search-service/index.(*Catalog).Query': 'app',
      'net/http.(*conn).serve': 'framework',
      'github.com/go-chi/chi/v5.(*Mux).ServeHTTP': 'framework',
      'go.mongodb.org/mongo-driver/mongo.(*Collection).Find': 'client',
      'github.com/google/uuid.New': 'library',
      'runtime.gopark': 'runtime',
      'encoding/json.Marshal': 'runtime',
      'gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*tracer).worker': 'telemetry',
      'github.com/tinylib/msgp/msgp.(*Writer).WriteMapStrStr': 'telemetry',
    },
    nodejs: {
      'send (notify-service/routes/notify.js)': 'app',
      'handle (express/lib/router/index.js)': 'framework',
      'query (mysql2/lib/connection.js)': 'client',
      'compile (handlebars/dist/cjs/handlebars/compiler/compiler.js)': 'library',
      'JSON.parse': 'runtime',
      'Garbage Collection': 'runtime',
      'listOnTimeout (node:internal/timers)': 'runtime',
      'log (console.js)': 'runtime',
      '_flush (dd-trace/packages/dd-trace/src/exporters/agent/writer.js)': 'telemetry',
    },
    python: {
      'track (analytics/api/events.py)': 'app',
      'wsgi_app (flask/app.py)': 'framework',
      'execute (pymysql/cursors.py)': 'client',
      'groupby (pandas/core/frame.py)': 'library',
      'loads (json/__init__.py)': 'runtime',
      'periodic (ddtrace/internal/periodic.py)': 'telemetry',
    },
  }
  for (const [runtime, names] of Object.entries(table)) {
    for (const [name, id] of Object.entries(names)) assert.equal(categoryOf(name, runtime), id, name)
  }
})

test('every frame of the demo has a category, and only known libraries fall to Libraries', () => {
  const libraries = new Set()
  for (const { name, runtime } of frames) {
    const id = categoryOf(name, runtime)
    assert.ok(categoryById(id), `${name}: ${id}`)
    if (id === 'library') libraries.add(name.replace(/^.* \(/, '').split(/[./]/).slice(0, 2).join('.'))
  }
  for (const root of libraries) assert.match(root, /^(com\.fasterxml|org\.mvel2|org\.quartz|com\.google|handlebars|jsonschema|pandas|github\.com|org\.apache)/, root)
  assert.equal(new Set(CATEGORIES.map(c => c.hue)).size, CATEGORIES.length)
  assert.equal(categoryById('nothing'), null)
})

test('the three levels of grouping, in the runtime\'s own words', () => {
  const at = (name, runtime) => ['method', 'class', 'package'].map(level => groupName(name, level, runtime))
  assert.deepEqual(at('com.cubedemo.payment.dao.TransactionDao.save', 'java'),
    ['com.cubedemo.payment.dao.TransactionDao.save', 'com.cubedemo.payment.dao.TransactionDao', 'com.cubedemo.payment.dao'])
  assert.deepEqual(at('GangWorker::run', 'java'), ['GangWorker::run', 'GangWorker', 'libjvm'])
  assert.deepEqual(at('github.com/cubedemo/search-service/index.(*Catalog).Query', 'go').slice(1),
    ['github.com/cubedemo/search-service/index.(*Catalog)', 'github.com/cubedemo/search-service/index'])
  assert.deepEqual(at('net/http.serverHandler.ServeHTTP', 'go').slice(1), ['net/http.serverHandler', 'net/http'])
  assert.deepEqual(at('runtime.gopark', 'go').slice(1), ['runtime', 'runtime'])
  assert.deepEqual(at('main.run.func1', 'go').slice(1), ['main', 'main'])
  assert.deepEqual(at('send (notify-service/routes/notify.js)', 'nodejs').slice(1), ['notify-service/routes/notify.js', 'notify-service'])
  assert.deepEqual(at('listOnTimeout (node:internal/timers)', 'nodejs').slice(1), ['node:internal/timers', 'node'])
  assert.deepEqual(at('JSON.parse', 'nodejs').slice(1), ['V8', 'V8'])
  assert.deepEqual(at('track (analytics/api/events.py)', 'python').slice(1), ['analytics/api/events.py', 'analytics'])
  assert.deepEqual(at('readinto (socket.py)', 'python').slice(1), ['socket.py', 'socket'])
  assert.deepEqual(['java', 'go', 'nodejs', 'python'].map(r => groupLabels(r)[1]), ['Class', 'Type', 'File', 'File'])
})

test('a name is shortened from the front, so its useful end is what is kept', () => {
  assert.deepEqual(namesOf('com.cubedemo.payment.dao.TransactionDao.save', 'java'),
    ['com.cubedemo.payment.dao.TransactionDao.save', 'TransactionDao.save', 'save'])
  assert.deepEqual(namesOf('github.com/go-chi/chi/v5.(*Mux).ServeHTTP', 'go'),
    ['github.com/go-chi/chi/v5.(*Mux).ServeHTTP', 'chi.(*Mux).ServeHTTP', 'ServeHTTP'])
  assert.deepEqual(namesOf('send (notify-service/routes/notify.js)', 'nodejs'), ['send (notify-service/routes/notify.js)', 'send'])
  assert.deepEqual(namesOf('Garbage Collection', 'nodejs'), ['Garbage Collection'])
  assert.deepEqual(namesOf('G1ParTask::work', 'java'), ['G1ParTask::work', 'work'])
  assert.deepEqual(namesOf('com.cubedemo.payment.dao', 'java', 'package'), ['com.cubedemo.payment.dao', 'payment.dao', 'dao'])
  assert.deepEqual(namesOf('com.cubedemo.payment.dao.TransactionDao', 'java', 'class').at(-1), 'TransactionDao')
  assert.equal(shortName('ch.qos.logback.classic.PatternLayout.doLayout', 'java'), 'PatternLayout.doLayout')
  assert.equal(shortName('G1ParTask::work', 'java'), 'G1ParTask::work')
  assert.equal(shortName('com.sun.crypto.provider', 'java', 'package'), 'crypto.provider')
  assert.equal(shortName('java.util', 'java', 'package'), 'java.util')
  assert.equal(shortName('github.com/cubedemo/search-service/index', 'go', 'package'), 'search-service/index')
  assert.equal(shortName('encoding/json.structEncoder', 'go', 'class'), 'json.structEncoder')
  assert.equal(shortName('JSON.parse', 'nodejs'), 'JSON.parse')
  for (const { name, runtime } of frames) {
    for (const level of ['method', 'class', 'package']) {
      const forms = namesOf(groupName(name, level, runtime), runtime, level)
      forms.forEach((f, i) => { if (i) assert.ok(f.length < forms[i - 1].length || forms.length === new Set(forms).size, `${name}: ${forms}`) })
      assert.ok(forms.every(Boolean) && shortName(groupName(name, level, runtime), runtime, level))
    }
  }
})

test('no two packages of a service are written alike', () => {
  for (const service of Object.keys(STACKS)) {
    const runtime = RUNTIME_OF[service]
    const packages = new Set(STACKS[service]().flatMap(s => s.p.split('|')).map(name => groupName(name, 'package', runtime)))
    const said = [...packages].map(name => shortName(name, runtime, 'package'))
    assert.equal(new Set(said).size, said.length, `${service}: ${said.filter((n, i) => said.indexOf(n) !== i)}`)
  }
})
