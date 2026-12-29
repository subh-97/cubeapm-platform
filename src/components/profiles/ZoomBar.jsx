/**
 * What the graph under it is zoomed to, and the way out: the frame's name, its
 * figures, and the buttons. `children` are the graph's own buttons, before them.
 */
export default function ZoomBar({ name, title, detail, onOut, onReset, children }) {
  return (
    <div className="prof-zoom">
      <span className="prof-zoom-name" title={title}>{name}</span>
      <span className="prof-zoom-detail">{detail}</span>
      <span className="prof-zoom-end">
        {children}
        <button type="button" className="hbtn small" onClick={onOut}>Back out one</button>
        <button type="button" className="hbtn small" onClick={onReset}>Reset zoom</button>
      </span>
    </div>
  )
}
