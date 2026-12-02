// A dashboard's variable selection in its URL: `?var-service=payment-service`,
// repeated for several values (`?var-service=a&var-service=b`), Grafana's
// spelling. A variable the URL does not name reads its initial selection, so
// a bare link opens the dashboard as its author set it up; other parameters
// (the builder's ?panel=) are kept as they are.

import { initialValues } from './model.js'

const PREFIX = 'var-'

/** { name: [values] } for each of the dashboard's variables. */
export function readVarValues(search, variables = []) {
  const params = new URLSearchParams(search)
  const out = {}
  for (const v of variables) {
    if (!v?.name) continue
    const given = params.getAll(`${PREFIX}${v.name}`)
    out[v.name] = given.length ? given.filter(x => x !== '') : initialValues(v)
  }
  return out
}

/** The search string with `values` written in and every other parameter kept. */
export function writeVarValues(search, values = {}) {
  const params = new URLSearchParams(search)
  for (const key of [...params.keys()]) if (key.startsWith(PREFIX)) params.delete(key)
  for (const [name, list] of Object.entries(values)) for (const v of list ?? []) params.append(`${PREFIX}${name}`, v)
  const s = params.toString()
  return s ? `?${s}` : ''
}
