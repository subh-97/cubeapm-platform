import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeftRight } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import AppLink from '@/components/shared/AppLink'
import CaptureTrend from '@/components/profiles/CaptureTrend'
import DiffChanges from '@/components/profiles/DiffChanges'
import DiffGraph from '@/components/profiles/DiffGraph'
import FrameSearch from '@/components/profiles/FrameSearch'
import GroupBy from '@/components/profiles/GroupBy'
import PickSelect from '@/components/profiles/PickSelect'
import { HueSquare } from '@/components/profiles/ProfileCells'
import { searchOf } from '@/components/profiles/flameLook'
import { useGraphFocus } from '@/components/profiles/useGraphFocus'
import EmptyState from '@/components/shared/EmptyState'
import ViewToggle from '@/components/shared/ViewToggle'
import {
  PROFILE_TYPES, capturesOfService, measureOf, profileById, profileTree, profiledServices, profiledTypes, sampleTypesOf, servedRequests,
} from '@/data/profiles'
import { BASE_TIME } from '@/data/timeWindow'
import { findFrame, functionsOf, groupTree, mergeTrees, patternOf, widestFrame } from '@/utils/flame'
import { formatAmount, formatMoment, sampleTypeLabel, shortChange } from '@/utils/profileFormat'
import { DIFF_PER_REQUEST, parseProfileDiffSearch, profileDiffSearch, profileWith } from '@/utils/profilesUrl'
import { profileUrl, routeUrl } from '@/utils/route'
import { sameSearch } from '@/utils/searchParams'
import '@/components/alerts/shared/alerts-shared.css'
import '@/components/profiles/profiles.css'

const NOW = BASE_TIME.getTime()
const DAY = 24 * 3600 * 1000
const MARGIN = 10 * 60 * 1000
const DIFF_PATH = routeUrl({ view: 'profileDiff' })
const LIST_PATH = routeUrl({ view: 'profiles' })
const isDiff = pathname => pathname.replace(/\/$/, '') === DIFF_PATH

// The types that grow with the requests served, so that dividing by them means
// something. What is held at the end of a capture does not.
const PER_REQUEST = ['cpu', 'wall_time', 'alloc_space', 'lock_time']
// Two totals this close are one figure.
const SAME_TOTAL = 0.01

/**
 * Two profiles compared, /profiles/diff (docs/profiles/DESIGN.md 3.7): where the
 * difference between them is.
 *
 * The sides are Baseline and Compared in every word on the page and every change
 * is measured from the baseline, so nothing said here is untrue after Swap or
 * between two hosts. The address is the page's only state and keeps production's
 * names for them, `baseline` and `head`.
 */
