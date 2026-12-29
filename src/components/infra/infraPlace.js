import { openInPlace } from '@/utils/plainClick'
import { infraUrl } from '@/utils/route'

// Kafka, Nginx and the message queues keep their place in the address
// (docs/infra/DESIGN-kafka-nginx.md 4), so a name that opens one is a link: it can
// be opened in a new tab, copied and reached with Tab.

/**
 * A link to a place in one of them, as an <a>'s props. A plain click goes
 * there through `onPlace`; one that asks for a new tab or window is the
 * browser's. Neither reaches what the link sits in, a table row whose own click
 * opens the same place.
 */
export const placeLink = (place, onPlace) => ({ href: infraUrl(place), onClick: openInPlace(() => onPlace(place)) })

/**
 * What a figure was one window earlier, as its hover text: "8.67 in the
 * previous hour". `period` is previousPeriodText's. With no earlier reading
 * there is no hover text, rather than one that says nothing.
 */
export const beforeText = (value, fmt, period) => (value == null ? undefined : `${fmt(value)} in ${period}`)
