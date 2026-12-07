import { useMemo, useState } from 'react'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import FilterSelect from '@/components/shared/FilterSelect'
import InfoTip from '@/components/shared/InfoTip'
import GeneratedQuery from '@/components/explore/GeneratedQuery'
import { copyText } from '@/utils/clipboard'
import { fmtNum } from './pgFormat'

const VIEWS = [{ id: 'tree', label: 'Tree' }, { id: 'json', label: 'JSON' }]

const flatten = root => {
  const out = []
  const walk = n => { out.push(n); n.children.forEach(walk) }
  walk(root)
  return out
}

/** The plan's operations as a path, for the picker: `Aggregate → Gather → Seq Scan`. */
const planPath = root => {
  const names = []
  let n = root
  while (n) { names.push(n.type); n = n.children[0] }
  return names.join(' → ')
}

// EXPLAIN's own JSON shape, rebuilt from the tree, for the JSON view and Copy.
function explainJson(n) {
  return {
    'Node Type': n.type,
    ...(n.relation ? { 'Relation Name': n.relation } : null),
    'Total Cost': n.cost,
    'Plan Rows': n.rows,
    ...n.attrs,
    ...(n.children.length ? { Plans: n.children.map(explainJson) } : null),
  }
}

// The column a filter tests, for the index hint: `Filter: (customer_id = ?)`.
const filterColumn = n => n.attrs?.Filter?.match(/\(?\s*([a-z_][\w.]*)\s*=/i)?.[1] ?? null

/**
 * Execution plan (estimated), as a tree table (docs/query-insights/DESIGN.md
 * D6): each node's estimated rows and cost, and the share of the plan's cost it
 * adds itself, so the expensive node stands out where production listed every
 * attribute in one grey line (R17). The costliest node is marked and opens
 * selected; a selected node's attributes are listed under the table. JSON is
 * EXPLAIN's own shape, with Copy.
 */
export default function PgPlan({ plans }) {
  const [planIdx, setPlanIdx] = useState(0)
  const [view, setView] = useState('tree')
  const plan = plans[Math.min(planIdx, plans.length - 1)]
  const nodes = useMemo(() => (plan ? flatten(plan) : []), [plan])
  const costliest = useMemo(() => nodes.reduce((a, n) => (n.self > (a?.self ?? -1) ? n : a), null), [nodes])
  const [picked, setPicked] = useState(null)
  const sel = nodes.find(n => n.id === picked) ?? costliest
  const [expanded, setExpanded] = useState(null)
  const open = expanded ?? new Set(nodes.map(n => n.id))
  const json = useMemo(() => (plan ? JSON.stringify([{ Plan: explainJson(plan) }], null, 2) : ''), [plan])

  if (!plan) {
    return (
      <div className="panel" id="pg-plan">
        <div className="panel-head"><div className="panel-head-left">Execution plan (estimated)</div></div>
        <div className="err-empty">No plan: the collector does not EXPLAIN transaction control and utility statements.</div>
      </div>
    )
  }

  const labels = plans.map((p, i) => `Plan ${i + 1} of ${plans.length} · ${planPath(p)}`)
  const ratio = sel?.relationRows && sel.rows ? sel.relationRows / sel.rows : 0
  const hint = sel === costliest && sel?.type?.includes('Seq Scan') && sel.filter && ratio >= 1000
    ? { rel: sel.relation, col: filterColumn(sel), ratio }
    : null

  const columns = [
    {
      key: 'type', label: 'Node', align: 'left', sortable: false,
      render: n => (
        <span className="pg-plan-node">
          <strong>{n.type}</strong>
          {n.relation && <> on <span className="pg-table-chip mono">{n.relation}</span></>}
          {n.detail && <span className="pg-muted"> · {n.detail}</span>}
          {n.id === costliest?.id && <span className="pg-cost-chip">Highest cost</span>}
        </span>
      ),
    },
    { key: 'rows', label: 'Rows (est.)', sortable: false, render: n => fmtNum(n.rows) },
    { key: 'cost', label: 'Cost', sortable: false, render: n => n.cost.toLocaleString('en-US', { maximumFractionDigits: 2 }) },
    { key: 'selfPct', label: 'Self cost', sortable: false, render: n => <CellBar fill={n.selfPct}>{n.selfPct < 0.1 ? '< 0.1%' : `${n.selfPct.toFixed(1)}%`}</CellBar> },
  ]

  return (
    <div className="panel" id="pg-plan">
      <div className="panel-head">
        <div className="panel-head-left">
          Execution plan (estimated)
          <InfoTip label="About the plan">
            From EXPLAIN, without running the query: rows and cost are the planner&apos;s estimates,
            not what happened. Self cost is the share of the plan&apos;s cost a node adds on its own.
          </InfoTip>
          <div className="seg-toggle" role="tablist" aria-label="Plan view">
            {VIEWS.map(v => (
              <div key={v.id} role="tab" tabIndex={0} aria-selected={view === v.id} className={`seg${view === v.id ? ' active' : ''}`}
                onClick={() => setView(v.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView(v.id) } }}>
                {v.label}
              </div>
            ))}
          </div>
        </div>
        <div className="panel-head-right">
          {plans.length > 1 && (
            <FilterSelect label="Plan" hideLabel value={labels[planIdx]} options={labels} onSelect={v => { setPlanIdx(Math.max(0, labels.indexOf(v))); setPicked(null); setExpanded(null) }} />
          )}
          <button type="button" className="hbtn" onClick={() => copyText(json)}>Copy plan</button>
        </div>
      </div>
      {view === 'json' ? (
        <GeneratedQuery query={json} title="EXPLAIN (FORMAT JSON)" className="pg-plan-json" />
      ) : (
        <>
          <SortableTable
            columns={columns}
            rows={[plan]}
            rowKey={n => n.id}
            sortable={false}
            selectedKey={sel?.id}
            onRowClick={n => setPicked(n.id)}
            tree={{ childrenOf: n => n.children, expanded: open, onToggle: k => setExpanded(() => { const s = new Set(open); if (s.has(k)) s.delete(k); else s.add(k); return s }) }}
          />
          {hint && (
            <p className="pg-plan-hint">
              <strong>Sequential scan with a filter:</strong> about {fmtNum(hint.ratio)} rows read for each row
              returned. An index on <span className="mono">{hint.rel}({hint.col ?? '…'})</span> may help. <span className="pg-muted">A heuristic, not a recommendation from the database.</span>
            </p>
          )}
          {sel && (
            <dl className="pg-plan-attrs" aria-label={`${sel.type} attributes`}>
              <div className="pg-plan-attrs-head">{sel.type}{sel.relation ? ` on ${sel.relation}` : ''}</div>
              {Object.entries(sel.attrs).map(([k, v]) => (
                <div key={k} className="pg-plan-attr"><dt>{k}</dt><dd className="mono">{v}</dd></div>
              ))}
            </dl>
          )}
        </>
      )}
    </div>
  )
}
