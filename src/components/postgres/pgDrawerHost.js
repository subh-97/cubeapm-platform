import { createContext } from 'react'

// Where a session drawer opens: an element PostgresView keeps over its body,
// beside the scrolling content rather than in it, so the 560 px drawer stays
// put while the tables under it scroll (docs/query-insights/DESIGN.md D9).
// Its value is { host, onOpenLink, setToast }: the element, and the page's ways
// out for the drawer's field menu.
export const PgDrawerHost = createContext(null)