export default function ProfileDiffView({ goHome }) {
  const navigate = useNavigate()
  const { pathname, search, state: entry } = useLocation()
  const ids = useMemo(() => parseProfileDiffSearch(search), [search])
  const baseId = useMemo(() => profileById(ids.baseline)?.id ?? null, [ids.baseline])
  const headId = useMemo(() => profileById(ids.head)?.id ?? null, [ids.head])
  const baseline = useMemo(() => profileById(baseId), [baseId])
  const head = useMemo(() => profileById(headId), [headId])
  const side = head ?? baseline

  const sampleTypes = useMemo(() => (side ? sampleTypesOf(side) : []), [side])
  const names = useMemo(() => sampleTypes.map(t => t.name), [sampleTypes])
  const state = useMemo(() => {
    const asked = parseProfileDiffSearch(search, side ? names : null)
    return {
      ...asked,
      // An id kept from an earlier session names the same capture under today's.
      baseline: baseId ?? asked.baseline,
      head: headId ?? asked.head,
      per: !side || PER_REQUEST.includes(side.type) ? asked.per : '',
    }
  }, [search, side, names, baseId, headId])

  const printed = profileDiffSearch(state, side ? names : null)
  useEffect(() => {
    if (!isDiff(window.location.pathname) || !isDiff(pathname)) return
    if (pathname === DIFF_PATH && sameSearch(printed, search)) return
    navigate(DIFF_PATH + printed, { replace: true, state: entry })
  }, [navigate, pathname, printed, search, entry])

  const latest = useRef(state)
  useEffect(() => { latest.current = state }, [state])
  const onChange = useCallback((change, how) => {
    const from = profileDiffSearch(latest.current)
    latest.current = profileWith(latest.current, typeof change === 'function' ? change(latest.current) : change)
    const to = profileDiffSearch(latest.current)
    if (to !== from) navigate(DIFF_PATH + to, { replace: how !== 'push', state: entry })
  }, [navigate, entry])

  const listUrl = LIST_PATH + (typeof entry?.list === 'string' ? entry.list : '')
  const comparable = baseline && head && baseline.service === head.service && baseline.type === head.type && baseline.id !== head.id
  const link = (href, text) => <AppLink href={href} onOpen={() => navigate(href, { state: entry })}>{text}</AppLink>

  return (
    <div className="prof-page">
      <PageBar showTime={false} showRefresh={false}>
        <AppLink href="/" onOpen={goHome}>CubeAPM</AppLink>
        <span className="sep">/</span>
        {link(listUrl, 'Profiles')}
        {side && <span className="sep">/</span>}
        {side && link(profileUrl(side.id), side.service)}
        <span className="sep">/</span>
        <span className="current">Compare</span>
      </PageBar>
      <div className="svc-main">
        <Sides state={state} baseline={baseline} head={head} sampleTypes={comparable ? sampleTypes : []} onChange={onChange} />
        {comparable
          ? <Comparison baseline={baseline} head={head} state={state} sampleTypes={sampleTypes} onChange={onChange} />
          : <CannotCompare state={state} baseline={baseline} head={head} />}
      </div>
    </div>
  )
}

/* ---------- the two sides ---------- */

const nameOf = p => `${p.host}, ${formatMoment(p.startMs, NOW)}`

// What sets one side apart from a side it cannot be compared with, before its name.
const nameApart = (p, other) => [
  p.service !== other.service && p.service,
  p.type !== other.type && PROFILE_TYPES[p.type].label,
  nameOf(p),
].filter(Boolean).join(', ')

// What a side can be: the last day of one service and type, and the other side
// or this one where they are older.
function useCaptures(service, type, picked) {
  return useMemo(() => {
    if (!service || !type) return []
    const day = capturesOfService(service, type, NOW - DAY, NOW)
    const older = picked.filter(p => p && p.service === service && p.type === type && !day.some(c => c.id === p.id))
    const known = [...new Map([...day, ...older].map(p => [p.id, p])).values()]
    return known.sort((a, b) => b.startSec - a.startSec).map(p => ({ id: p.id, label: nameOf(p) }))
  }, [service, type, picked])
}

