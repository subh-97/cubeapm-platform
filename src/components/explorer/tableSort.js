/**
 * The sort an explorer's rows are really in: the one asked for, or null, newest
 * first, while its column is off screen or says it cannot order these rows (a
 * total over profiles of several types). `sortRows` leaves them alone then, so
 * the header and the address must not claim otherwise.
 */
export function sortInUse(sort, columns, rows) {
  if (!sort || sort.key === 'time') return sort
  const col = columns.find(c => c.key === sort.key)
  return col?.sortBy && !col.sortBlocked?.(rows) ? sort : null
}
