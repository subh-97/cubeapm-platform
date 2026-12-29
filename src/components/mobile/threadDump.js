// Reading an Android thread dump for the one question it is opened with: what
// is the main thread waiting for? (docs/mobile/DESIGN.md D13)
//
// A dump is a block of text per thread: a line naming it ("main" prio=5 tid=1
// Blocked), then its stack, with a line wherever it holds a lock or waits for
// one. A main thread that is Blocked says which thread holds the lock, so the
// two are put side by side; one that is only Waiting names nobody, and then the
// most the dump can say is where in the app it stands. Nothing here is guessed:
// every word of the sentence is in the dump.

import { isMobileAppFrame } from './mobileLabels'

const HEAD = /^"(.+)"\s.*\btid=(\d+)\s+(\S+)/
const WAITING = /^- waiting to lock .*\bheld by thread (\d+)/
const LOCKED = /^- locked </

function readThread(block) {
  const lines = block.split('\n').map(l => l.trim()).filter(Boolean)
  const head = HEAD.exec(lines[0] ?? '')
  if (!head) return null
  // The runtime's own notes ("| group=…") say nothing to a reader; Copy keeps them.
  const stack = lines.slice(1).filter(l => !l.startsWith('|'))
  const frames = stack.filter(l => l.startsWith('at ')).map(l => l.slice(3))
  return {
    name: head[1], tid: Number(head[2]), state: head[3],
    text: stack.map(l => `    ${l}`).join('\n'),
    // Where in the app it is, or where in the system when it is nowhere in the app.
    at: frames.find(isMobileAppFrame) ?? frames[0] ?? null,
    heldBy: stack.map(l => WAITING.exec(l)?.[1]).filter(Boolean).map(Number)[0] ?? null,
    holds: stack.some(l => LOCKED.test(l)),
  }
}

/** "PaymentRepository.fetchPreferences (PaymentRepository.kt:61)" of a whole frame. */
export function frameWords(frame) {
  const m = /^(.*?)\((.*)\)$/.exec(frame ?? '')
  if (!m) return String(frame ?? '')
  return `${m[1].split('.').slice(-2).join('.')} (${m[2]})`
}

/**
 * A dump's text as its threads, main first, then the thread it waits for, then
 * the rest as they came; and one sentence saying who waits for whom. `null`
 * for text that is no dump, which is shown as it came.
 *
 *   { sentence, threads: [{ name, tid, state, text, role }] }
 *
 * `role` is 'main', 'holder' or 'other'.
 */
export function readThreadDump(text) {
  const threads = String(text ?? '').split(/\n\s*\n/).map(readThread).filter(Boolean)
  const main = threads.find(t => t.name === 'main')
  if (!main) return null
  const holder = main.heldBy == null ? null : threads.find(t => t.tid === main.heldBy) ?? null
  const roleOf = t => (t === main ? 'main' : t === holder ? 'holder' : 'other')
  const order = { main: 0, holder: 1, other: 2 }
  return {
    sentence: sentenceFor(main, holder),
    threads: threads.map(t => ({ name: t.name, tid: t.tid, state: t.state, text: t.text, role: roleOf(t) }))
      .sort((a, b) => order[a.role] - order[b.role]),
  }
}

function sentenceFor(main, holder) {
  if (main.heldBy != null) {
    const lock = 'The main thread is waiting for a lock held by'
    if (!holder) return `${lock} thread ${main.heldBy}, which is not in this dump.`
    return `${lock} "${holder.name}" (thread ${holder.tid})${holder.at ? `, which is in ${frameWords(holder.at)}` : ''}.`
  }
  return main.at ? `The main thread is in ${frameWords(main.at)}.` : 'The main thread has no stack in this dump.'
}
