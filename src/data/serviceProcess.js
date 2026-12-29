// The process each service runs as: its host, its container and its runtime.
//
// A trace's resource tags and a profile's facts describe the same process, so
// both read it here, and so does every page that makes spans of its own (Errors,
// Browser, Slow Requests, Explore). The hosts are the ones Infrastructure names
// (serviceCalls.js, and runtimeHosts.js for the four JVMs of payment-service);
// the languages are services.js's; the Java version is the one the Logs records
// carry.
//
// cubedemo-web is only a trace's: it runs no profiler and no other page gives
// it a host, so its spans keep the pods they always had.

import { BASE_TIME } from './timeWindow'
import { services } from './services'
import { hostOf } from './serviceCalls'
import { RUNTIME_HOSTS, livesOf } from './runtimeHosts'
import { fnv1a } from '@/utils/flame'

const BASE_SEC = Math.floor(BASE_TIME.getTime() / 1000)
const PAYMENT = 'payment-service'
const WEB_PODS = ['cubedemo-prod-eks-5b8c9d2e1f-q83rw', 'cubedemo-prod-eks-5b8c9d2e1f-lm42x', 'cubedemo-prod-eks-7a1b3c4d5e-t90kp']

/* ---------- on what ---------- */

// Each runtime as a profiler writes it (`version`) and as the OpenTelemetry SDK
// of that language stamps it on a span.
const RUNTIMES = {
  java: {
    version: 'java 11.0.16',
    tags: {
      '_resource.process.command_line': '/usr/local/openjdk-11/bin/java -javaagent:opentelemetry-javaagent.jar -Duser.timezone=UTC',
      '_resource.process.executable.name': 'java',
      '_resource.process.executable.path': '/usr/local/openjdk-11/bin/java',
      '_resource.process.runtime.description': 'Oracle Corporation OpenJDK 64-Bit Server VM 11.0.16+8',
      '_resource.process.runtime.name': 'OpenJDK Runtime Environment',
      '_resource.process.runtime.version': '11.0.16+8',
      '_resource.telemetry.auto.version': '1.22.1-alpha',
      '_resource.telemetry.sdk.version': '1.22.0',
    },
  },
  nodejs: {
    version: 'nodejs v20.11.1',
    tags: {
      '_resource.process.command_line': 'node --require @opentelemetry/auto-instrumentations-node/register server.js',
      '_resource.process.executable.name': 'node',
      '_resource.process.executable.path': '/usr/local/bin/node',
      '_resource.process.runtime.description': 'Node.js',
      '_resource.process.runtime.name': 'nodejs',
      '_resource.process.runtime.version': '20.11.1',
      '_resource.telemetry.sdk.version': '1.26.0',
    },
  },
  go: {
    version: 'go1.22.4',
    tags: {
      '_resource.process.command_line': '/app/server',
      '_resource.process.executable.name': 'server',
      '_resource.process.executable.path': '/app/server',
      '_resource.process.runtime.description': 'go version go1.22.4 linux/amd64',
      '_resource.process.runtime.name': 'go',
      '_resource.process.runtime.version': 'go1.22.4',
      '_resource.telemetry.sdk.version': '1.28.0',
    },
  },
  python: {
    version: 'python 3.11.8',
    tags: {
      '_resource.process.command_line': 'opentelemetry-instrument python main.py',
      '_resource.process.executable.name': 'python',
      '_resource.process.executable.path': '/usr/local/bin/python',
      '_resource.process.runtime.description': '3.11.8 (main, Feb  6 2024, 21:21:21) [GCC 12.2.0]',
      '_resource.process.runtime.name': 'cpython',
      '_resource.process.runtime.version': '3.11.8',
      '_resource.telemetry.auto.version': '0.45b0',
      '_resource.telemetry.sdk.version': '1.24.0',
    },
  },
}

// services.js says "node" where a profile and an SDK say "nodejs".
const LANGUAGE = new Map(services.map(s => [s.id, s.language === 'node' ? 'nodejs' : s.language]))

/** A service's language: java, go, nodejs or python. */
export const runtimeOf = service => LANGUAGE.get(service) ?? 'java'

/** Its runtime with the version, as a profile states it. */
export const runtimeVersionOf = service => RUNTIMES[runtimeOf(service)].version

/** Its runtime as resource tags of a span. */
export const runtimeTagsOf = service => ({
  ...RUNTIMES[runtimeOf(service)].tags,
  '_resource.telemetry.sdk.language': runtimeOf(service),
  '_resource.telemetry.sdk.name': 'opentelemetry',
})

/** Whether the Runtime tab describes a service: it draws payment-service's hosts whichever service it is on. */
export const hasRuntimeTab = service => service === PAYMENT

/** Every service runs alone in its container, so its process is the first one there. */
export const PROCESS_ID = '1'

/* ---------- where ---------- */

const PAYMENT_HOSTS = RUNTIME_HOSTS.map(h => ({ id: h.id, load: h.load, lives: livesOf(h, BASE_SEC) }))

/**
 * The host a service answered on at a time. payment-service has several: `u`,
 * from 0 to 1, picks among those that were up, a busier one more often.
 */
export function hostAt(service, sec, u) {
  if (service !== PAYMENT) return hostOf(service) ?? WEB_PODS[Math.floor(u * WEB_PODS.length)]
  const up = PAYMENT_HOSTS.filter(h => h.lives.some(l => l.from <= sec && (sec < l.to || l.running)))
  let left = u * up.reduce((sum, h) => sum + h.load, 0)
  return (up.find(h => (left -= h.load) < 0) ?? up.at(-1)).id
}

const digest = (text, len) => Array.from({ length: Math.ceil(len / 8) }, (_, k) => fnv1a(`${k}:${text}`).toString(16).padStart(8, '0')).join('').slice(0, len)
const containers = new Map()

/**
 * The container a service's process was in at a time, 64 hex. A restart starts
 * a new one. It is made from how long before now that was and never from the
 * clock, so a reload shows the same id.
 */
export function containerIdOf(service, host, sec) {
  const lives = service === PAYMENT ? PAYMENT_HOSTS.find(h => h.id === host)?.lives : null
  const life = lives ? lives.find(l => sec < l.to) ?? lives.at(-1) : null
  const started = life && Number.isFinite(life.from) ? BASE_SEC - life.from : 'before'
  const key = `${service}|${host}|${started}`
  if (!containers.has(key)) containers.set(key, digest(key, 64))
  return containers.get(key)
}
