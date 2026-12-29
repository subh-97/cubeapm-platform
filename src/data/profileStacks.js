/**
 * The code each profiled service runs, as the stacks its profiler would catch
 * (docs/profiles/DESIGN.md, Appendix A). data/profiles.js turns them into
 * profiles: how much each weighs in a capture is decided there.
 *
 * A stack:
 *   p       the path from the thread's first frame to the leaf, frames split
 *           by `|`
 *   cpu, wall, alloc, heap, goroutine, block, mutex
 *           its weight in a profile of that type, [quiet, at the incident's
 *           worst], relative within its service and type. A type it does not
 *           name never sees it. There is no lock weight: a lock profile is the
 *           `lock` stacks of the wall profile of the same capture
 *   ep      the request it serves, always one of endpointsOf(service); without
 *           it the work is done outside any request
 *   layer   the Latency Drilldown layer its wall time belongs to (redis, mysql,
 *           postgresql, http, app), so one request's profile can follow its own waterfall
 *   lock    it is a wait for a pool
 *   type    what it allocates
 *   obj     the size of one such object in bytes, for Go's object counts
 *
 * The incident is in payment-service's two pool stacks, its reconnects and the
 * exceptions they end in, and in the logging and tracing those cause; the
 * services that call it only wait longer. Nothing here names a system the rest
 * of the demo says these services do not use.
 */

const JREQ = 'java.lang.Thread.run|java.util.concurrent.ThreadPoolExecutor.runWorker|org.apache.tomcat.util.net.NioEndpoint$SocketProcessor.doRun|com.cubedemo.server.HttpServer.dispatch|com.cubedemo.service.RequestHandler.handle|org.springframework.web.servlet.DispatcherServlet.doDispatch|org.springframework.web.method.support.InvocableHandlerMethod.doInvoke|java.lang.reflect.Method.invoke'
const POOL = 'redis.clients.jedis.JedisPool.getResource|redis.clients.jedis.util.Pool.getResource|org.apache.commons.pool2.impl.GenericObjectPool.borrowObject'
const PARK = 'org.apache.commons.pool2.impl.LinkedBlockingDeque.pollFirst|java.util.concurrent.locks.AbstractQueuedSynchronizer$ConditionObject.awaitNanos|jdk.internal.misc.Unsafe.park'
const READ = 'sun.nio.ch.NioSocketImpl.implRead|sun.nio.ch.SocketDispatcher.read0'
const MYSQL = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeQuery|com.mysql.cj.jdbc.ClientPreparedStatement.executeQuery|com.mysql.cj.protocol.a.NativeProtocol.sendQueryPacket'
const MYSQLW = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeUpdate|com.mysql.cj.jdbc.ClientPreparedStatement.executeUpdate|com.mysql.cj.protocol.a.NativeProtocol.sendQueryPacket'
const POSTGRES = 'com.zaxxer.hikari.pool.ProxyPreparedStatement.executeQuery|org.postgresql.jdbc.PgPreparedStatement.executeQuery|org.postgresql.core.v3.QueryExecutorImpl.execute|org.postgresql.core.v3.QueryExecutorImpl.processResults'
const OKHTTP = 'okhttp3.internal.connection.RealCall.execute|okhttp3.internal.http1.Http1ExchangeCodec.readResponseHeaders'
const TLS = 'okhttp3.internal.connection.RealCall.execute|okhttp3.internal.http1.Http1ExchangeCodec.writeRequest|sun.security.ssl.SSLSocketImpl$AppOutputStream.write|sun.security.ssl.SSLCipher$T13GcmWriteCipherGenerator$GcmWriteCipher.encrypt'
const JSONW = 'org.springframework.http.converter.json.AbstractJackson2HttpMessageConverter.writeInternal|com.fasterxml.jackson.databind.ObjectWriter.writeValue|com.fasterxml.jackson.databind.ser.BeanSerializer.serialize'
const JSONR = 'org.springframework.http.converter.json.AbstractJackson2HttpMessageConverter.read|com.fasterxml.jackson.databind.ObjectReader.readValue|com.fasterxml.jackson.databind.deser.BeanDeserializer.deserialize'
const EXC = 'redis.clients.jedis.exceptions.JedisPoolException.<init>|java.lang.Throwable.fillInStackTrace'
const LOGW = 'java.lang.Thread.run|ch.qos.logback.core.AsyncAppenderBase$Worker.run|ch.qos.logback.core.OutputStreamAppender.append'
const AGENT = 'java.lang.Thread.run|datadog.trace.common.writer.TraceProcessingWorker$SerializingHandler.run|datadog.trace.common.writer.PayloadDispatcherImpl.addTrace'
const GC = 'GangWorker::run|G1ParTask::work'
const JIT = 'CompileBroker::compiler_thread_loop|C2Compiler::compile_method'

