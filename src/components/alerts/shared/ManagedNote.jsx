import './alerts-shared.css'

/**
 * Who else owns a rule, on the rule page's head and its Definition tab and in
 * the list's details: "From monitor Docs. ...", the owner's name a link to it.
 * `note` is rule/rulePage.js's `managedNote`, or rule/links.js's `managedSource`
 * where the words end at the name. `goTo(href)` gives the click handler that opens the
 * link in place; without one it is an ordinary link.
 */
export default function ManagedNote({ note, goTo }) {
  return (
    <>
      {note.lead}
      {note.href && <a className="alr-link" href={note.href} onClick={goTo?.(note.href)}>{note.name}</a>}
      {note.rest}
    </>
  )
}
