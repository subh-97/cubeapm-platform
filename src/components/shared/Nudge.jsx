import { ArrowRight } from 'lucide-react'
import './nudge.css'

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/**
 * A quiet word about something wrong: an icon tinted by severity, a line in
 * bold, its facts under it, and one way to act on it. Home's alert nudge
 * (docs/alerts/DESIGN.md D13), shared so Query Insights says its findings the
 * same way (docs/query-insights/DESIGN.md D11). Shown only while there is
 * something to say: a page renders nothing in its place otherwise.
 *
 * `status` is a status.js resolver's answer. `title` is the line, `facts`
 * short strings under it. `action` is `{ label, href?, onClick }`: a link when
 * it has an href (a plain click is handed to `onClick` to navigate in place),
 * a button otherwise. `items`, in place of title and facts, lists several
 * findings, one `{ key, title, facts?, action? }` each.
 */
export default function Nudge({ status, icon: Icon, label, title, facts = [], action, items }) {
  return (
    <aside className={`home-nudge ${status ?? ''}`} aria-label={label}>
      <span className="home-nudge-icon" aria-hidden="true">{Icon && <Icon />}</span>
      <div className="home-nudge-body">
        {items ? (
          <ul className="home-nudge-list">
            {items.map(it => (
              <li key={it.key}>
                <p className="home-nudge-title">
                  {it.title}
                  {it.action && <NudgeLink action={it.action} inline />}
                </p>
                {it.facts?.length > 0 && <p className="home-nudge-meta">{it.facts.map(f => <span key={f}>{f}</span>)}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="home-nudge-title">{title}</p>
            {facts.length > 0 && (
              <p className="home-nudge-meta">
                {facts.map(f => <span key={f}>{f}</span>)}
              </p>
            )}
          </>
        )}
      </div>
      {action && <NudgeLink action={action} />}
    </aside>
  )
}

function NudgeLink({ action, inline = false }) {
  const cls = inline ? 'home-nudge-inline' : 'hbtn home-nudge-action'
  if (action.href) {
    return (
      <a
        className={cls}
        href={action.href}
        onClick={(e) => { if (!isPlain(e)) return; e.preventDefault(); action.onClick?.() }}
      >
        {action.label}<ArrowRight aria-hidden="true" />
      </a>
    )
  }
  return (
    <button type="button" className={cls} onClick={action.onClick}>
      {action.label}<ArrowRight aria-hidden="true" />
    </button>
  )
}