const HIKARI = 'com.zaxxer.hikari.HikariDataSource.getConnection|com.zaxxer.hikari.pool.HikariPool.getConnection|com.zaxxer.hikari.util.ConcurrentBag.borrow|java.util.concurrent.SynchronousQueue.poll|jdk.internal.misc.Unsafe.park'
// What every JVM here does beside its requests: collecting garbage, compiling,
// shipping spans, and writing the log, a failure's stack trace included.
const jvmBackground = (w) => [
  { p: `${GC}|G1ParScanThreadState::copy_to_survivor_space`, cpu: w.gc },
  { p: `${GC}|G1RemSet::scan_rem_set`, cpu: [w.gc[0] * 0.4, w.gc[1] * 0.5] },
  { p: `${JIT}|PhaseIdealLoop::build_and_optimize`, cpu: [w.jit[0] * 0.6, w.jit[1] * 0.6] },
  { p: `${JIT}|PhaseChaitin::Register_Allocate`, cpu: [w.jit[0] * 0.4, w.jit[1] * 0.4] },
  { p: `${AGENT}|datadog.trace.common.writer.ddagent.TraceMapperV0_5.map`, cpu: w.agent, alloc: [w.agentAlloc[0], w.agentAlloc[1]], type: 'byte[]' },
  { p: `${LOGW}|ch.qos.logback.classic.PatternLayout.doLayout|ch.qos.logback.classic.pattern.ThrowableProxyConverter.throwableProxyToString|java.lang.StringBuilder.append`, cpu: w.logTrace, alloc: w.logTraceAlloc, type: 'char[]' },
  { p: `${LOGW}|ch.qos.logback.core.recovery.ResilientOutputStreamBase.write`, cpu: w.log, alloc: [w.logTraceAlloc[0] * 0.2, w.logTraceAlloc[1] * 0.1], type: 'byte[]' },
]

