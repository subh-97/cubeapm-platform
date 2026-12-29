// What a recorded call's trace comes to, in a sentence: how long the browser
// waited, and which service that was.

import { msLabel } from '@/components/trace/Waterfall'
import { callTitle } from '@/data/replayScripts'

// Why a service failed, in plain words, by what it recorded. Whatever is not
// here is told by its own message.
const REASONS = [
  [/JedisPoolException/, 'could not get a Redis connection'],
  [/SQLTransientConnectionException|HikariPool/, 'could not get a database connection'],
  [/ECONNREFUSED \S+:6379/, 'could not connect to Redis'],
  [/psycopg2\.OperationalError/, 'the database closed the connection'],
  [/Failed connecting to database/, 'could not connect to its database'],
  [/Downstream call failed/, 'a service it called failed'],
]

/** A wait as a sentence says it: '1.6 s', '240 ms'. */
export const waitText = ms => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`)

// Some messages end in a full stop of their own.
const bare = message => message.replace(/\.$/, '')
const reasonOf = ({ type, message }) => REASONS.find(([is]) => is.test(`${type} ${message}`))?.[1] ?? bare(message)

const HEADINGS = { page: 'Trace of this page load', error: 'Trace behind this error', call: 'Trace behind this call' }

/**
 * A browser trace (data/traceDetail's) as the player tells it:
 *
 *   heading   what the trace is of, by the kind of event it was kept from
 *   wait      how long the browser waited, and for what; '' for a page alone
 *   story     the service that made it wait, or failed it, and why
 *   culprit   the span that says so: the innermost one that failed, or else the
 *             longest outside the browser
 */
export function traceStory(trace, event) {
  const { spans, root } = trace
  const heading = HEADINGS[event.kind] ?? HEADINGS.call
  const call = spans.find(s => s.service === root.service && s.kind === 'client')
  if (!call) {
    const thrown = root.exception
    return {
      heading,
      wait: '',
      story: thrown ? `The page threw ${thrown.type}: ${bare(thrown.message)}.` : `The page took ${waitText(root.duration)} to load.`,
      culprit: root,
    }
  }
  const wait = `The browser waited ${waitText(call.duration)} for ${callTitle(call.name)}.`
  const server = spans.find(s => s.parentId === call.id) ?? call
  const took = waitText(server.duration)
  if (server.status === 'error') {
    const culprit = spans.filter(s => s.exception && s.service !== root.service).at(-1) ?? server
    const why = server.exception ? reasonOf(server.exception) : `it answered ${call.httpStatus}`
    return { heading, wait, story: `${server.service} failed after ${took}: ${why}.`, culprit }
  }
  if (Number(call.httpStatus) >= 400) return { heading, wait, story: `${server.service} answered ${call.httpStatus} after ${took}.`, culprit: server }
  const most = server.duration >= call.duration / 2
  return {
    heading,
    wait,
    story: most
      ? `Most of the wait was ${server.service}: ${took} of ${waitText(call.duration)}.`
      : `${server.service} answered in ${took}. The rest of the wait was the network.`,
    culprit: server,
  }
}

/** One span under the waterfall: when it ran in the trace, and for how long. */
export const spanText = span => `${span.start > 0 ? `Began ${msLabel(span.start)} in, took` : 'Took'} ${msLabel(span.duration)}`
