import { useState, useMemo, useCallback } from 'react'

/**
 * `rows` in the order a table draws them under `sort` ({ key, dir }): numbers
 * as numbers, the rest as text, a blank last in both directions, and ties in
 * the order given. With no sort they are handed back as they came. For what
 * has to follow the table without being one, such as its CSV.
 */
export function sortedBy(rows, sort) {
  if (!sort) return rows
  const list = [...rows]
  list.sort((a, b) => {
    const av = a[sort.key], bv = b[sort.key]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    if (typeof av === 'number' && typeof bv === 'number') return sort.dir === 'asc' ? av - bv : bv - av
    return sort.dir === 'asc'
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av))
  })
  return list
}

/** Where a click on `key`'s header takes the sort: largest, smallest, off. */
export function sortAfter(sort, key) {
  if (!sort || sort.key !== key) return { key, dir: 'desc' }
  if (sort.dir === 'desc') return { key, dir: 'asc' }
  return null
}

// Column sort state for a table. Clicking the header toggles desc → asc →
// unsorted. `rows` are returned already ordered. A `defaultKey` is used when
// nothing is picked.
export function useSortedRows(rows, defaultKey = null, defaultDir = 'desc') {
  const [sort, setSort] = useState(defaultKey ? { key: defaultKey, dir: defaultDir } : null)
  const sorted = useMemo(() => sortedBy(rows, sort), [rows, sort])
  const toggle = useCallback(key => setSort(cur => sortAfter(cur, key)), [])
  return { rows: sorted, sort, toggle }
}