/* ---------- payment-service ---------- */
const C = 'com.cubedemo.payment.PaymentsController'
// Each endpoint and its controller method. How much of the traffic and of the
// time each takes is data/profiles.js's to look up.
const PAYMENT_ENDPOINTS = [
  ['POST /v1/payments/:id/capture', 'capture'],
  ['GET /v1/payments/:id', 'get'],
  ['POST /v1/payments', 'create'],
  ['PATCH /v1/payments/:id', 'update'],
  ['GET /v1/payments/:id/status', 'status'],
]
const PAY = 'com.cubedemo.payment'
// One request's work; `on` is the endpoints that do it, by EPKEY's letters.
const PAYMENT_WORK = [
  { on: 'cgnus', p: `${PAY}.cache.SessionCache.get|${POOL}|${PARK}`, layer: 'redis', wall: [2.4, 200], lock: true },
  { on: 'cgnus', p: `${PAY}.cache.SessionCache.get|redis.clients.jedis.Jedis.get|redis.clients.jedis.Protocol.read|${READ}`, layer: 'redis', wall: [5.6, 10], cpu: [0.5, 0.5] },
  { on: 'cgnu', p: `${PAY}.cache.SessionCache.get|${POOL}|org.apache.commons.pool2.impl.GenericObjectPool.create|redis.clients.jedis.JedisFactory.makeObject|redis.clients.jedis.Connection.connect|sun.security.ssl.SSLSocketImpl.startHandshake`, layer: 'redis', wall: [0.1, 4], cpu: [0.1, 6.5] },
  { on: 'cgnu', p: `${PAY}.cache.SessionCache.get|redis.clients.jedis.util.Pool.getResource|${EXC}`, layer: 'app', wall: [0.02, 3], cpu: [0.02, 6], alloc: [0.2, 90], type: 'java.lang.Object[]' },
  { on: 'gn', p: `${PAY}.cache.SessionCache.get|${PAY}.session.SessionCodec.decode|com.fasterxml.jackson.databind.ObjectMapper.readValue|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextToken`, layer: 'app', wall: [2, 3], cpu: [2.2, 2.2], alloc: [140, 140], type: 'java.lang.String' },
  { on: 'gs', p: `${PAY}.dao.TransactionDao.findById|${MYSQL}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [15, 22], cpu: [0.4, 0.4] },
  { on: 'gs', p: `${PAY}.dao.TransactionDao.findById|com.mysql.cj.jdbc.result.ResultSetImpl.getObject|com.mysql.cj.result.SqlTimestampValueFactory.createFromTimestamp`, layer: 'app', wall: [1, 1.4], cpu: [1.4, 1.4], alloc: [60, 60], type: 'java.time.LocalDateTime' },
  { on: 'cnu', p: `${PAY}.dao.TransactionDao.save|${MYSQLW}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [26, 40], cpu: [0.5, 0.5] },
  { on: 'cnu', p: `${PAY}.dao.TransactionDao.save|org.springframework.transaction.interceptor.TransactionInterceptor.invoke|com.mysql.cj.jdbc.ConnectionImpl.commit|com.mysql.cj.protocol.a.NativeProtocol.sendCommand|${READ}`, layer: 'mysql', wall: [8, 12], cpu: [0.3, 0.3] },
  { on: 'cgnus', p: `${PAY}.dao.TransactionDao.findById|${HIKARI}`, layer: 'mysql', wall: [0.5, 0.9], lock: true },
  { on: 'cn', p: `${PAY}.gateway.StripeGateway.charge|${OKHTTP}|${READ}`, layer: 'http', wall: [24, 44], cpu: [0.5, 0.5] },
  { on: 'cn', p: `${PAY}.gateway.StripeGateway.charge|${TLS}`, layer: 'app', wall: [1.4, 1.6], cpu: [2.2, 2.2], alloc: [90, 90], type: 'byte[]' },
  { on: 'cn', p: `${PAY}.sms.SmsSender.send|com.twilio.rest.api.v2010.account.MessageCreator.create|com.twilio.http.TwilioRestClient.request|${OKHTTP}|${READ}`, layer: 'http', wall: [18, 32], cpu: [0.4, 0.4] },
  { on: 'cn', p: `${PAY}.risk.RiskScorer.score|${PAY}.risk.FeatureVector.build|java.util.HashMap.resize`, layer: 'app', wall: [2.6, 4], cpu: [3.2, 3.4], alloc: [210, 210], type: 'java.util.HashMap$Node[]' },
  { on: 'cn', p: `${PAY}.risk.RiskScorer.score|${PAY}.risk.GradientModel.predict`, layer: 'app', wall: [3, 4.6], cpu: [4.2, 4.4], alloc: [12, 12], type: 'double[]' },
  { on: 'cgnus', p: `${JSONW}|com.fasterxml.jackson.core.json.UTF8JsonGenerator.writeString`, layer: 'app', wall: [2.4, 4], cpu: [2.6, 2.8], alloc: [160, 170], type: 'byte[]' },
  { on: 'cnu', p: `${JSONR}|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextFieldName`, layer: 'app', wall: [1.6, 2.4], cpu: [1.8, 1.8], alloc: [110, 110], type: 'java.lang.String' },
  { on: 'cgnu', p: `${PAY}.audit.AuditTrail.record|java.security.MessageDigest.digest|sun.security.provider.SHA2.implCompress0`, layer: 'app', wall: [1.2, 1.8], cpu: [1.6, 1.6], alloc: [18, 18], type: 'byte[]' },
]
const EPKEY = { capture: 'c', get: 'g', create: 'n', update: 'u', status: 's' }
const PAYMENT_BG = [
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.LedgerReconciler.match|java.util.TreeMap.getEntry`, cpu: [13.5, 14], alloc: [40, 40], type: 'java.util.TreeMap$Entry' },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.LedgerReconciler.match|java.math.BigDecimal.compareTo`, cpu: [8, 8.2] },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.settlement.LedgerReconciler.run|${PAY}.settlement.StatementParser.parse|java.lang.String.split`, cpu: [8.4, 8.8], alloc: [362, 362], type: 'java.lang.String[]' },
  { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${PAY}.events.WebhookDispatcher.deliver|javax.crypto.Mac.doFinal|com.sun.crypto.provider.HmacCore.engineDoFinal`, cpu: [5.2, 5.6], alloc: [36, 36], type: 'byte[]' },
  { p: `java.lang.Thread.run|io.micrometer.core.instrument.push.PushMeterRegistry.publishSafely|io.micrometer.core.instrument.distribution.TimeWindowPercentileHistogram.accumulate`, cpu: [2.6, 2.7], alloc: [14, 14], type: 'long[]' },
  ...jvmBackground({ gc: [1.5, 4.4], jit: [5, 4.2], agent: [3.4, 7.5], agentAlloc: [46, 90], logTrace: [0.3, 17], logTraceAlloc: [4, 520], log: [1.2, 5.5] }),
]

