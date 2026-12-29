// Where monitors are checked from. The product checks from one place; more than
// one is ours (docs/decisions/monitors-page.md).

/**
 * Every location: `rtt` is a round trip in ms to Mumbai, where the shop runs,
 * and `edge` one to the nearest edge of a site that is served from everywhere.
 */
export const LOCATIONS = [
  { id: 'ap-south-1', name: 'Mumbai', region: 'Asia Pacific', rtt: 4, edge: 9 },
  { id: 'ap-southeast-1', name: 'Singapore', region: 'Asia Pacific', rtt: 58, edge: 7 },
  { id: 'ap-southeast-2', name: 'Sydney', region: 'Asia Pacific', rtt: 149, edge: 12 },
  { id: 'eu-central-1', name: 'Frankfurt', region: 'Europe', rtt: 121, edge: 6 },
  { id: 'eu-west-2', name: 'London', region: 'Europe', rtt: 113, edge: 6 },
  { id: 'us-east-1', name: 'N. Virginia', region: 'North America', rtt: 187, edge: 8 },
  { id: 'us-west-2', name: 'Oregon', region: 'North America', rtt: 218, edge: 14 },
  { id: 'sa-east-1', name: 'São Paulo', region: 'South America', rtt: 299, edge: 21 },
]
export const LOCATION_IDS = LOCATIONS.map(l => l.id)
export const REGIONS = [...new Set(LOCATIONS.map(l => l.region))]

const byId = new Map(LOCATIONS.map(l => [l.id, l]))
export const locationOf = id => byId.get(id)

/**
 * The ids a monitor is checked from, in the order of LOCATIONS. A record that
 * names none, as one saved before there was a choice, is checked from all.
 */
export function locationsOf(m) {
  if (!m.locations?.length) return LOCATION_IDS
  const named = LOCATION_IDS.filter(id => m.locations.includes(id))
  return named.length ? named : LOCATION_IDS
}
