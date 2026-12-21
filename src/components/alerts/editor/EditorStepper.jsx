import { Check } from 'lucide-react'

/**
 * The editor's four steps (docs/alerts/DESIGN.md D6, as revised 2026-11-11,
 * 2026-12-16 and 2026-12-17; their titles and the timings' place, D8 as
 * revised 2026-12-22), in production's order: Query &
 * evaluation, Details, Receivers, Mutes & access (production's Settings
 * timings in the first since 2026-12-22, the user's call). Since 2026-12-16 they
 * run across, as production's wizard does, in one panel: a bar of the four
 * over the one step showing. Since 2026-12-17 they open in order, as
 * production's do: a step opens only once every step before it holds nothing
 * missing (`blockerBefore`, in stepOrder.js), and going back is always open. Unlike
 * production's, every step the order allows opens from the bar (all four of a
 * stored rule that holds nothing missing), and the bar says what is left in
 * each. A step that
 * cannot open yet is locked: no answer to hover, the pointer refused (and a
 * step done before an earlier one was emptied faded), `aria-disabled` (not
 * `disabled`, so a keyboard still reaches it), its hover title and a screen
 * reader naming the step to finish first (and, if something is left in it
 * too, how much). Pressed, it asks the page to open
 * it all the same, and the page stops at that step instead, as Continue does
 * on a step with something missing. The preview, folded into the head,
 * answers the rule whichever step shows.
 *
 * The bar is drawn as the user's reference draws one (2026-12-17): each step
 * a button whose mark leads its column, its words left-aligned under the mark
 * on two lines, "Step N" and the title. Where the step stands ("N to
 * finish" when something is left in it and shown, else In Progress while it
 * shows, Completed once done, Pending until then) is not drawn (the user's
 * call, 2026-12-17): a screen reader hears it and the hover title gives it.
 * The mark says it in shape: a check on the brand fill once done, a brand
 * ring round a dot while showing, a pale brand disc otherwise, and, on a
 * step not showing with something left in it shown, a critical ring and a
 * "!"; no numeral (the first line
 * has it). Steps 1 to 3 share the width and the last is as wide as its
 * words, so the bar runs the panel's width, the first mark on the fields'
 * left edge (alert-editor.css). A line joins each mark to the next, the
 * brand once the step before it is complete (done, or showing with nothing
 * left in it). Each step's face, its mark and words and the whole of its
 * button, holds its title and standing whole in a hover title, the showing
 * step's too, for when the bar cuts the words short or, narrow, shows only
 * the marks. The title is on the face, inside the button, so that it is a
 * tooltip and nothing more: on the button a screen reader reads it again as
 * the button's description, and on the column as the list item's name;
 * inside, the button is named by its words alone ("Step 1 of 4: Query &
 * condition, Completed"). Narrow (the panel, not the window, under the 640px
 * the words need), the bar keeps only its marks and lines (a step not yet
 * done rings its disc), and the panel's heading, otherwise a
 * screen reader's, names the step (alert-editor.css).
 *
 * Every step's body stays mounted, hidden while another shows, so what a
 * section holds in its own state (a query tab, a field half typed) is there
 * when it shows again, as in production's wizard. Each ends with its own way
 * on (`footer`: Back, Continue, or Save on the last).
 *
 *   steps    [{ n, title, complete, done, lockedBy, issues, footer, body }]
 *            complete: seen with nothing missing; done: complete and not showing;
 *            lockedBy: the title of the step to finish before this one opens, or null
 *   current  the step showing
 *   onOpen   n => …, a step chosen from the bar
 */
export default function EditorStepper({ steps, current, onOpen }) {
  const of = steps.length
  return (
    <div className="ae-steps">
      <ol className="ae-stepper" aria-label="Steps to make the rule">
        {steps.map(({ n, title, complete, done, lockedBy = null, issues = 0 }) => {
          const showing = n === current
          // Where the step stands, under its title: what is left in it, once
          // that shows; else showing, done, or not yet.
          const left = issues > 0 ? `${issues} to finish` : ''
          const [status, kind] = left ? [left, 'left']
            : showing ? ['In Progress', 'progress']
              : done ? ['Completed', 'done']
                : ['Pending', 'pending']
          // A step that cannot open yet names the step to finish first.
          const wait = lockedBy ? `finish ${lockedBy} first` : ''
          return (
            <li
              key={n}
              className={`ae-step${showing ? ' is-current' : ''}${done ? ' is-done' : ''}${complete ? ' is-complete' : ''}${left ? ' has-issues' : ''}${wait ? ' is-locked' : ''}`}
            >
              <button
                type="button"
                id={`ae-step-${n}`}
                className="ae-step-toggle"
                aria-controls={`ae-step-${n}-panel`}
                aria-current={showing ? 'step' : undefined}
                aria-disabled={wait ? true : undefined}
                onClick={() => onOpen(n)}
              >
                {/* Its words whole, for when the bar cuts them short (or, narrow, shows only the mark). */}
                <span className="ae-step-face" title={`${title}: ${[status, wait].filter(Boolean).join('; ')}`}>
                  <span className="ae-step-mark" aria-hidden="true">{done && <Check />}</span>
                  <span className="ae-step-text">
                    <span className="ae-step-num">{`Step ${n}`}<span className="sr-only">{` of ${of}: `}</span></span>
                    <span className="ae-step-title">{title}</span>
                    <span className={`ae-step-status is-${kind}`}><span className="sr-only">, </span>{status}</span>
                    {wait && <span className="sr-only">{`, ${wait}`}</span>}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {steps.map(({ n, title, footer, body }) => (
        <section
          key={n}
          id={`ae-step-${n}-panel`}
          className="ae-step-body"
          aria-labelledby={`ae-step-${n}-name`}
          hidden={n !== current}
        >
          <h2 className="ae-step-name" id={`ae-step-${n}-name`}>{title}</h2>
          {body}
          {footer && <div className="ae-step-foot">{footer}</div>}
        </section>
      ))}
    </div>
  )
}
