import { useCallback, useMemo, useState } from 'react'
import { Plus, EyeOff, Eye, Trash2, Settings2, Play, Variable } from 'lucide-react'
import MetricsEditor from '@/components/explore/MetricsEditor'
import LogsEditor from '@/components/explore/LogsEditor'
import ExSelect from '@/components/explore/ExSelect'
import '@/components/explore/explore-page.css'
import {
  initialState, applyIncoming, draftQuery, tabsFor, setTab, setEditor, setDatasource as exSetDatasource, isMetricsSource,
} from '@/utils/explore/editorState'
import { buildQuickQuery, buildAdvancedQuery, buildLogsqlQuery, emptyPair } from '@/utils/explore/builders'
import {
  panelType, panelTypeLabel, panelProblem, blankQuery, unitForModel, rowsToPx,
} from '@/utils/dashboards/model'
import { usePanelData } from './usePanelData'
import { labelKeysOf, queryName } from './panelSeries'
import PanelCard from './PanelCard'
import { ThresholdsDrawer, MappingsDrawer } from './ColorDrawers'

// ---------- One query's editor state ↔ a saved query ----------

const DATASOURCE_TABS = [
  { value: 'prometheus', label: 'Metrics' },
  { value: 'vlogs', label: 'Logs' },
  { value: 'traces', label: 'Traces' },
]

/** A saved query → an Explore editor state on it, plus the query's settings. */
function toEdit(q) {
  const page = applyIncoming(initialState(), { datasource: q.datasource || 'prometheus', model: q.model, query: q.query })
  const { model: _model, query: _query, datasource: _datasource, ...settings } = q
  // A unit that matches what the calculation reads in follows the calculation
  // as it changes; one picked by hand stays.
  return { ...settings, unitAuto: !q.unit || q.unit === unitForModel(q.model), page }
}

/** The editor state → the query a panel saves. */
export function fromEdit(e) {
  const { page, unitAuto, ...settings } = e
  const datasource = page.datasource
  const editor = page.editors[datasource]
  const tab = editor.tab
  const model = tab === 'code' ? null : editor[tab]?.model ?? null
  const unit = unitAuto || !settings.unit ? unitForModel(model) : settings.unit
  return { ...settings, unit, datasource, query: draftQuery(page), model }
}

/**
 * A variable added as a filter: the query's row on that label is replaced, or
 * the first empty row filled, or a row appended — with `{{name}}` as its value.
 */
function withVariableFilter(e, variable) {
  const ds = e.page.datasource
  const editor = e.page.editors[ds]
  const token = `{{${variable.name}}}`
  const label = variable.label
  const put = pairs => {
    const list = [...(pairs ?? [])]
    const row = { label, operator: variable.multi ? '=~' : '=', values: [token] }
    const at = list.findIndex(p => p.label === label)
    if (at >= 0) list[at] = row
    else {
      const blank = list.findIndex(p => !p.label)
      if (blank >= 0) list[blank] = row
      else list.push(row)
    }
    return list
  }
  if (isMetricsSource(ds)) {
    const tab = editor.tab === 'advanced' ? 'advanced' : 'quick'
    const model = { ...editor[tab].model, labelPairs: put(editor[tab].model.labelPairs) }
    const query = tab === 'quick' ? buildQuickQuery(model) : buildAdvancedQuery(model)
    return { ...e, page: setEditor({ ...e.page }, { ...editor, tab, [tab]: { model, query } }) }
  }
  const model = { ...editor.builder.model, labelPairs: put(editor.builder.model.labelPairs ?? [emptyPair()]) }
  return { ...e, page: setEditor(e.page, { ...editor, tab: 'builder', builder: { model, query: buildLogsqlQuery(model) } }) }
}

// ---------- Small controls ----------

function Field({ label, children, hint }) {
  return (
    <span className="dbe-field" title={hint}>
      <span className="dbe-field-lbl">{label}</span>
      {children}
    </span>
  )
}

function Select({ label, value, options, onChange, width = 130, hint }) {
  return (
    <Field label={label} hint={hint}>
      <ExSelect value={value} options={options} onChange={onChange} ariaLabel={label} width={width} searchable={options.length > 8} />
    </Field>
  )
}

function Toggle({ label, checked, onChange, hint }) {
  return (
    <label className="dbe-toggle" title={hint}>
      <input type="checkbox" role="switch" checked={!!checked} onChange={e => onChange(e.target.checked)} />
      <span className="dbe-switch" aria-hidden="true" />
      {label}
    </label>
  )
}

