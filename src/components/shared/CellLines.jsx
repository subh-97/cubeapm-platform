import './sortable-table.css'

/**
 * Two lines in one table cell: the figure, and under it what gives it meaning
 * ("612", "of 12,400"). It keeps the side its column is aligned to, and with no
 * `note` it is the one line.
 *
 *   note       the second line, as text or a node
 *   noteClass  a class for that line, when it says something of its own
 *   title      hover text for the pair
 */
export default function CellLines({ children, note, noteClass, title }) {
  return (
    <span className="cell-lines" title={title}>
      <span className="cell-lines-main">{children}</span>
      {note ? <span className={`cell-lines-note${noteClass ? ` ${noteClass}` : ''}`}>{note}</span> : null}
    </span>
  )
}