function Sides({ state, baseline, head, sampleTypes, onChange }) {
  // Asked for only while neither side says it.
  const [wanted, setWanted] = useState({ service: '', type: '' })
  const side = head ?? baseline
  const { service, type } = side ?? wanted
  const picked = useMemo(() => [baseline, head], [baseline, head])
  const captures = useCaptures(service, type, picked)
  const mixed = !!baseline && !!head && (baseline.service !== head.service || baseline.type !== head.type)
  const optionsFor = p => (!p || !mixed ? captures
    : [{ id: p.id, label: nameApart(p, p === head ? baseline : head) }, ...captures.filter(c => c.id !== p.id)])
  const picker = (key, label, value) => (
    <PickSelect
      label={label}
      className="prof-select prof-side-pick"
      options={optionsFor(value)}
      value={value?.id ?? ''}
      placeholder="Pick a profile"
      onPick={id => onChange({ [key]: id }, 'push')}
    />
  )
  return (
    <div className="prof-sides">
      {mixed ? null : side ? (
        <span className="prof-type"><HueSquare hue={PROFILE_TYPES[type].hue} />{PROFILE_TYPES[type].label}<span className="mono">{type}</span></span>
      ) : (
        <>
          <PickSelect
            label="Service"
            options={profiledServices().map(s => ({ id: s, label: s }))}
            value={service}
            placeholder="Pick a service"
            onPick={s => setWanted({ service: s, type: profiledTypes(s).includes(type) ? type : profiledTypes(s)[0] })}
          />
          {service && (
            <PickSelect
              label="Profile type"
              options={profiledTypes(service).map(t => ({ id: t, label: PROFILE_TYPES[t].label }))}
              value={type}
              onPick={t => setWanted({ service, type: t })}
            />
          )}
        </>
      )}
      {service && (
        <>
          {picker('baseline', 'Baseline', baseline)}
          <button
            type="button"
            className="hbtn small prof-swap"
            disabled={!baseline && !head}
            title="Swap baseline and compared"
            onClick={() => onChange({ baseline: state.head, head: state.baseline }, 'push')}
          >
            <ArrowLeftRight aria-hidden="true" />Swap
          </button>
          {picker('head', 'Compared', head)}
        </>
      )}
      {sampleTypes.length > 1 && (
        <PickSelect
          label="Sample type"
          className="prof-select prof-sample-type"
          options={sampleTypes.map(t => ({ id: t.name, label: sampleTypeLabel(t) }))}
          value={state.sample_type || sampleTypes[0].name}
          onPick={sample_type => onChange({ sample_type })}
        />
      )}
    </div>
  )
}

function CannotCompare({ state, baseline, head }) {
  const lost = (state.baseline && !baseline && 'baseline') || (state.head && !head && 'compared profile')
  const kind = p => PROFILE_TYPES[p.type].label
  const [title, description] = lost ? [`The ${lost} was not found. Pick another.`, 'It may have come from another workspace, or be older than the data kept here.']
    : !baseline && !head ? ['Pick a baseline and a profile to compare it with', 'Choose a service and a type of profile, then one capture for each side.']
      : !baseline ? ['Pick a baseline to compare this profile with', 'The list holds every capture of the last 24 hours.']
        : !head ? ['Pick a profile to compare with this baseline', 'The list holds every capture of the last 24 hours.']
          : baseline.id === head.id ? ['Both sides are the same profile. Pick another baseline.']
            : baseline.service !== head.service ? ['These profiles are of different services', `One is ${baseline.service}, the other ${head.service}. Pick two of the same service.`]
              : ['These profiles are of different types', `One is ${kind(baseline)}, the other ${kind(head)}. Pick two of the same type.`]
  return <EmptyState title={title} description={description} />
}

/* ---------- the comparison ---------- */