const FORMULAS = [{ value: 'last', label: 'Latest' }, { value: 'avg', label: 'Average' }, { value: 'sum', label: 'Sum' }]
const UNITS = [{ value: 'number', label: 'Number' }, { value: 'time', label: 'Time' }]
const LEGEND_POS = [{ value: 'right', label: 'Right' }, { value: 'bottom', label: 'Bottom' }, { value: 'none', label: 'None' }]

// ---------- The editor ----------

/**
 * The panel editor (study §5): which queries, how they are built, and how the
 * panel shows them, over a live preview at the size the panel will take on the
 * dashboard.
 *
 * The query editors are Explore's (Quick, Advanced and Code for Metrics;
 * Builder and Code for Logs and Traces), as in production and as the alert
 * editor already uses them, so a query reads the same in all three places.
 * What differs from production, each one a defect of its own there:
 *
 *   - Add Column selects the column it adds (D3).
 *   - The preview runs as the panel opens, and again on Generate (rule 5).
 *   - Each dashboard variable is one click away as a filter (D12).
 *   - Every drawer closes on ✕, Escape and Done (D5).
 *   - Save says why it is disabled.
 *
 * `onSave(panel)` receives the whole panel; `onCancel` discards.
 */
export default function PanelEditor({ initialPanel, variables = [], varValues = {}, range, onSave, onCancel, onOpenLink }) {
  const type = initialPanel.type
  const meta = panelType(type)
  const [title, setTitle] = useState(initialPanel.title ?? '')
  const [config, setConfig] = useState(() => {
    const { queries: _queries, ...rest } = initialPanel.config ?? {}
    return rest
  })
  // A one-query type edits its first query only, so a scorecard saved with a
  // second (from before scorecards were one value) saves with one.
  const [edits, setEdits] = useState(() => {
    const queries = initialPanel.config?.queries ?? []
    return (meta?.queries === 'one' ? queries.slice(0, 1) : queries).map(toEdit)
  })
  const [active, setActive] = useState(0)
  const [drawer, setDrawer] = useState(null)
  // What the preview draws: the queries as of the last Generate. Opening the
  // editor counts as one.
  const [generated, setGenerated] = useState(() => (initialPanel.config?.queries ?? []))

  const draftQueries = useMemo(() => edits.map(fromEdit), [edits])
  const dirty = JSON.stringify(draftQueries.map(q => [q.datasource, q.query, q.hidden])) !== JSON.stringify(generated.map(q => [q.datasource, q.query, q.hidden]))

  // The panel as it would be saved now — titles, units and colours apply to
  // the preview at once; only the queries wait for Generate.
  const previewQueries = useMemo(() => generated.map((g, i) => ({ ...(draftQueries[i] ?? g), datasource: g.datasource, query: g.query, model: g.model, hidden: g.hidden })), [generated, draftQueries])
  const panel = useMemo(() => ({ ...initialPanel, title, config: { ...config, queries: previewQueries } }), [initialPanel, title, config, previewQueries])
  const savePanel = useMemo(() => ({ ...initialPanel, title: title.trim(), config: { ...config, queries: draftQueries } }), [initialPanel, title, config, draftQueries])
  const data = usePanelData(panel, range, { variables, varValues })
  const labelKeys = useMemo(() => labelKeysOf(data.results), [data.results])
  const problem = panelProblem(savePanel)

  const generate = useCallback(() => setGenerated(edits.map(fromEdit)), [edits])
  const setCfg = patch => setConfig(c => ({ ...c, ...patch }))
  const setLegend = patch => setConfig(c => ({ ...c, legend: { ...(c.legend ?? {}), ...patch } }))
  const editQuery = (i, fn) => setEdits(list => list.map((e, j) => (j === i ? fn(e) : e)))
  const cur = edits[active]

  const addQuery = () => {
    const base = blankQuery(cur?.page.datasource ?? 'prometheus', { single: type === 'scorecard', records: type === 'logs' })
    setEdits(list => [...list, toEdit(base)])
    setActive(edits.length)
  }
  const removeQuery = i => {
    setEdits(list => list.filter((_, j) => j !== i))
    setGenerated(list => list.filter((_, j) => j !== i))
    setActive(a => Math.max(0, Math.min(a, edits.length - 2)))
  }

  const maxQueries = meta?.queries === 'many' ? 8 : 1
  const tabLabel = (e, i) => e.title || `Column ${i + 1}`
  const datasourceTabs = type === 'logs' ? DATASOURCE_TABS.filter(d => d.value !== 'prometheus') : DATASOURCE_TABS
  const filterable = variables.filter(v => v.name && v.label && (
    cur && (isMetricsSource(cur.page.datasource) ? v.source === 'metric_label' : v.source !== 'metric_label' && v.source !== 'static')))

  const width = Math.max(type === 'scorecard' ? 3 : 4, initialPanel.layout?.w ?? meta?.size.w ?? 6)
  const previewH = Math.min(460, Math.max(type === 'scorecard' ? 150 : 220, rowsToPx(initialPanel.layout?.h ?? meta?.size.h ?? 6)))

  const queryOptions = (e, i) => {
    const q = draftQueries[i]
    const unit = q.unit
    const colourable = type === 'scorecard' || type === 'table' || type === 'bar_horizontal'
    return (
      <div className="dbe-qopts">
        {meta?.queries !== 'one' && (
          <Field label="Title">
            <input className="dbp-input" value={e.title ?? ''} placeholder={queryName({ ...q, title: '' }, i)} onChange={ev => editQuery(i, x => ({ ...x, title: ev.target.value }))} aria-label={`${tabLabel(e, i)} title`} />
          </Field>
        )}
        {type !== 'logs' && <Select label="Type" value={unit} options={UNITS} onChange={u => editQuery(i, x => ({ ...x, unit: u, unitAuto: false }))} width={110} hint="How values are written: plain numbers, or durations (the engine's latency is in seconds)." />}
        {colourable && (
          <>
            <button type="button" className={`hbtn small${e.thresholds?.steps?.length ? ' brand-lit' : ''}`} onClick={() => setDrawer({ kind: 'thresholds', index: i })}>
              <Settings2 aria-hidden="true" />Colours{e.thresholds?.steps?.length ? ` · ${e.thresholds.steps.length}` : ''}
            </button>
            <button type="button" className={`hbtn small${e.mappings?.length ? ' brand-lit' : ''}`} onClick={() => setDrawer({ kind: 'mappings', index: i })}>
              <Settings2 aria-hidden="true" />Mappings{e.mappings?.length ? ` · ${e.mappings.length}` : ''}
            </button>
          </>
        )}
      </div>
    )
  }

  const labelOptions = [{ value: '', label: 'All labels' }, ...labelKeys.map(k => ({ value: k, label: k }))]
  const panelOptions = () => {
    const legend = config.legend ?? {}
    const labels = <Select label="Labels" value={legend.label?.[0] ?? ''} options={labelOptions} onChange={v => setLegend({ label: v ? [v] : [] })} hint="Which label names each series. All labels uses every label that differs between them." />
    const value = <Select label={type === 'linechart' ? 'Legend value' : 'Value'} value={legend.formula ?? 'avg'} options={FORMULAS} onChange={v => setLegend({ formula: v })} width={110} hint="How a series becomes one figure: its last point, its average over the window, or its sum." />
    switch (type) {
      case 'linechart':
        return <>{labels}<Select label="Legend" value={legend.pos ?? 'right'} options={LEGEND_POS} onChange={v => setLegend({ pos: v })} width={110} />{value}<Toggle label="Stack" checked={config.stack} onChange={v => setCfg({ stack: v })} /></>
      case 'scorecard':
        return value
      case 'table':
        return (
          <>
            {labels}{value}
            <Select
              label="Default sort"
              value={config.defaultSortCol ?? 0}
              options={[{ value: 0, label: 'Label' }, ...edits.map((e, i) => ({ value: i + 1, label: `${tabLabel(e, i)} (highest first)` }))]}
              onChange={v => setCfg({ defaultSortCol: v })}
              width={170}
            />
            <Toggle label="Search" checked={config.showSearch} onChange={v => setCfg({ showSearch: v })} />
          </>
        )
      case 'logs': {
        const lc = config.logs ?? {}
        const setLogs = patch => setCfg({ logs: { ...lc, ...patch } })
        const fieldOptions = [...new Set([...(data.results[0]?.rows ?? []).flatMap(r => Object.keys(r).filter(k => !k.startsWith('_'))), ...(lc.fields ?? [])])].sort()
        return (
          <>
            <Toggle label="Search" checked={config.showSearch} onChange={v => setCfg({ showSearch: v })} />
            <Toggle label="All fields" checked={lc.showAllFields} onChange={v => setLogs({ showAllFields: v })} />
            {!lc.showAllFields && (
              <Field label="Fields">
                <ExSelect multiple searchable value={lc.fields ?? []} options={fieldOptions} onChange={v => setLogs({ fields: v })} ariaLabel="Fields" width={190} renderValue={() => (lc.fields?.length ? lc.fields.join(', ') : 'None')} />
              </Field>
            )}
            <Toggle label="Fields selector" checked={lc.showFieldsSelector} onChange={v => setLogs({ showFieldsSelector: v })} hint="Lets a viewer choose the columns without editing the dashboard." />
            <Toggle label="Message" checked={lc.showText !== false} onChange={v => setLogs({ showText: v })} />
            <Toggle label="Stream" checked={lc.showStream} onChange={v => setLogs({ showStream: v })} />
            <Toggle label="Row menu" checked={lc.showMenu !== false} onChange={v => setLogs({ showMenu: v })} />
            <Toggle label="Load on scroll" checked={lc.loadOnScroll !== false} onChange={v => setLogs({ loadOnScroll: v })} />
          </>
        )
      }
      case 'bar_horizontal':
      case 'treemap':
        return <>{labels}{value}</>
      case 'pie':
        return <>{labels}<Select label="Legend" value={legend.pos ?? 'right'} options={LEGEND_POS} onChange={v => setLegend({ pos: v })} width={110} />{value}</>
      default:
        return null
    }
  }

  const drawerQuery = drawer ? edits[drawer.index] : null

  return (
    <div className="dbe">
      {type === 'markdown' ? (
        <div className="dbe-md">
          <label htmlFor="dbe-md-text" className="dbe-field-lbl">Markdown</label>
          <textarea
            id="dbe-md-text"
            className="dbp-input mono"
            rows={9}
            value={config.markdown?.text ?? ''}
            placeholder={'## Heading\n**Bold**, *italic*, `code`, [a link](https://…)\n- a list'}
            onChange={e => setCfg({ markdown: { ...(config.markdown ?? {}), text: e.target.value } })}
          />
          <Field label="Font size">
            <span className="dbe-suffix"><input type="number" min={9} max={48} className="dbp-input num" value={config.markdown?.fontSize ?? 14} onChange={e => setCfg({ markdown: { ...(config.markdown ?? {}), fontSize: Number(e.target.value) || 14 } })} aria-label="Font size in pixels" /><span>px</span></span>
          </Field>
        </div>
      ) : (
        <div className="ex-card dbe-query-card">
          {meta?.queries !== 'one' && (
            <div className="dbe-qtabs">
              <div className="tabbar" role="tablist" aria-label="Queries">
                {edits.map((e, i) => (
                  <button key={i} type="button" role="tab" aria-selected={i === active} className={`tab${i === active ? ' active' : ''}${e.hidden ? ' muted' : ''}`} onClick={() => setActive(i)}>
                    {tabLabel(e, i)}{e.hidden && <EyeOff aria-label="hidden" />}
                  </button>
                ))}
              </div>
              {edits.length < maxQueries && (
                <button type="button" className="hbtn small" onClick={addQuery}><Plus aria-hidden="true" />Add column</button>
              )}
              {edits.length > 1 && (
                <span className="dbe-qtabs-right">
                  <button type="button" className="hbtn small" onClick={() => editQuery(active, e => ({ ...e, hidden: !e.hidden }))}>
                    {cur?.hidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{cur?.hidden ? 'Show' : 'Hide'} {tabLabel(cur, active)}
                  </button>
                  <button type="button" className="hbtn small danger" onClick={() => removeQuery(active)}><Trash2 aria-hidden="true" />Remove {tabLabel(cur, active)}</button>
                </span>
              )}
            </div>
          )}
          {cur && (
            <>
              <div className="ex-card-head">
                <div className="tabbar" role="tablist" aria-label="Datasource">
                  {datasourceTabs.map(d => (
                    <button key={d.value} type="button" role="tab" aria-selected={cur.page.datasource === d.value} className={`tab${cur.page.datasource === d.value ? ' active' : ''}`}
                      onClick={() => editQuery(active, e => ({ ...e, page: exSetDatasource(e.page, d.value) }))}>
                      {d.label}
                    </button>
                  ))}
                  <button type="button" role="tab" aria-selected={false} aria-disabled="true" className="tab is-disabled" title="Mobile data isn't queryable in this build yet">Mobile</button>
                </div>
                <div className="seg-toggle" role="tablist" aria-label="Query mode">
                  {tabsFor(cur.page.datasource).map(t => {
                    const on = cur.page.editors[cur.page.datasource].tab === t.value
                    return <button key={t.value} type="button" role="tab" aria-selected={on} className={`seg${on ? ' active' : ''}`} onClick={() => editQuery(active, e => ({ ...e, page: setTab(e.page, t.value) }))}>{t.label}</button>
                  })}
                </div>
              </div>
              <div className="ex-card-editor" onKeyDown={ev => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); generate() } }}>
                {isMetricsSource(cur.page.datasource) ? (
                  <MetricsEditor state={cur.page.editors.prometheus} onChange={ed => editQuery(active, e => ({ ...e, page: setEditor(e.page, ed) }))} onSubmit={generate} range={range} />
                ) : (
                  <LogsEditor key={`${active}:${cur.page.datasource}`} datasource={cur.page.datasource} state={cur.page.editors[cur.page.datasource]} onChange={ed => editQuery(active, e => ({ ...e, page: setEditor(e.page, ed) }))} onSubmit={generate} range={range} />
                )}
              </div>
              {filterable.length > 0 && cur.page.editors[cur.page.datasource].tab !== 'code' && (
                <div className="dbe-varfilters">
                  <Variable aria-hidden="true" />
                  <span>Filter by a dashboard variable:</span>
                  {filterable.map(v => (
                    <button key={v.name} type="button" className="hbtn small" onClick={() => editQuery(active, e => withVariableFilter(e, v))}>
                      {v.label} = <code>{`{{${v.name}}}`}</code>
                    </button>
                  ))}
                </div>
              )}
              {type === 'logs' && /\|\s*stats\b/.test(draftQueries[active]?.query ?? '') && (
                <p className="dbe-hint">A Logs Table lists records, so the stats pipe is ignored here.</p>
              )}
            </>
          )}
        </div>
      )}

      {type !== 'markdown' && (
        <div className="dbe-bar">
          <button type="button" className={`hbtn ${dirty ? 'primary' : ''}`} onClick={generate} disabled={!dirty} title={dirty ? 'Draw the preview with these queries (Ctrl/⌘+Enter)' : 'The preview is up to date'}>
            <Play aria-hidden="true" />Generate {panelTypeLabel(type)}
          </button>
          {cur && queryOptions(cur, active)}
        </div>
      )}
      {type !== 'markdown' && <div className="dbe-bar options" role="group" aria-label="Display options">{panelOptions()}</div>}

      <div className="dbe-preview-wrap">
        <div className="dbe-preview-lbl">Preview · {width} of 12 columns wide, as on the dashboard</div>
        <div className="dbe-preview" style={{ width: `${(width / 12) * 100}%`, height: previewH }}>
          <PanelCard panel={{ ...panel, title: title || '' }} mode="preview" range={range} variables={variables} varValues={varValues} data={data} onOpenLink={onOpenLink} />
        </div>
      </div>

      <div className="dbe-foot">
        <span className="dbe-field grow">
          <label htmlFor="dbe-title" className="dbe-field-lbl">Panel title</label>
          <input id="dbe-title" className="dbp-input" value={title} placeholder={`e.g. ${type === 'scorecard' ? 'Error rate' : type === 'logs' ? 'Payment errors' : 'Latency by service'}`} onChange={e => setTitle(e.target.value)} />
        </span>
        <span className="dbe-foot-actions">
          {problem && <span className="dbe-problem" role="status">{problem}</span>}
          <button type="button" className="hbtn" onClick={onCancel}>Cancel</button>
          <button type="button" className="hbtn primary" disabled={!!problem} onClick={() => onSave(savePanel)}>
            {initialPanel.id == null ? 'Add panel' : 'Save panel'}
          </button>
        </span>
      </div>

      {drawer?.kind === 'thresholds' && drawerQuery && (
        <ThresholdsDrawer
          title={tabLabel(drawerQuery, drawer.index)}
          thresholds={drawerQuery.thresholds}
          unitHint={draftQueries[drawer.index]?.unit === 'time' ? 'in seconds' : null}
          onChange={t => editQuery(drawer.index, e => ({ ...e, thresholds: t ?? undefined }))}
          onClose={() => setDrawer(null)}
        />
      )}
      {drawer?.kind === 'mappings' && drawerQuery && (
        <MappingsDrawer
          title={tabLabel(drawerQuery, drawer.index)}
          mappings={drawerQuery.mappings}
          onChange={m => editQuery(drawer.index, e => ({ ...e, mappings: m ?? undefined }))}
          onClose={() => setDrawer(null)}
        />
      )}
    </div>
  )
}
