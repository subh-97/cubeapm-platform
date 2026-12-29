import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import SearchGlyph from '@/components/shared/SearchGlyph'

const APPLY_MS = 150

/**
 * The function search the graph and the table share: a pattern, applied as it is
 * typed, with what it found at its end.
 *
 *   value, onChange  the applied pattern (the address holds it)
 *   found            `2 matches`, for the end of the field
 *   error            the pattern applied is not a valid one
 */
export default function FrameSearch({ value, onChange, found, error, label = 'Search frames (regex)' }) {
  const [typed, setTyped] = useState(value)
  const input = useRef(null)
  // What was last handed over: any other value came from elsewhere (a tick in
  // the list beside the graph, Back), and the field follows it.
  const sent = useRef(value)
  useEffect(() => {
    if (value === sent.current) return
    sent.current = value
    setTyped(value)
  }, [value])

  useEffect(() => {
    if (typed.trim() === sent.current) return undefined
    const timer = setTimeout(() => {
      sent.current = typed.trim()
      onChange(sent.current)
    }, APPLY_MS)
    return () => clearTimeout(timer)
  }, [typed, onChange])

  const clear = () => {
    sent.current = ''
    setTyped('')
    onChange('')
    input.current?.focus()
  }

  return (
    <div className={`svc-search prof-search${error ? ' is-invalid' : ''}`}>
      <SearchGlyph />
      <input
        ref={input}
        type="text"
        value={typed}
        placeholder={label}
        aria-label={label}
        aria-invalid={error || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={e => setTyped(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && typed) { e.preventDefault(); clear() } }}
      />
      <span className="prof-search-found" role="status">{error ? 'Not a valid pattern' : found}</span>
      {typed && (
        <button type="button" className="svc-search-clear" aria-label="Clear search" title="Clear search" onClick={clear}>
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