function Comparison({ baseline, head, state, sampleTypes, onChange }) {
  const { runtime, service, type } = head
  const { sample_type, group_by, function_search } = state
  const measure = measureOf(head, sample_type)
  const { unit } = sampleTypes.find(t => t.name === sample_type) ?? sampleTypes[0]
  const byRequest = PER_REQUEST.includes(type)
  const served = useMemo(() => ({ baseline: servedRequests(baseline), head: servedRequests(head) }), [baseline, head])
  const canDivide = served.baseline > 0 && served.head > 0
  const per = state.per === DIFF_PER_REQUEST && canDivide

  const merged = useMemo(() => {
    const side = p => groupTree(profileTree(p, { sampleType: sample_type }), group_by, runtime)
    return mergeTrees(side(baseline), side(head), per ? served : undefined)
  }, [baseline, head, sample_type, group_by, runtime, per, served])
  const whole = Math.max(merged.baseline, merged.head)
  const found = useMemo(() => searchOf(patternOf(function_search), functionsOf(merged)), [function_search, merged])
  const zoom = useMemo(() => (findFrame(merged, state.zoom) ? state.zoom : ''), [merged, state.zoom])

  const [graph, focusGraph] = useGraphFocus()
  const zoomTo = useCallback(to => onChange({ zoom: to }, 'push'), [onChange])
  const leave = (to) => { zoomTo(to); if (!to) focusGraph() }
  const onSearch = useCallback(text => onChange({ function_search: text }), [onChange])

  const later = Math.max(baseline.startMs, head.startMs)
  const fromMs = later - DAY - MARGIN
  const amount = v => formatAmount(v, unit)
  const same = Math.abs(merged.head - merged.baseline) <= SAME_TOTAL * whole

  return (
    <>
      <div className="prof-verdict">
        <p className="prof-totals">
          {same && amount(merged.head) === amount(merged.baseline) ? `Same total on both sides: ${amount(merged.head)}${per ? ' per request' : ''}.` : (
            <>
              <span className="sr-only">{measure}, baseline {amount(merged.baseline)}, compared {amount(merged.head)}. </span>
              <span aria-hidden="true">{amount(merged.baseline)} <span className="prof-none">→</span> {amount(merged.head)}</span>
              {per && <span className="prof-context">per request</span>}
              <span className="prof-change">{same ? 'about the same' : shortChange(merged.head, merged.baseline)}</span>
            </>
          )}
        </p>
        {byRequest && (
          <div className="prof-per">
            <fieldset disabled={!canDivide} title={canDivide ? undefined : 'One of these captures served no requests'}>
              <ViewToggle
                view={per ? DIFF_PER_REQUEST : 'recorded'}
                setView={v => onChange({ per: v === DIFF_PER_REQUEST ? v : '' })}
                options={[
                  { id: 'recorded', label: 'As recorded', title: 'The two totals as they were recorded' },
                  { id: DIFF_PER_REQUEST, label: 'Per request', title: 'Each side divided by the requests it served' },
                ]}
                ariaLabel="Compare"
              />
            </fieldset>
            <span>Requests: {served.baseline.toLocaleString('en-US')} in baseline, {served.head.toLocaleString('en-US')} in compared</span>
          </div>
        )}
      </div>

      <CaptureTrend
        profile={baseline}
        sampleType={sample_type}
        unit={unit}
        fromMs={fromMs}
        toMs={Math.min(NOW, later + MARGIN)}
        now={NOW}
        marks={[{ ms: baseline.startMs, label: 'Baseline' }, { ms: head.startMs, label: 'Compared' }]}
        heading={`${measure} per capture on ${baseline.host}`}
        tip="Each point is one 5-minute profile of this type on the baseline's host, as recorded."
        onPick={id => { if (id !== head.id) onChange({ baseline: id }) }}
      >
        <span className="prof-none">
          {[baseline, head].map((p, i) => p.startMs < fromMs && `${i ? 'Compared' : 'Baseline'}, ${formatMoment(p.startMs, NOW)}, is before this chart. `)}
          Click a point to set the baseline
        </span>
      </CaptureTrend>

      <div className="prof-controls prof-diff-controls">
        <FrameSearch
          value={function_search}
          onChange={onSearch}
          error={found.error}
          found={found.names && (found.names.size ? `${found.names.size} ${found.names.size === 1 ? 'match' : 'matches'}` : 'No match')}
        />
        <GroupBy look={{ runtime, state, onChange }} />
      </div>
      <div ref={graph}>
        <DiffGraph
          merged={merged}
          whole={whole}
          unit={unit}
          runtime={runtime}
          level={group_by}
          label={`${measure} of ${service}, two profiles compared by function`}
          zoom={zoom}
          onZoom={zoomTo}
          onLeave={leave}
          matches={found.matches}
        />
      </div>
      <DiffChanges
        merged={merged}
        whole={whole}
        unit={unit}
        runtime={runtime}
        level={group_by}
        search={found}
        onOpen={(name) => { zoomTo(widestFrame(merged, name)); focusGraph() }}
      />
    </>
  )
}
