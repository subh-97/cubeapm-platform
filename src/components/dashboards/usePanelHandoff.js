import { useCallback } from 'react'
import { newLogsqlPipe } from '@/utils/explore/builders'
import { cleanModel } from '@/utils/explore/editorState'
import { queryText, substituteVariables, substituteModel } from '@/utils/dashboards/model'
import { queryName } from './panelSeries'

/**
 * A query as it leaves the dashboard: variables resolved to what is selected,
 * and — for a list of logs, which neither a chart nor a rule can read — a
 * `stats count()` added so Explore draws it and an alert can compare it.
 */
export function handoffQuery(query, { variables = [], varValues = {}, counted = false } = {}) {
  let model = substituteModel(cleanModel(query.model), variables, varValues)
  let text = substituteVariables(queryText(query), variables, varValues)
  if (counted && query.datasource !== 'prometheus' && !/\|\s*stats\b/.test(text)) {
    if (model?.type === 'builder') model = { ...model, pipes: [...(model.pipes ?? []), newLogsqlPipe('stats')] }
    text = `${text.trim() || '*'} | stats count()`
  }
  return { datasource: query.datasource || 'prometheus', query: text, model, unit: query.unit }
}

/**
 * The panel's colours as a rule's tiers: a value turns the panel amber at its
 * warning threshold and red at its critical one, so the rule fires at those
 * same figures (the alert payloads' convention, editorPayloads.js). A Quick
 * latency is in seconds here and in milliseconds in the rule editor.
 */
export function tiersFromThresholds(query) {
  const steps = query?.thresholds?.steps ?? []
  const scale = /^latency_/.test(cleanModel(query?.model)?.calculate ?? '') ? 1000 : 1
  const tiers = {}
  for (const name of ['warning', 'critical']) {
    const values = steps.filter(s => s.status === name && Number.isFinite(Number(s.value))).map(s => Number(s.value))
    if (values.length) tiers[name] = { op: '>=', threshold: Number((Math.min(...values) * scale).toPrecision(6)) }
  }
  return Object.keys(tiers).length ? tiers : null
}

/**
 * What a panel's ⋮ does with Create Alert and Explore: the query travels to
 * the rule editor or to Explore through App's openLink, with the dashboard's
 * variables put in, so the rule watches what the panel showed.
 * `onEdit`, `onClone`, `onDelete` handle the builder's own items.
 */
export function usePanelHandoff({ variables, varValues, onOpenLink, onEdit, onClone, onDelete }) {
  return useCallback((item, panel) => {
    if (item.id === 'edit') return onEdit?.(panel)
    if (item.id === 'clone') return onClone?.(panel)
    if (item.id === 'delete') return onDelete?.(panel)
    const [kind, idx] = String(item.id).split(':')
    const q = panel.config?.queries?.[Number(idx)]
    if (!q) return undefined
    const counted = panel.type === 'logs'
    const out = handoffQuery(q, { variables, varValues, counted })
    const title = substituteVariables(panel.title || '', variables, varValues)
    if (kind === 'alert') {
      return onOpenLink?.({
        view: 'alertEditor',
        ...out,
        tiers: tiersFromThresholds(q),
        name: [title, (panel.config.queries.length > 1 ? queryName(q, Number(idx)) : '')].filter(Boolean).join(' · '),
      })
    }
    if (kind === 'explore') {
      return onOpenLink?.({ view: 'explore', ...out, formula: panel.config?.legend?.formula ?? 'avg' })
    }
    return undefined
  }, [variables, varValues, onOpenLink, onEdit, onClone, onDelete])
}
