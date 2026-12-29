// Who decides an objective's target (docs/slo/DESIGN.md 5.2).
//
// Production keeps two systems that do not know of each other: targets by
// service for /slo, and SLO objects by endpoint for the burn charts. Here
// there is one answer to "what is this endpoint held to", found at the nearest
// level that says anything: the endpoint's own SLO, its service's default, the
// default for all services. The table, the Detail tab, the drawers and the
// burn-rate rules all ask `targetFor`. What the two forms that set a target do
// with it is in targetDrafts.js: they need the alert editor, and every page
// needs this.
//
// Production's shapes are kept as stored, thresholds in seconds included; what
// leaves here is in milliseconds, the one unit the screens use.
//
//   SLO object    { id, service, endpoint, errorEnabled, errorBudget,
//                   slowEnabled, slowThreshold, slowBudget, alertsEnabled,
//                   fastBurnReceiver, slowBurnReceiver }
//                 and, ours: errorExcluded, slowExcluded, fastBurnGroupIds,
//                 slowBurnGroupIds
//   default       { id: 'global' | service, errorBudget, slowThreshold,
//                   slowBudget, downtimeBudget, errorExcluded, slowExcluded },
//                 null where it inherits

export const GLOBAL_TARGET = 'global'

/** A stored threshold, in seconds, as the screens say it. */
export const toMs = sec => (sec == null ? null : Math.round(sec * 1000))

// ---------- What an endpoint is held to ----------

// One objective, read down the levels, nearest first. Each number falls through
// on its own, so a service can set how slow is slow and leave how many may be to
// everyone's default, and `from` is the nearest level that set any of them.
//
// A level that says "not counted" ends the search and gives none of its own
// numbers. An objective still short of one there is not counted, whatever it had
// found so far, and `from` is the level that said so. The levels under it are
// read only for a threshold, to show the share of slow requests by.
function resolve(levels, fields) {
  const out = Object.fromEntries(fields.map(f => [f, null]))
  const short = () => fields.some(f => out[f] == null)
  let from = null
  let counted = true
  for (const level of levels) {
    if (!short()) break
    if (level.excluded) {
      if (counted) { counted = false; from = level.from }
      continue
    }
    for (const f of fields) {
      if (out[f] != null || level[f] == null) continue
      out[f] = level[f]
      from ??= level.from
    }
  }
  // Nobody set one of them at any level: there is nothing to judge it on.
  if (short()) counted = false
  return { ...out, budget: counted ? out.budget : null, counted, from: from ?? 'global' }
}

const defaultsAt = (id, from, sloTargets) => {
  const t = (sloTargets ?? []).find(x => x.id === id)
  return t ? [{
    error: { from, excluded: !!t.errorExcluded, budget: t.errorBudget },
    latency: { from, excluded: !!t.slowExcluded, budget: t.slowBudget, thresholdMs: toMs(t.slowThreshold) },
  }] : []
}

function objectives(levels) {
  return {
    error: resolve(levels.map(l => l.error).filter(Boolean), ['budget']),
    latency: resolve(levels.map(l => l.latency).filter(Boolean), ['budget', 'thresholdMs']),
  }
}

const defaultLevels = (service, sloTargets) => [
  ...(service && service !== GLOBAL_TARGET ? defaultsAt(service, 'service', sloTargets) : []),
  ...defaultsAt(GLOBAL_TARGET, 'global', sloTargets),
]

/**
 * What one endpoint is held to: `{ error: { budget, counted, from }, latency:
 * { budget, thresholdMs, counted, from }, slo }`. Budgets are percentages and
 * null when the objective is not counted; the threshold is given even then, when
 * a level that is counted has one, because the share of slow requests is still
 * shown. `from` is 'endpoint', 'service' or 'global'; `slo` is the endpoint's own
 * object, or null.
 */
export function targetFor(service, endpoint, { slos, sloTargets } = {}) {
  const slo = (slos ?? []).find(s => s.service === service && s.endpoint === endpoint) ?? null
  // `errorEnabled` is production's "has a target of its own". One it does not
  // have is not a level at all, whatever numbers the object still carries.
  const own = slo && {
    error: slo.errorExcluded ? { from: 'endpoint', excluded: true } : slo.errorEnabled ? { from: 'endpoint', budget: slo.errorBudget } : null,
    latency: slo.slowExcluded ? { from: 'endpoint', excluded: true }
      : slo.slowEnabled ? { from: 'endpoint', budget: slo.slowBudget, thresholdMs: toMs(slo.slowThreshold) } : null,
  }
  return { ...objectives([...(own ? [own] : []), ...defaultLevels(service, sloTargets)]), slo }
}

/** A service's default, as an endpoint with nothing of its own would have it; the default for all with no service. */
export const serviceTargetFor = (service, { sloTargets } = {}) => objectives(defaultLevels(service, sloTargets))

/** How much of the time CubeAPM itself may be down: `{ budget }`, null when nobody has said. */
export const downtimeTargetFor = ({ sloTargets } = {}) => ({
  budget: (sloTargets ?? []).find(t => t.id === GLOBAL_TARGET)?.downtimeBudget ?? null,
})
