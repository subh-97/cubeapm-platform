// What the main card shows while the Mobile page's code loads, the first time
// it is opened: the bar, the tab strip and Overview's rows of three cards, in
// the platform's quiet bones (no spinner), so the page that follows does not
// jump. Kept outside the split code, as AlertsPageSkeleton is, so it needs
// nothing that is still loading.

const bone = (style, key) => <span key={key} className="ovsk-bone" style={style} />

const card = {
  background: 'var(--card)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-lg)',
  padding: '13px 15px', display: 'flex', flexDirection: 'column', gap: 10,
}

// One width per tab, near enough to its label's.
const TABS = [62, 58, 52, 46, 34, 54, 28, 104]

export default function MobilePageSkeleton() {
  return (
    <div className="skeleton-shell" aria-busy="true" aria-label="Loading Mobile">
      <div style={{ display: 'flex', gap: 12 }}>
        {bone({ width: 190, height: 28 })}
        {bone({ width: 380, height: 28 })}
      </div>
      <div style={{ display: 'flex', gap: 18, padding: '4px 2px 12px' }}>
        {TABS.map((w, i) => bone({ width: w, height: 14 }, i))}
      </div>
      {[0, 1, 2].map(r => (
        <div key={r} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          {[0, 1, 2].map(c => (
            <div key={c} style={card}>
              {bone({ width: '40%', height: 10 })}
              {bone({ width: '30%', height: 22 })}
              {bone({ width: '100%', height: 90 })}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