/* ---------- order-service, shipment-service: one shape, their own classes ---------- */
const jvmService = (o) => {
  const B = `${JREQ}|com.cubedemo.${o.pkg}.${o.ctrl}`
  const work = [
    { m: 'create', p: `com.cubedemo.${o.pkg}.client.PaymentClient.charge|org.springframework.web.client.RestTemplate.doExecute|${OKHTTP}|${READ}`, layer: 'http', wall: o.pay, cpu: [0.5, 0.5] },
    { m: 'create', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.save|${MYSQLW}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [o.db, o.db], cpu: [0.5, 0.5] },
    { m: 'create', p: `${o.hot[0]}`, layer: 'app', wall: [4, 4], cpu: [o.hot[1], o.hot[1]], alloc: [o.hot[2], o.hot[2]], type: o.hot[3] },
    { m: 'create', p: `${JSONR}|com.fasterxml.jackson.core.json.UTF8StreamJsonParser.nextFieldName`, layer: 'app', wall: [2, 2], cpu: [2.4, 2.4], alloc: [120, 120], type: 'java.lang.String' },
    { m: 'create', p: `com.cubedemo.${o.pkg}.client.PaymentClient.charge|com.cubedemo.${o.pkg}.client.RetryPolicy.onFailure|java.lang.Throwable.fillInStackTrace`, layer: 'app', wall: [0.05, 0.6], cpu: [0.05, 1.4], alloc: [0.5, 26], type: 'java.lang.Object[]' },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|${MYSQL}|com.mysql.cj.protocol.a.NativeProtocol.readMessage|${READ}`, layer: 'mysql', wall: [o.db * 0.7, o.db * 0.7], cpu: [0.4, 0.4] },
    { m: 'create', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.save|${HIKARI}`, layer: 'mysql', wall: [0.9, 1.1], lock: true },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|${HIKARI}`, layer: 'mysql', wall: [0.6, 0.7], lock: true },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.CommerceDao.find|${POSTGRES}|${READ}`, layer: 'postgresql', wall: [3, 3], cpu: [0.4, 0.4] },
    { m: 'get', p: `${JSONW}|com.fasterxml.jackson.core.json.UTF8JsonGenerator.writeString`, layer: 'app', wall: [3, 3], cpu: [3.4, 3.4], alloc: [180, 180], type: 'byte[]' },
    { m: 'get', p: `com.cubedemo.${o.pkg}.dao.${o.dao}.findById|org.hibernate.loader.Loader.doQuery|org.hibernate.type.descriptor.java.JavaTypeDescriptor.wrap`, layer: 'app', wall: [2, 2], cpu: [2.8, 2.8], alloc: [95, 95], type: 'java.lang.Object[]' },
  ]
  const eps = { create: `POST ${o.route}`, get: `GET ${o.route}` }
  return [
    ...work.map(({ m, p, ...rest }) => ({ ...rest, p: `${B}.${m}|${p}`, ep: eps[m] })),
    { p: `java.lang.Thread.run|java.util.concurrent.ScheduledThreadPoolExecutor$ScheduledFutureTask.run|${o.job}`, cpu: [o.jobCpu, o.jobCpu], alloc: [114, 114], type: 'java.util.ArrayList' },
    ...jvmBackground({ gc: [0.6, 0.7], jit: [1.6, 1.6], agent: [1.6, 1.8], agentAlloc: [40, 44], logTrace: [0.1, 0.9], logTraceAlloc: [2, 24], log: [0.6, 0.8] }),
  ]
}

