// The two forms that set a target (docs/slo/DESIGN.md 3.4, 3.5): what their
// boxes hold, what stops them saving, and what is stored. Apart from targets.js,
// which every page reads, because these bring the alert editor's receivers with
// them and only the drawers need them.

import { destinationProblem, destinationsOf, newDestination, receiverOf } from '@/utils/alerts/editorDraft'
import { GLOBAL_TARGET, serviceTargetFor, toMs } from './targets'

// ---------- Numbers as typed ----------

/**
 * What was typed, as a number: null when blank, NaN when it is not one. A
 * pasted "0.5%", "250 ms" or "1,000" is read for what it says. A comma that
 * does not group thousands is a decimal mark to somebody, and reading "0,5" as
 * 5 would set a budget ten times too loose without a word, so it is refused.
 */
export function parseNumber(text) {
  const t = String(text ?? '').trim().replace(/\s*(?:%|ms)$/i, '')
  if (!t) return String(text ?? '').trim() ? NaN : null
  if (!/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?$/.test(t) || !/\d/.test(t)) return NaN
  return Number(t.replace(/,/g, ''))
}

const BUDGET_PROBLEM = 'Enter a number above 0 and below 100.'
const THRESHOLD_PROBLEM = 'Enter whole milliseconds, 1 or more.'
const REQUIRED = 'All services needs a value.'
const NOTHING_TO_INHERIT = 'All services is not counted, so this needs a value.'
/** At 0 nobody can meet a budget, and at 100 nobody can miss it. */
export const goodBudget = n => n > 0 && n < 100
/** A threshold in whole milliseconds. */
export const goodThreshold = n => Number.isInteger(n) && n >= 1
const text = v => (v == null ? '' : String(v))

// ---------- One endpoint's drawer ----------

// The three ways an objective can stand, as the drawer's segments name them.
export const OBJECTIVE_MODES = [
  { value: 'inherited', label: 'Inherited' },
  { value: 'own', label: 'Own target' },
  { value: 'excluded', label: 'Not counted' },
]
const modeOf = (excluded, own) => (excluded ? 'excluded' : own ? 'own' : 'inherited')

// A block of receivers is a rule's step 3 (NotifySection), so it starts the way
// a new rule's does: on Custom, with one empty card to fill in.
function receiversDraft(groupIds, receiver) {
  const receiverGroupIds = [...(groupIds ?? [])]
  const destinations = destinationsOf(receiver)
  return { receiverGroupIds, destinations: receiverGroupIds.length || destinations.length ? destinations : [newDestination('webhook')] }
}

/**
 * An endpoint's SLO as its drawer edits it. `slo` is the stored object, or just
 * `{ service, endpoint }` for one that has none; `inherited` is
 * `serviceTargetFor(service)`. The boxes hold text, and hold the inherited
 * figures while the objective is Inherited, so choosing Own target starts from
 * what applies today. `fast` and `slow` are drafts NotifySection takes as they
 * are.
 */
export function sloDraftOf(slo, inherited) {
  const own = { error: !!slo?.errorEnabled, latency: !!slo?.slowEnabled }
  return {
    id: slo?.id ?? null,
    env: slo?.env ?? 'UNSET',
    service: slo?.service ?? '',
    endpoint: slo?.endpoint ?? '',
    inherited,
    error: {
      mode: modeOf(slo?.errorExcluded, own.error),
      budget: text(own.error ? slo.errorBudget : inherited?.error.budget),
    },
    latency: {
      mode: modeOf(slo?.slowExcluded, own.latency),
      thresholdMs: text(own.latency ? toMs(slo.slowThreshold) : inherited?.latency.thresholdMs),
      budget: text(own.latency ? slo.slowBudget : inherited?.latency.budget),
    },
    alertsEnabled: !!slo?.alertsEnabled,
    fast: receiversDraft(slo?.fastBurnGroupIds, slo?.fastBurnReceiver),
    slow: receiversDraft(slo?.slowBurnGroupIds, slo?.slowBurnReceiver),
  }
}

// With the alerts off, half a receiver is not worth refusing a target over,
// nor worth keeping.
const receiversOf = (block, alertsEnabled) => receiverOf(alertsEnabled ? block.destinations : block.destinations.filter(d => !destinationProblem(d)))

/**
 * The drawer's draft as production stores it, or null when it says nothing: both
 * objectives inherited and no alerts is an endpoint without an SLO, and saving
 * that removes the object. Only for a draft `sloIssues` passes.
 */
