// What a scripted monitor's pages say and draw: a step in words, why one
// failed, and the page the browser had in front of it. Ours, not the product's
// (docs/decisions/monitors-page.md).

import { MONITORS_NOW, locationOf, scriptRuns } from '@/data/monitors'
import { HIDDEN, firstAddress, pageUrl, shopWalk } from '@/data/monitorScripts'
import { scrollToShow } from '@/components/shared/shop/shopLayout'

export { HIDDEN } from '@/data/monitorScripts'

const shortUrl = url => String(url ?? '').replace(/^https?:\/\//i, '')

/**
 * The six things a step can do. `target` and `value` name its fields in the
 * editor (`value` null for one that takes none), `say(target, value)` is the
 * step as a line of the script.
 */
export const ACTIONS = {
  open: { label: 'Open', target: 'Address', example: 'https://shop.example.com', value: null, say: t => `Open ${shortUrl(t)}` },
  click: { label: 'Click', target: 'Button or link', example: 'Add to cart', value: null, say: t => `Click ${t}` },
  type: { label: 'Type', target: 'Field', example: 'Search', value: 'Text', say: (t, v) => `Type “${v}” in ${t}` },
  waitFor: { label: 'Wait for', target: 'Text on the page', example: 'In stock', value: null, say: t => `Wait for “${t}”` },
  expectUrl: { label: 'Expect address', target: 'Part of the address', example: '/orders/', value: null, say: t => `Expect the address to have ${t}` },
  expectText: { label: 'Expect text', target: 'Text on the page', example: 'Order confirmed', value: null, say: t => `Expect “${t}”` },
}

/** A step in words: 'Type “headphones” in Search'. A secret value is never in them. */
export const stepText = step => ACTIONS[step.action].say(step.target, step.secret ? HIDDEN : step.value ?? '')

/** 'every minute', 'every 5 minutes'. */
export const everyText = sec => (sec === 60 ? 'every minute' : `every ${sec / 60} minutes`)

/** '8 steps', '1 step'. */
export const stepsText = m => `${m.steps.length} step${m.steps.length === 1 ? '' : 's'}`

/** A script in one line, for a hover text: 'Browser script, 8 steps from https://…, every minute'. */
export const scriptText = m => `Browser script, ${stepsText(m)} from ${firstAddress(m.steps) || 'no address'}, ${everyText(m.every)}`

const seconds = ms => `${(ms / 1000).toFixed(ms >= 9950 ? 0 : 1)} s`

/**
 * Why a run's failed step failed, `{ expected, seen, short }`, from what the
 * run recorded and nothing else; null for a run that passed. `short` is the
 * call's own answer, for a banner: 'answered 503 after 1.9 s'.
 */
export function failureText(run) {
  if (!run || run.ok) return null
  const step = run.steps[run.failedStep - 1]
  const { code, afterMs, service, endpoint } = step.detail
  if (step.action === 'open') {
    const short = code == null ? `No answer after ${seconds(afterMs)}.` : `It answered ${code}.`
    return { expected: `${shortUrl(step.target)} opens.`, seen: short, short }
  }
  const next = run.steps[run.failedStep]
  const short = `answered ${code} after ${seconds(afterMs)}`
  return {
    expected: next?.action === 'expectText' ? `The page says “${next.target}”.` : `${step.target} goes through.`,
    seen: `Payment did not go through. ${endpoint} on ${service} ${short}.`,
    short,
  }
}

/** How often the last hour or so of runs stopped where this one did: `{ failed, of, since }`, counted from the first that did. */
export function stoppedThere(monitor, run) {
  const recent = scriptRuns(monitor, { from: run.atSec - 59 * monitor.every, to: MONITORS_NOW + 60 }).filter(r => r.atSec <= run.atSec)
  const first = recent.findLastIndex(r => r.failedStep === run.failedStep)
  const since = recent.slice(0, first + 1)
  return { failed: since.filter(r => r.failedStep === run.failedStep).length, of: since.length, since: since.at(-1).atSec }
}

/** Where a run was made from: 'Mumbai'. */
export const runPlace = run => locationOf(run.location).name

const pictures = new WeakMap()

/**
 * The page a run's browser had in front of it after step `n` (from 1): `{ kind,
 * n, reached, url, screen, state }`. `kind` is 'shop' for a page of the shop's,
 * which we can draw; otherwise 'none', and `note` says why there is no picture:
 * no page opened, it is another site's, or it lists what a hidden search found.
 * A step the run never got to shows where it stopped, `reached` false. Kept per
 * run, so choosing a step twice draws the same page and not a new one.
 */
export function pageAt(run, n) {
  if (!pictures.has(run)) pictures.set(run, new Map())
  const kept = pictures.get(run)
  if (!kept.has(n)) kept.set(n, drawn(run, n))
  return kept.get(n)
}

function drawn(run, n) {
  const reached = run.failedStep == null || n <= run.failedStep
  const at = reached ? n : run.failedStep
  const address = firstAddress(run.definition)
  const without = (note, url = address) => ({ kind: 'none', note, n: at, reached, url })
  if (run.failedStep === 1) {
    const { code } = run.steps[0].detail
    return without(code == null ? 'The page did not open.' : `It answered ${code}, so there was no page to show.`)
  }
  const walk = shopWalk(run.definition)
  if (!walk) return without('No picture of this page was kept.')
  const failed = at === run.failedStep
  const page = walk[failed ? at - 2 : at - 1]
  // What a search found says what was searched for.
  if (page.screen === 'search' && page.state.query === HIDDEN) return without('This page shows a hidden text, so no picture of it was kept.', page.url)
  let state = failed ? { ...page.state, failed: true } : page.state
  // As far down as the step had to go, so what it pressed or filled in shows.
  const part = page.screen === 'checkout' && (failed ? 'pay' : at > 1 && run.definition[at - 1].action === 'type' ? 'card' : null)
  if (part) state = { ...state, scrollY: scrollToShow(page.screen, state, 'desktop', part) }
  return { kind: 'shop', n: at, reached, screen: page.screen, state, url: pageUrl(page.screen, state) }
}