/* ---------- Node.js: notify-service, demo-nodejs-service ---------- */
const NREQ = 'processTicksAndRejections (node:internal/process/task_queues)|parserOnIncoming (node:_http_server)|app (express/lib/express.js)|handle (express/lib/router/index.js)|next (express/lib/router/index.js)|handle_request (express/lib/router/layer.js)'
const nodeService = (o) => [
  { p: `${NREQ}|${o.h1}|${o.tpl}`, ep: o.ep1, cpu: [o.w[0], o.w[0]], heap: [9, 9] },
  { p: `${NREQ}|${o.h1}|${o.lib}`, ep: o.ep1, cpu: [o.w[1], o.w[1]], heap: [6, 6] },
  { p: `${NREQ}|${o.h1}|json (express/lib/response.js)|stringify (express/lib/response.js)|JSON.stringify`, ep: o.ep1, cpu: [o.w[2], o.w[2]], heap: [3, 3] },
  { p: `${NREQ}|${o.h2}|${o.db}`, ep: o.ep2, cpu: [o.w[3], o.w[3]], heap: [14, 14] },
  { p: `${NREQ}|${o.h2}|json (express/lib/response.js)|stringify (express/lib/response.js)|JSON.stringify`, ep: o.ep2, cpu: [o.w[4], o.w[4]], heap: [2, 2] },
  { p: `${NREQ}|jsonParser (body-parser/lib/types/json.js)|read (body-parser/lib/read.js)|JSON.parse`, ep: o.ep1, cpu: [o.w[5], o.w[5]], heap: [5, 5] },
  { p: 'processTicksAndRejections (node:internal/process/task_queues)|_flush (dd-trace/packages/dd-trace/src/exporters/agent/writer.js)|encode (dd-trace/packages/dd-trace/src/encode/0.4.js)|_encodeMap (dd-trace/packages/dd-trace/src/encode/0.4.js)', cpu: [o.w[6], o.w[6]], heap: [7, 7] },
  { p: 'Garbage Collection|Scavenge', cpu: [o.w[7], o.w[7]] },
  { p: 'Garbage Collection|Mark-Compact', cpu: [o.w[8], o.w[8]] },
  { p: 'processTimers (node:internal/timers)|listOnTimeout (node:internal/timers)|' + o.timer, cpu: [o.w[9], o.w[9]], heap: [o.cache, o.cache] },
  { p: 'Module._load (node:internal/modules/cjs/loader)|Module._compile (node:internal/modules/cjs/loader)', heap: [22, 22] },
]