export function sloOf(draft) {
  const own = { error: draft.error.mode === 'own', latency: draft.latency.mode === 'own' }
  if (draft.error.mode === 'inherited' && draft.latency.mode === 'inherited' && !draft.alertsEnabled) return null
  return {
    ...(draft.id == null ? null : { id: draft.id }),
    env: draft.env,
    service: draft.service,
    endpoint: draft.endpoint,
    errorEnabled: own.error,
    errorBudget: own.error ? parseNumber(draft.error.budget) : null,
    errorExcluded: draft.error.mode === 'excluded',
    slowEnabled: own.latency,
    slowThreshold: own.latency ? parseNumber(draft.latency.thresholdMs) / 1000 : null,
    slowBudget: own.latency ? parseNumber(draft.latency.budget) : null,
    slowExcluded: draft.latency.mode === 'excluded',
    alertsEnabled: draft.alertsEnabled,
    fastBurnReceiver: receiversOf(draft.fast, draft.alertsEnabled),
    slowBurnReceiver: receiversOf(draft.slow, draft.alertsEnabled),
    fastBurnGroupIds: [...draft.fast.receiverGroupIds],
    slowBurnGroupIds: [...draft.slow.receiverGroupIds],
  }
}

/** Whether the draft's objective would be judged at all: its own answer, or the inherited one. */
export const draftCounts = (draft, objective) => {
  const { mode } = draft[objective]
  return mode === 'own' || (mode === 'inherited' && !!draft.inherited?.[objective].counted)
}

/**
 * What stops the drawer saving, in its order: `[{ field, message }]`. Fields are
 * 'error-budget', 'latency-threshold', 'latency-budget', 'alerts', and, per
 * block, 'fast-notify' and 'fast-destination-0' (and 'slow-…'), which are
 * NotifySection's own problem keys behind the block's name.
 */
export function sloIssues(draft) {
  const out = []
  const add = (field, message) => out.push({ field, message })
  if (draft.error.mode === 'own' && !goodBudget(parseNumber(draft.error.budget))) add('error-budget', BUDGET_PROBLEM)
  if (draft.latency.mode === 'own') {
    if (!goodThreshold(parseNumber(draft.latency.thresholdMs))) add('latency-threshold', THRESHOLD_PROBLEM)
    if (!goodBudget(parseNumber(draft.latency.budget))) add('latency-budget', BUDGET_PROBLEM)
  }
  if (!draft.alertsEnabled) return out
  if (!draftCounts(draft, 'error') && !draftCounts(draft, 'latency')) add('alerts', 'Count errors or latency first: there is nothing to alert on.')
  for (const speed of ['fast', 'slow']) {
    const { receiverGroupIds, destinations } = draft[speed]
    if (!receiverGroupIds.length && !destinations.length) add(`${speed}-notify`, 'Add a receiver, or turn burn-rate alerts off.')
    destinations.forEach((d, i) => {
      const problem = destinationProblem(d)
      if (problem) add(`${speed}-destination-${i}`, problem)
    })
  }
  return out
}

// ---------- The defaults' drawer ----------

// The two sides of the form, as `targetFor` names them: the tick of each, what
// a tick pressed with nothing to inherit is remembered as, and its boxes.
const SIDES = {
  error: { counted: 'errorCounted', asked: 'errorAsked', boxes: [['errorBudget', goodBudget, BUDGET_PROBLEM]] },
  latency: {
    counted: 'slowCounted', asked: 'slowAsked',
    boxes: [['slowThreshold', goodThreshold, THRESHOLD_PROBLEM], ['slowBudget', goodBudget, BUDGET_PROBLEM]],
  },
}

/**
 * The defaults as the drawer's rows, "All services" first, then every service
 * whether or not it has any: `{ id, errorCounted, errorAsked, errorBudget,
 * slowCounted, slowAsked, slowThreshold, slowBudget, downtimeBudget }`, the boxes
 * as text, the threshold in milliseconds. `…Counted` is what is stored; what the
 * tick shows is `rowSide`'s. `…Asked` is the form's own, null until a tick is
 * pressed with nothing to inherit (tickSide).
 */
export function targetRowsOf(sloTargets, serviceIds) {
  return [GLOBAL_TARGET, ...serviceIds].map((id) => {
    const t = (sloTargets ?? []).find(x => x.id === id)
    return {
      id,
      errorCounted: !t?.errorExcluded, errorAsked: null, errorBudget: text(t?.errorBudget),
      slowCounted: !t?.slowExcluded, slowAsked: null, slowThreshold: text(toMs(t?.slowThreshold)), slowBudget: text(t?.slowBudget),
      downtimeBudget: text(t?.downtimeBudget),
    }
  })
}

