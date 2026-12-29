import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import StackTraceView from '@/components/errors/StackTraceView'
import { isMobileAppFrame } from './mobileLabels'
import { readThreadDump } from './threadDump.js'

function Thread({ thread }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="mob-thread">
      <button type="button" className={`mob-fold${open ? ' is-open' : ''}`} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <ChevronDown aria-hidden="true" />
        <span className="mob-thread-name">{thread.name}</span>
        <span className="mob-muted">
          {`thread ${thread.tid} · ${thread.state}${thread.role === 'holder' ? ' · holds the lock' : ''}`}
        </span>
      </button>
      {open && <StackTraceView text={thread.text} isApp={isMobileAppFrame} emptyText="This thread has no stack in the dump." />}
    </div>
  )
}

/**
 * Several threads of one process, ordered by who blocks whom: the main thread,
 * the one holding its lock, and the rest behind one line. StackTraceView reads
 * one stack; this arranges a dump of them, under the sentence that says what
 * the main thread was waiting for (threadDump.js, which is why this file is not
 * ThreadDump.jsx: on a case-blind disk an import could land on either).
 */
export default function ThreadDumpView({ text }) {
  const dump = useMemo(() => readThreadDump(text), [text])
  const [restOpen, setRestOpen] = useState(false)
  if (!dump) {
    return String(text ?? '').trim()
      ? <pre className="mob-raw mono">{text}</pre>
      : <p className="mob-none">No thread dump was recorded for this ANR.</p>
  }
  const near = dump.threads.filter(t => t.role !== 'other')
  const rest = dump.threads.filter(t => t.role === 'other')
  return (
    <div className="mob-dump">
      <p className="mob-lead">{dump.sentence}</p>
      {near.map(t => <Thread key={t.tid} thread={t} />)}
      {rest.length > 0 && (
        <button type="button" className={`mob-fold${restOpen ? ' is-open' : ''}`} aria-expanded={restOpen} onClick={() => setRestOpen(o => !o)}>
          <ChevronDown aria-hidden="true" />
          {rest.length === 1 ? '1 other thread' : `${rest.length} other threads`}
        </button>
      )}
      {restOpen && rest.map(t => <Thread key={t.tid} thread={t} />)}
    </div>
  )
}