/* ---------- Go: search-service ---------- */
const G = 'github.com/cubedemo/search-service'
const GREQ = `net/http.(*conn).serve|net/http.serverHandler.ServeHTTP|github.com/go-chi/chi/v5.(*Mux).ServeHTTP|${G}/middleware.Auth.func1|${G}/server.(*Server).ServeHTTP`
const goService = [
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.(*Catalog).score|${G}/index.bm25`, ep: 'GET /v1/search', cpu: [21, 21], heap: [3, 3], obj: 96 },
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.(*Catalog).score|sort.Slice|sort.insertionSort_func`, ep: 'GET /v1/search', cpu: [9, 9], heap: [2, 2], obj: 48 },
  { p: `${GREQ}|${G}/handler.Search|${G}/index.(*Catalog).Query|${G}/index.tokenize|strings.FieldsFunc|unicode/utf8.DecodeRuneInString`, ep: 'GET /v1/search', cpu: [8, 8], heap: [2.4, 2.4], obj: 32 },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/mongo.(*Collection).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*connection).readWireMessage|internal/poll.(*FD).Read|syscall.Syscall`, ep: 'GET /v1/search', cpu: [9, 9], heap: [4, 4], obj: 4096 },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/mongo.(*Collection).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*connection).readWireMessage|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark`, ep: 'GET /v1/search', goroutine: [3, 3] },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*pool).checkOut|runtime.selectgo`, ep: 'GET /v1/search', cpu: [0.6, 0.6], block: [26, 26] },
  { p: `${GREQ}|${G}/handler.Search|${G}/store.(*Mongo).Find|go.mongodb.org/mongo-driver/bson.Unmarshal|go.mongodb.org/mongo-driver/bson/bsoncodec.(*StructCodec).DecodeValue|reflect.Value.Set`, ep: 'GET /v1/search', cpu: [12, 12], heap: [9, 9], obj: 256 },
  { p: `${GREQ}|${G}/handler.Search|encoding/json.Marshal|encoding/json.structEncoder.encode|runtime.mallocgc`, ep: 'GET /v1/search', cpu: [7, 7], heap: [5, 5], obj: 1024 },
  { p: `${GREQ}|${G}/handler.Search|compress/gzip.(*Writer).Write|compress/flate.(*compressor).deflate`, ep: 'GET /v1/search', cpu: [6, 6], heap: [16, 16], obj: 65536 },
  { p: `${GREQ}|${G}/handler.Search|${G}/cache.(*LRU).Put|sync.(*Mutex).Unlock`, ep: 'GET /v1/search', cpu: [0.8, 0.8], mutex: [34, 34] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/index.(*Trie).Walk|${G}/index.(*Trie).Walk|${G}/index.(*node).child`, ep: 'POST /v1/search', cpu: [6, 6], heap: [1, 1], obj: 64 },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|sync.(*Mutex).Lock|sync.(*Mutex).lockSlow`, ep: 'POST /v1/search', cpu: [1.2, 1.2], block: [38, 38] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|sync.(*Mutex).Unlock`, ep: 'POST /v1/search', cpu: [0.4, 0.4], mutex: [58, 58] },
  { p: `${GREQ}|${G}/handler.SearchBody|${G}/cache.(*LRU).Get|${G}/cache.(*LRU).entry`, ep: 'POST /v1/search', heap: [28, 28], obj: 512 },
  { p: `${G}/index.(*Refresher).Run|${G}/index.(*Refresher).rebuild|${G}/index.(*Catalog).Add|runtime.growslice|runtime.mallocgc`, cpu: [6, 6], heap: [74, 74], obj: 2048 },
  { p: `${G}/index.(*Refresher).Run|${G}/index.(*Refresher).rebuild|${G}/index.(*Catalog).Add|sync.(*RWMutex).Unlock`, cpu: [0.2, 0.2], mutex: [8, 8] },
  { p: `${G}/index.(*Refresher).Run|runtime.selectgo|runtime.gopark`, goroutine: [1, 1], block: [9, 9] },
  { p: 'runtime.gcBgMarkWorker|runtime.gcDrain|runtime.scanobject', cpu: [9, 9] },
  { p: 'runtime.gcBgMarkWorker|runtime.gopark', goroutine: [4, 4] },
  { p: 'runtime.mstart|runtime.schedule|runtime.findRunnable|runtime.netpoll', cpu: [3, 3] },
  { p: 'gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*tracer).worker|gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*payload).push|github.com/tinylib/msgp/msgp.(*Writer).WriteMapStrStr', cpu: [1.7, 1.7], heap: [3, 3], obj: 256 },
  { p: 'gopkg.in/DataDog/dd-trace-go.v1/ddtrace/tracer.(*tracer).worker|runtime.selectgo|runtime.gopark', goroutine: [6, 6], block: [14, 14] },
  { p: 'net/http.(*conn).serve|net/http.(*connReader).backgroundRead|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark', goroutine: [64, 64] },
  { p: 'net/http.(*conn).serve|bufio.(*Reader).Peek|internal/poll.(*FD).Read|internal/poll.runtime_pollWait|runtime.gopark', goroutine: [41, 41], heap: [5, 5], obj: 4096 },
  { p: 'go.mongodb.org/mongo-driver/x/mongo/driver/topology.(*Server).update|runtime.selectgo|runtime.gopark', goroutine: [9, 9], block: [13, 13] },
]

