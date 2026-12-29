import { Copy } from 'lucide-react'
import { replayConfigFor } from '@/data/replayConfig'
import { formatLocal } from '@/utils/timeRange'
import { deviceText, lengthText, whoText } from './replayText'

const STAMP = 'MMM DD, YYYY HH:mm:ss'
const money = cents => `$${(cents / 100).toFixed(2)}`

/** What is known about a session, in production's four groups: [name, value, copied?]. */
function groupsOf(replay) {
  const { cart, cartCents } = replay
  const { sessionSampleRate, replaySampleRate, errorReplaySampleRate } = replayConfigFor(replay.appId)
  return [
    ['Session', [
      ['Session ID', replay.id, true],
      ['User', whoText(replay.user), !!replay.user],
      ['Started', formatLocal(replay.startMs, STAMP)],
      ['Ended', formatLocal(replay.endMs, STAMP)],
      ['Length', lengthText(replay.lengthMs)],
      ['Pages', replay.pages],
      ['Entry page', replay.entry],
      ['Exit page', replay.exit],
      ['JS errors', replay.jsErrors],
      ['Failed calls', replay.failedCalls],
    ]],
    ['Device', [
      ['Device', deviceText(replay.device)],
      ['Browser', `${replay.browser} ${replay.version}`],
      ['Operating system', replay.os],
      ['Viewport', `${replay.size.w} × ${replay.size.h}`],
      ['User agent', replay.userAgent],
    ]],
    ['App attributes', [
      ['Service', replay.appId],
      ['Release', replay.release],
      ['Cart items', cart.reduce((n, line) => n + line.qty, 0)],
      ['Cart value', money(cartCents)],
    ]],
    ['Recording', [
      ['Recorded', replay.recorded === 'error' ? 'From its first error on' : 'From start to finish'],
      ['Chosen by', replay.recorded === 'error'
        ? `Error sample, ${errorReplaySampleRate}% of sessions with an error`
        : `Replay sample, ${replaySampleRate}% of sessions`],
      ['Sessions collected', `${sessionSampleRate}%`],
    ]],
  ]
}

/** The player's Attributes tab. `onCopy(text, said)` copies a value and says so. */
export default function ReplayAttributes({ replay, onCopy }) {
  return groupsOf(replay).map(([title, facts]) => (
    <section key={title} className="rpl-attrs" aria-label={title}>
      <h3>{title}</h3>
      <dl>
        {facts.map(([name, value, copied]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {value}
              {copied && (
                <button type="button" className="rpl-copy" title={`Copy ${name}`} aria-label={`Copy ${name}`} onClick={() => onCopy(value, `${name} copied.`)}>
                  <Copy aria-hidden="true" />
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  ))
}