// A box that is disabled is not checked, so it may still hold half a number.
const stored = (typed, scale = 1) => {
  const n = parseNumber(typed)
  return n != null && Number.isFinite(n) ? n / scale : null
}

/** The rows as they are stored, a blank box as null. Only for rows `targetIssues` passes. */
export const targetsOf = rows => rows.map(r => ({
  id: r.id,
  errorBudget: stored(r.errorBudget),
  slowThreshold: stored(r.slowThreshold, 1000),
  slowBudget: stored(r.slowBudget),
  downtimeBudget: stored(r.downtimeBudget),
  errorExcluded: !r.errorCounted,
  slowExcluded: !r.slowCounted,
}))

/**
 * How one side of a row stands, `objective` being 'error' or 'latency':
 * `{ ticked, orphaned }`. With "All services" not counted, a service that would
 * inherit from it is not counted either, though nobody switched it off:
 * `orphaned`. Its tick is off, as the table's row is, until it has numbers of
 * its own, or until it is pressed, which is asking to give it some. Read from
 * the resolver, so the form and the table cannot disagree.
 */
export function rowSide(rows, r, objective) {
  const { counted, asked } = SIDES[objective]
  if (r.id === GLOBAL_TARGET || !r[counted]) return { ticked: r[counted], orphaned: false }
  const judged = serviceTargetFor(r.id, { sloTargets: targetsOf(rows) })[objective].counted
  const inherits = rows.find(x => x.id === GLOBAL_TARGET)?.[counted] ?? false
  return { ticked: judged || inherits || r[asked] != null, orphaned: !judged && !inherits }
}

/**
 * The change a press on a side's tick makes to row `r`. Ticked with nothing to
 * inherit, a service is asking for numbers of its own, and `…Asked` keeps
 * whether it was counted before. Unticked with none typed, it goes back to
 * that: nobody switched it off, so it is counted again when "All services" is.
 */
export function tickSide(rows, r, objective, on) {
  const { counted, asked, boxes } = SIDES[objective]
  const alone = r.id !== GLOBAL_TARGET && !rows.find(x => x.id === GLOBAL_TARGET)?.[counted]
  if (on) return { [counted]: true, [asked]: alone ? r[counted] : null }
  const blank = boxes.every(([key]) => !r[key].trim())
  return { [counted]: alone && blank && r[asked] === true, [asked]: null }
}

const typed = rows => JSON.stringify(rows, (key, v) => (key === 'errorAsked' || key === 'slowAsked' ? undefined : v))

/** Whether two sets of rows differ in anything that was typed or ticked, and so in anything a Cancel would lose. */
export const rowsDiffer = (a, b) => typed(a) !== typed(b)

/**
 * What stops the defaults saving, in reading order: `[{ field, message }]`,
 * `field` being `<row id>-<box>` ('order-service-slowThreshold'). A box whose
 * objective is not counted is disabled and holds nothing up. A blank inherits,
 * except in "All services", which has nobody to inherit from, and in a service
 * being counted on its own while "All services" is not.
 */
export function targetIssues(rows) {
  const out = []
  const all = rows.find(r => r.id === GLOBAL_TARGET)
  for (const r of rows) {
    for (const { counted, asked, boxes } of Object.values(SIDES)) {
      if (!r[counted]) continue
      const numbers = boxes.map(([key]) => parseNumber(r[key]))
      // Half a target counts nothing: once one is begun, the rest of it is due.
      const alone = r !== all && all && !all[counted] && (r[asked] != null || numbers.some(n => n !== null))
      boxes.forEach(([key, good, message], i) => {
        const field = `${r.id}-${key}`
        if (numbers[i] === null) {
          if (r === all) out.push({ field, message: REQUIRED })
          else if (alone) out.push({ field, message: NOTHING_TO_INHERIT })
        } else if (!good(numbers[i])) out.push({ field, message })
      })
    }
  }
  // Below the grid on screen, so last here.
  if (all) {
    const n = parseNumber(all.downtimeBudget)
    if (n === null) out.push({ field: `${GLOBAL_TARGET}-downtimeBudget`, message: REQUIRED })
    else if (!goodBudget(n)) out.push({ field: `${GLOBAL_TARGET}-downtimeBudget`, message: BUDGET_PROBLEM })
  }
  return out
}