/* ---------- Python: analytics-service ---------- */
const P = 'run (threading.py)|_worker (concurrent/futures/thread.py)|handle (gunicorn/workers/gthread.py)|wsgi_app (flask/app.py)|full_dispatch_request (flask/app.py)|dispatch_request (flask/app.py)'
const pyService = [
  { p: `${P}|track (analytics/api/events.py)|validate (analytics/schema.py)|iter_errors (jsonschema/validators.py)|descend (jsonschema/validators.py)`, ep: 'POST /v1/analytics', cpu: [19, 19], layer: 'app', wall: [2.0, 2.0] },
  { p: `${P}|track (analytics/api/events.py)|loads (json/__init__.py)|raw_decode (json/decoder.py)`, ep: 'POST /v1/analytics', cpu: [9, 9], layer: 'app', wall: [0.9, 0.9] },
  { p: `${P}|track (analytics/api/events.py)|insert_batch (analytics/store.py)|execute (pymysql/cursors.py)|_read_bytes (pymysql/connections.py)|readinto (socket.py)`, ep: 'POST /v1/analytics', cpu: [4, 4], layer: 'mysql', wall: [6.4, 6.4] },
  { p: `${P}|track (analytics/api/events.py)|insert_batch (analytics/store.py)|mogrify (pymysql/cursors.py)|escape_string (pymysql/converters.py)`, ep: 'POST /v1/analytics', cpu: [13, 13], layer: 'app', wall: [1.3, 1.3] },
  { p: `${P}|report (analytics/api/reports.py)|rollup (analytics/aggregates.py)|groupby (pandas/core/frame.py)|agg (pandas/core/groupby/generic.py)|_cython_agg_general (pandas/core/groupby/groupby.py)`, ep: 'GET /v1/analytics', cpu: [17, 17], layer: 'app', wall: [1.7, 1.7] },
  { p: `${P}|report (analytics/api/reports.py)|rollup (analytics/aggregates.py)|read_sql (pandas/io/sql.py)|_read_bytes (pymysql/connections.py)|readinto (socket.py)`, ep: 'GET /v1/analytics', cpu: [3, 3], layer: 'mysql', wall: [3.1, 3.1] },
  { p: `${P}|report (analytics/api/reports.py)|jsonify (flask/json/__init__.py)|iterencode (json/encoder.py)`, ep: 'GET /v1/analytics', cpu: [9, 9], layer: 'app', wall: [0.9, 0.9] },
  { p: 'run (threading.py)|flush (analytics/buffer.py)|compress (gzip.py)', cpu: [7, 7] },
  { p: 'run (threading.py)|periodic (ddtrace/internal/periodic.py)|_encode (ddtrace/internal/writer/writer.py)', cpu: [5, 5] },
]

