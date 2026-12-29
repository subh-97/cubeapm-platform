import { encodeValue } from '@/utils/searchParams'
import { MONITORS_URL, MONITOR_NEW_URL } from '@/utils/route'
import { paramsOf, text, timeIn } from '@/utils/urlParams'

/**
 * The query strings of the Monitors pages (docs/monitors/DESIGN.md 4). Their
 * paths are route.js's.
 *
 *   the list    `monitor_id`, production's: the monitor to open on;
 *               `q`, the search
 *   a monitor   `run`, `step`, a script's: the run open on its page and the
 *               step whose picture is beside it; neither for its latest run
 *               as it opens
 *   the form    `clone`: the monitor a new one is copied from, in the address
 *               so a reload keeps the filled form
 *
 * As on the Browser page (utils/browserUrl.js), each page parses its search on
 * every render and corrects it to the one spelling written here, so parsing a
 * printed address has to print it again. Every other key is read past:
 * a production link brings `account`, `refresh`, `service` and `view` along.
 */

/** The range a link to any of these pages carries (utils/urlParams.js `timeIn`). */
export const monitorsTime = search => timeIn(paramsOf(search))

/** The list's search → `{ q, monitorId }`. */
export function parseMonitorsSearch(search = '') {
  const params = paramsOf(search)
  return { q: text(params.get('q')), monitorId: text(params.get('monitor_id')) }
}

/** State → the list's search string, '' when it says nothing. */
export function monitorsSearch({ q = '', monitorId = '' } = {}) {
  const parts = []
  if (text(monitorId)) parts.push(`monitor_id=${encodeValue(text(monitorId))}`)
  if (text(q)) parts.push(`q=${encodeValue(text(q))}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** Whether an address is the list's, whatever it searches for. */
export const isMonitorsList = address => String(address ?? '').split('?')[0] === MONITORS_URL

const whole = v => (/^[1-9]\d*$/.test(text(v)) ? text(v) : '')

/** A monitor's search → `{ run, step }`: a run's id or '', a step's number or null. */
export function parseMonitorSearch(search = '') {
  const params = paramsOf(search)
  return { run: whole(params.get('run')), step: Number(whole(params.get('step'))) || null }
}

/** State → a monitor's search string. */
export function monitorSearch({ run = '', step = null } = {}) {
  const parts = [run && `run=${run}`, step && `step=${step}`].filter(Boolean)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** The form's search → `{ cloneOf }`, the id to copy or ''. */
export function parseMonitorEditorSearch(search = '') {
  return { cloneOf: text(paramsOf(search).get('clone')) }
}

/** `{ cloneOf }` → the form's search string. */
export const monitorEditorSearch = ({ cloneOf = '' } = {}) =>
  (text(cloneOf) ? `?clone=${encodeValue(text(cloneOf))}` : '')

/** The form filled from an existing monitor, saved as a new one. */
export const monitorCloneUrl = id => MONITOR_NEW_URL + monitorEditorSearch({ cloneOf: id })
