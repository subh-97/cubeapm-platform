/**
 * The strip that says what the page below it has been cut down to, with the way
 * out of it: the Runtime tab's "Showing runtime results for host - ...", a
 * profile cut down to one trace, the phone or release picked on Mobile.
 *
 *   label       what is picked, as text or nodes. Names inside it take
 *               `rt-scope-what` (a word) or `rt-scope-host` (an identifier)
 *   detail      a second, quieter fact about it
 *   action      a node at the strip's right end: a link or two that go on from
 *               what is picked
 *   onClear     drops the pick; the button is there only with it
 *   clearLabel  that button's words, saying what comes back ("Show all hosts")
 *   reveal      useScrollReveal's state, for a strip that slides out of the way
 *               while the page scrolls down
 *
 * The strip is sticky at the top of its scroller, and its rule cancels the
 * scroller's own top padding through --rt-pad-top. A page that puts it
 * somewhere else sets that to 0px.
 */
export default function ScopeBar({ label, detail, action, onClear, clearLabel = 'Clear', reveal = 'natural' }) {
  return (
    <div className={`rt-scope${reveal === 'hidden' ? ' is-hidden' : ''}${reveal === 'revealed' ? ' is-revealed' : ''}`}>
      <span>{label}</span>
      {detail != null && <span className="rt-scope-detail">{detail}</span>}
      {(action != null || onClear) && (
        <span className="rt-scope-end">
          {action}
          {onClear && <button type="button" className="logs-filters-clear" onClick={onClear}>{clearLabel}</button>}
        </span>
      )}
    </div>
  )
}
