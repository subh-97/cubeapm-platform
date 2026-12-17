import { Check } from 'lucide-react'

/**
 * The editor's four steps (docs/alerts/DESIGN.md D6, as revised 2026-11-11 and
 * 2026-12-16), in production's order: Query & condition, Evaluation &
 * details, Notifications, Mutes & access. Since 2026-12-16 they run across,
 * as production's wizard does, in one panel: a bar of the four over the one
 * step showing. Unlike production's, any step opens from the bar, in any
 * order, and the bar says what is left in each. The preview, folded into the
 * head, answers the rule whichever step shows.
 *
 * The bar is four equal columns, so its marks hold still whichever step
 * shows. Each step is one button, centred in its column: its mark (its
 * number, or a check once it is done), its title under it, and beside the
 * title, on its line, "N to finish" when something is left in it; one line
 * either way, so the bar holds its height without keeping an empty one (on
 * review, 2026-12-16). No summary of what a step holds (on review,
 * 2026-12-16): its fields say it when it shows. A line joins each mark to the
 * next, filled once the step before it is complete (done, or showing with
 * nothing left in it). Each step's face, its mark and words and the whole of
 * its button, holds the words whole in a title, the showing step's too, for
 * when the bar cuts them short or, narrow, shows only the marks. The title is
 * on the face, inside the button, so that it is a tooltip and nothing more: on
 * the button a screen reader reads it again as the button's description, and
 * on the column as the list item's name; inside, the button is named by its
 * words alone. Narrow, the bar keeps only its marks and lines (a step not
 * showing with something left in it rings its mark and wears a "!"; the step
 * showing keeps its fill), and the panel's heading, otherwise a screen
 * reader's, names the step (alert-editor.css).
 *
 * Every step's body stays mounted, hidden while another shows, so what a
 * section holds in its own state (a query tab, a field half typed) is there
 * when it shows again, as in production's wizard. Each ends with its own way
 * on (`footer`: Back, Continue, or Save on the last).
 *
 *   steps    [{ n, title, complete, done, issues, footer, body }]
 *            complete: seen with nothing missing; done: complete and not showing
 *   current  the step showing
 *   onOpen   n => …, a step chosen from the bar
 */
export default function EditorStepper({ steps, current, onOpen }) {
  const of = steps.length
  return (
    <div className="ae-steps">
      <ol className="ae-stepper" aria-label="Steps to make the rule">
        {steps.map(({ n, title, complete, done, issues = 0 }) => {
          const showing = n === current
          // Beside the title, what is left in the step, if anything.
          const left = issues > 0 ? `${issues} to finish` : ''
          return (
            <li
              key={n}
              className={`ae-step${showing ? ' is-current' : ''}${done ? ' is-done' : ''}${complete ? ' is-complete' : ''}${left ? ' has-issues' : ''}`}
            >
              <button
                type="button"
                id={`ae-step-${n}`}
                className="ae-step-toggle"
                aria-controls={`ae-step-${n}-panel`}
                aria-current={showing ? 'step' : undefined}
                onClick={() => onOpen(n)}
              >
                {/* Its words whole, for when the bar cuts them short (or, narrow, shows only the mark). */}
                <span className="ae-step-face" title={[title, left].filter(Boolean).join(': ')}>
                  <span className="ae-step-mark" aria-hidden="true">{done ? <Check /> : n}</span>
                  <span className="ae-step-text">
                    <span className="sr-only">{`Step ${n} of ${of}${done ? ', done' : ''}: `}</span>
                    <span className="ae-step-title">{title}</span>
                    {left && <span className="ae-step-issues">{left}</span>}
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