/**
 * Each profiled service's stacks, built when first asked for. The keys are the
 * services that run a profiler.
 */
export const STACKS = {
  'payment-service': () => {
    const out = []
    for (const [ep, m] of PAYMENT_ENDPOINTS) {
      const k = EPKEY[m]
      for (const w of PAYMENT_WORK) {
        if (!w.on.includes(k)) continue
        const { on: _on, ...work } = w
        out.push({ ...work, p: `${JREQ}|${C}.${m}|${w.p}`, ep })
      }
    }
    return [...out, ...PAYMENT_BG]
  },
  'order-service': () => jvmService({ pkg: 'order', ctrl: 'OrderController', dao: 'OrderDao', route: '/v1/order', pay: [30, 142], db: 26, hot: ['com.cubedemo.order.pricing.PriceEngine.quote|com.cubedemo.order.pricing.RuleSet.apply|java.util.stream.ReferencePipeline.collect', 5.5, 150, 'java.util.ArrayList'], job: 'com.cubedemo.order.sync.InventorySync.run|com.cubedemo.order.sync.InventorySync.reconcile|java.util.HashMap.putVal', jobCpu: 5.9 }),
  'shipment-service': () => jvmService({ pkg: 'shipment', ctrl: 'ShipmentController', dao: 'ShipmentDao', route: '/v1/shipment', pay: [26, 100], db: 22, hot: ['com.cubedemo.shipment.route.RoutePlanner.plan|com.cubedemo.shipment.route.RoutePlanner.relax|java.util.PriorityQueue.siftDown', 7, 90, 'java.util.PriorityQueue'], job: 'com.cubedemo.shipment.track.CarrierPoller.run|com.cubedemo.shipment.track.CarrierPoller.parse|java.util.regex.Pattern$Loop.match', jobCpu: 4.6 }),
  'notify-service': () => nodeService({ h1: 'send (notify-service/routes/notify.js)', h2: 'bulkSync (notify-service/routes/notify.js)', ep1: 'POST /v1/notify', ep2: 'POST /v1/notify/bulk-sync', tpl: 'render (notify-service/templates/render.js)|compile (handlebars/dist/cjs/handlebars/compiler/compiler.js)', lib: 'sign (notify-service/lib/webhook.js)|Hmac.update (node:internal/crypto/hash)', db: 'find (mongodb/lib/collection.js)|deserialize (bson/lib/bson.cjs)|deserializeObject (bson/lib/bson.cjs)', timer: 'drain (notify-service/queue/outbox.js)', cache: 11, w: [24, 13, 11, 14, 6, 9, 7, 6, 3, 7] }),
  'demo-nodejs-service': () => nodeService({ h1: 'addItem (demo-nodejs-service/routes/cart.js)', h2: 'getCart (demo-nodejs-service/routes/cart.js)', ep1: 'POST /v1/cart', ep2: 'GET /v1/cart', tpl: 'totals (demo-nodejs-service/lib/totals.js)|reduce (demo-nodejs-service/lib/totals.js)', lib: 'log (console.js)|formatWithOptions (node:internal/util/inspect)', db: 'query (mysql2/lib/connection.js)|parse (mysql2/lib/packets/packet.js)', timer: 'heartbeat (demo-nodejs-service/server.js)', cache: 4, w: [12, 16, 9, 15, 7, 8, 14, 6, 3, 10] }),
  'search-service': () => goService,
  'analytics-service': () => pyService,
}
