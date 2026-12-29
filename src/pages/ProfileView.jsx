import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FileQuestion, Flame, Layers, List } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import AppLink from '@/components/shared/AppLink'
import CaptureTrend from '@/components/profiles/CaptureTrend'
import CompareMenu from '@/components/profiles/CompareMenu'
import FlameTab from '@/components/profiles/FlameTab'
import PickSelect from '@/components/profiles/PickSelect'
import ProfileFacts from '@/components/profiles/ProfileFacts'
import ProfileScope from '@/components/profiles/ProfileScope'
import SandwichTab from '@/components/profiles/SandwichTab'
import TopFunctionsTab from '@/components/profiles/TopFunctionsTab'
import { HueSquare } from '@/components/profiles/ProfileCells'
import { searchOf } from '@/components/profiles/flameLook'
import EmptyState from '@/components/shared/EmptyState'
import ScoreFigure from '@/components/shared/ScoreFigure'
import ViewTabs from '@/components/shared/ViewTabs'
import { viewTabId, viewTabPanelId } from '@/components/shared/viewTabIds'
import {
  CAPTURE_SEC, PROFILE_TYPES, captureBeside, hourEarlier, measureOf, narrowsToTrace, profileById, profileEndpoints, profileTree,
  sameCapture, sampleTypesOf, traceIdOf, traceInProfile, whyNoCapture,
} from '@/data/profiles'
import { hasRuntimeTab } from '@/data/serviceProcess'
import { BASE_TIME } from '@/data/timeWindow'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import { changeText } from '@/utils/changeText'
import { copyText } from '@/utils/clipboard'
import { biggestMove, findFrame, functionsOf, groupTree, patternOf } from '@/utils/flame'
import { shortName } from '@/utils/frames'
import { contextOf, formatAmount, formatShare, missingText, sampleTypeLabel } from '@/utils/profileFormat'
import {
  captureSearch, parseProfileSearch, profileDiffUrl, profileSearch, profileWith,
} from '@/utils/profilesUrl'
import { profileUrl, routeUrl } from '@/utils/route'
import { sameSearch } from '@/utils/searchParams'
import '@/components/alerts/shared/alerts-shared.css'
import '@/components/profiles/profiles.css'

const NOW = BASE_TIME.getTime()
const HALF_HOUR = 30 * 60 * 1000
const LIST_PATH = routeUrl({ view: 'profiles' })
const TABS = [
  { id: 'flame', label: 'Flame graph', Icon: Flame },
  { id: 'top', label: 'Top functions', Icon: List },
  { id: 'sandwich', label: 'Sandwich', Icon: Layers },
]

/**
 * One profile, /profiles/:id (docs/profiles/DESIGN.md 3.2 to 3.5): what a
 * process did with its CPU, its memory or its time for five minutes, and which
 * function it went to.
 *
 * The address is the page's only state. The page stays mounted from one capture
 * to the next, so the button that was pressed keeps the focus; the parts that
 * hold something of their own start over with the capture.
 *
 *   profileId   the id in the address, `<start in ns>:<hash>`
 *   goHome, setTimeRange, setToast, onOpenLink, onOpenTrace
 *               as ProfilesView's
 */
export default function ProfileView({ profileId, goHome, setTimeRange, setToast, onOpenLink, onOpenTrace }) {
  const navigate = useNavigate()
  const { search, state: entry } = useLocation()
  // An id kept from an earlier session names the same capture under today's.
  const id = useMemo(() => profileById(profileId)?.id ?? null, [profileId])
  const profile = useMemo(() => profileById(id), [id])
  const listUrl = LIST_PATH + (typeof entry?.list === 'string' ? entry.list : '')

  // What is being looked at goes along, so the comparison is of the same figure.
  const compareWith = (baseline) => {
    const { sample_type, group_by } = parseProfileSearch(search, sampleTypesOf(profile).map(t => t.name))
    navigate(profileDiffUrl(baseline?.id ?? '', id, { sample_type, group_by }), { state: entry })
  }

  const bar = (
    <PageBar
      showTime={false}
      showRefresh={false}
      actions={profile && <CompareMenu profile={profile} now={NOW} onPick={compareWith} />}
    >
      <AppLink href="/" onOpen={goHome}>CubeAPM</AppLink>
      <span className="sep">/</span>
      <AppLink href={listUrl} onOpen={() => navigate(listUrl)}>Profiles</AppLink>
      <span className="sep">/</span>
      <span className="current">{profile ? profile.service : 'Not found'}</span>
    </PageBar>
  )

  return (
    <div className="prof-page">
      {bar}
      <div className="svc-main">
        {profile ? (
          <Profile
            profile={profile}
            path={profileUrl(profileId)}
            search={search}
            entry={entry}
            setTimeRange={setTimeRange}
            setToast={setToast}
            onOpenLink={onOpenLink}
            onOpenTrace={onOpenTrace}
          />
        ) : (
          <EmptyState
            icon={FileQuestion}
            title="Profile not found"
            description="No profile has this id. It may have come from another workspace, or be older than the data kept here."
            action={<button type="button" className="hbtn" onClick={() => navigate(listUrl)}>Back to Profiles</button>}
          />
        )}
      </div>
    </div>
  )
}

// What a profile can be asked for, out of what its address asks: an endpoint
// it has samples of, a trace only where samples carry one.
function askedOf(profile, search, sampleTypes) {
  const state = parseProfileSearch(search, sampleTypes.map(t => t.name))
  const known = new Set((profileEndpoints(profile, state.sample_type) ?? []).map(e => e.value))
  return {
    ...state,
    endpoint: state.endpoint.filter(e => known.has(e)),
    trace_id: narrowsToTrace(profile) ? state.trace_id : '',
  }
}

function Profile({ profile, path, search, entry, setTimeRange, setToast, onOpenLink, onOpenTrace }) {
  const navigate = useNavigate()
  const { service, runtime } = profile
  const sampleTypes = useMemo(() => sampleTypesOf(profile), [profile])
  const names = useMemo(() => sampleTypes.map(t => t.name), [sampleTypes])
  const asked = useMemo(() => askedOf(profile, search, sampleTypes), [profile, search, sampleTypes])
  const { sample_type, endpoint, trace_id, group_by, function_search } = asked
  const { unit } = sampleTypes.find(t => t.name === sample_type) ?? sampleTypes[0]
  const measure = measureOf(profile, sample_type)
  // A name in Top functions, Show all samples: controls that go when pressed.
  useKeepFocus(() => document.getElementById(viewTabId('prof', asked.view)))

  const treeOf = useCallback(
    (p, options) => groupTree(profileTree(p, { sampleType: sample_type, ...options }), group_by, runtime),
    [sample_type, group_by, runtime],
  )
  const whole = useMemo(() => profileTree(profile, { sampleType: sample_type }).value, [profile, sample_type])
  const tree = useMemo(() => treeOf(profile, { endpoints: endpoint, traceId: trace_id }), [treeOf, profile, endpoint, trace_id])
  // What the endpoints picked are a part of.
  const outOf = useMemo(() => profileTree(profile, { sampleType: sample_type, traceId: trace_id }).value, [profile, sample_type, trace_id])
  // The zoom is an address in this tree, and one that leads nowhere is dropped.
  const zoom = useMemo(() => (findFrame(tree, asked.zoom) ? asked.zoom : ''), [tree, asked.zoom])
  const state = useMemo(() => ({ ...asked, zoom }), [asked, zoom])

  const urlOf = change => profileUrl(profile.id) + profileSearch(profileWith(state, change), names)
  const printed = profileSearch(state, names)
  useEffect(() => {
    if (window.location.pathname !== path) return
    if (path === profileUrl(profile.id) && sameSearch(printed, search)) return
    navigate(profileUrl(profile.id) + printed, { replace: true, state: entry })
  }, [navigate, path, profile.id, printed, search, entry])

  // Several changes can come of one press (Clear unticks one box after another),
  // so each starts from the last one made and not from the last one drawn.
  const latest = useRef(state)
  useEffect(() => { latest.current = state }, [state])
  const onChange = useCallback((change, how) => {
    const next = profileWith(latest.current, typeof change === 'function' ? change(latest.current) : change)
    const from = profileSearch(latest.current, names)
    latest.current = next
    const to = profileSearch(next, names)
    if (to !== from) navigate(profileUrl(profile.id) + to, { replace: how !== 'push', state: entry })
  }, [navigate, profile.id, names, entry])

  const functions = useMemo(() => functionsOf(tree), [tree])
  const found = useMemo(() => searchOf(patternOf(function_search), functions), [function_search, functions])
  const endpoints = useMemo(
    () => profileEndpoints(profile, sample_type, trace_id)?.filter(e => e.total > 0 || endpoint.includes(e.value)) ?? null,
    [profile, sample_type, trace_id, endpoint],
  )
  const filtered = !!trace_id || endpoint.length > 0
  const look = {
    profile, runtime, unit, measure, state, tree, functions, search: found, endpoints, onChange,
    of: filtered ? 'of what is shown' : 'of the profile',
  }

  // An hour earlier, cut down the same way; a trace ran once.
  const earlier = useMemo(() => hourEarlier(profile), [profile])
  const before = useMemo(
    () => (earlier && !trace_id ? treeOf(earlier, { endpoints: endpoint }) : null),
    [earlier, trace_id, treeOf, endpoint],
  )
  const functionsBefore = useMemo(() => (before && !filtered ? functionsOf(before) : null), [before, filtered])

  const onCopy = useCallback((text, said) => {
    copyText(text).then(ok => setToast?.(ok ? said : 'Couldn\'t copy it.'))
  }, [setToast])
  const openTrace = traceId => onOpenTrace(traceId, { view: 'profiles', label: 'Profile', url: urlOf({}), state: entry })
  const carried = useMemo(() => {
    const traceId = traceIdOf(profile)
    return traceId ? { id: traceId, name: traceInProfile(profile, traceId)?.name ?? '' } : null
  }, [profile])
  const inTrace = useMemo(() => (trace_id ? traceInProfile(profile, trace_id) : null), [profile, trace_id])

  const toCapture = other => navigate(profileUrl(other) + captureSearch(state), { state: entry })
  const showAll = { trace: () => onChange({ trace_id: '', zoom: '' }, 'push'), endpoints: () => onChange({ endpoint: [] }) }

  return (
    <>
      <Head
        look={look} whole={whole} sampleTypes={sampleTypes} before={before} earlier={earlier}
        side={<SameUpload profile={profile} state={state} entry={entry} />}
      >
        {!filtered && before && (
          <Move
            tree={tree} before={before} runtime={runtime} level={group_by}
            href={profileDiffUrl(earlier.id, profile.id, { sample_type: state.sample_type, group_by: state.group_by })}
            onOpen={url => navigate(url, { state: entry })}
          />
        )}
      </Head>
      <ProfileScope
        look={look}
        whole={outOf}
        inTrace={inTrace}
        onOpenTrace={openTrace}
        onOpenEndpoint={name => onOpenLink({ view: 'service', serviceId: service, subTab: 'detail', endpoint: name })}
        onShowAll={showAll}
      />
      <ProfileFacts profile={profile} trace={carried} now={NOW} onOpenLink={onOpenLink} onOpenTrace={openTrace} onCopy={onCopy} />
      <Neighbours profile={profile} setTimeRange={setTimeRange} onOpenLink={onOpenLink} />
      {!trace_id && (
        <CaptureTrend
          profile={profile}
          sampleType={sample_type}
          unit={unit}
          fromMs={profile.startMs - HALF_HOUR}
          toMs={Math.min(NOW, profile.startMs + HALF_HOUR)}
          now={NOW}
          marks={[{ ms: profile.startMs, label: 'This profile' }]}
          against={{ value: whole, label: 'this profile' }}
          heading={`${measure} per capture${state.endpoint.length ? ', all endpoints' : ''}`}
          tip="Each point is one 5-minute profile of this type on this host. Click a point to open it."
          onPick={other => { if (other !== profile.id) toCapture(other) }}
        >
          <Beside profile={profile} onOpen={toCapture} />
        </CaptureTrend>
      )}

      <div className="prof-tabs">
        <ViewTabs tabs={TABS} active={state.view} onSelect={view => onChange({ view }, 'push')} ariaLabel="Profile views" idPrefix="prof" />
      </div>
      <div role="tabpanel" id={viewTabPanelId('prof')} aria-labelledby={viewTabId('prof', state.view)} className="prof-body">
        {filtered && !(tree.value > 0) ? (
          <NothingShown look={look} ran={!trace_id || !!inTrace} onShowAll={showAll} />
        ) : state.view === 'top' ? <TopFunctionsTab look={look} before={functionsBefore} urlOf={urlOf} />
          : state.view === 'sandwich' ? <SandwichTab look={look} />
            : <FlameTab look={look} onCopy={onCopy} />}
      </div>
    </>
  )
}

// After its figure: `1.2 GB allocated`, `12,994 CPU samples`.
const midSentence = words => (/^[A-Z]{2}/.test(words) ? words : words[0].toLowerCase() + words.slice(1))

// Whose profile it is, how much there is of what, and against an hour earlier.
function Head({ look, whole, sampleTypes, before, earlier, side, children }) {
  const { profile, unit, measure, state, tree, onChange } = look
  const { service, type } = profile
  const amount = v => formatAmount(v, unit)
  const first = !state.sample_type
  const context = state.trace_id ? `of ${amount(whole)} in the whole capture`
    : first ? contextOf(type, tree.value, CAPTURE_SEC)
      : midSentence(measure)
  const missing = earlier ? null : whyNoCapture(profile, profile.startSec - 3600)
  return (
    <header className="prof-head">
      <div className="prof-head-main">
        <div className="prof-head-row">
          <h1>{service}</h1>
          <span className="prof-type"><HueSquare hue={PROFILE_TYPES[type].hue} />{PROFILE_TYPES[type].label}<span className="mono">{type}</span></span>
        </div>
        <div className="prof-total-row">
          <ScoreFigure value={amount(tree.value)} />
          {context && <span className="prof-context">{context}</span>}
          {!state.trace_id && (
            <span className="prof-change">
              {before
                ? <>{changeText(tree.value, before.value, '1 hour earlier')} <span className="prof-none">({amount(before.value)})</span></>
                : missing && `No profile an hour earlier: ${missingText({ service, ...missing }, NOW)}.`}
            </span>
          )}
        </div>
        {children}
      </div>
      <div className="prof-head-side">
        {sampleTypes.length > 1 && (
          <PickSelect
            label="Sample type"
            className="prof-select prof-sample-type"
            options={sampleTypes.map(t => ({ id: t.name, label: sampleTypeLabel(t) }))}
            value={state.sample_type || sampleTypes[0].name}
            onPick={sample_type => onChange({ sample_type })}
          />
        )}
        {side}
      </div>
    </header>
  )
}

// The function behind most of the change, when there is one.
function Move({ tree, before, runtime, level, href, onOpen }) {
  const move = useMemo(() => (level === 'method' ? biggestMove(tree, before, runtime) : null), [tree, before, runtime, level])
  return (
    <p className="prof-move">
      {move && (
        <span title={move.name}>
          Most of the change is in <span className="mono">{shortName(move.name, runtime)}</span>: {formatShare(move.wasPct, 100)} of the
          profile an hour earlier, {formatShare(move.nowPct, 100)} here.
        </span>
      )}
      <AppLink className="alr-link" href={href} onOpen={() => onOpen(href)}>Open comparison</AppLink>
    </p>
  )
}

// The other things measured in the same five minutes, by the same upload.
function SameUpload({ profile, state, entry }) {
  const navigate = useNavigate()
  const others = sameCapture(profile)
  if (!others.length) return null
  // The same request, where the other type can be cut down to it too.
  const urlOf = other => profileUrl(other.id) + profileSearch({
    ...parseProfileSearch(captureSearch({ ...state, sample_type: '' })),
    trace_id: narrowsToTrace(other) ? state.trace_id : '',
  })
  return (
    <LinkRow title="Also captured">
      {others.map(o => (
        <AppLink key={o.id} className="alr-link" href={urlOf(o)} onOpen={() => navigate(urlOf(o), { state: entry })}>{PROFILE_TYPES[o.type].label}</AppLink>
      ))}
    </LinkRow>
  )
}

// The same five minutes on the pages that saw them another way. Buttons: none of
// the three reads a range from its address, so a new tab would open on another
// stretch of time.
function Neighbours({ profile, setTimeRange, onOpenLink }) {
  const { service, startMs, endMs } = profile
  const pages = [
    { label: 'Errors', link: { view: 'errors', service } },
    { label: 'Traces', link: { view: 'traces', filters: [{ field: 'service', op: 'eq', value: service }] } },
    ...(hasRuntimeTab(service) ? [{ label: 'Runtime', link: { view: 'service', serviceId: service, subTab: 'runtime' } }] : []),
  ]
  return (
    <LinkRow title="View these 5 minutes in">
      {pages.map(({ label, link }) => (
        <button
          key={label}
          type="button"
          className="alr-link"
          title="Also sets the time range to these 5 minutes"
          aria-label={`View these 5 minutes in ${label}`}
          onClick={() => { setTimeRange({ kind: 'absolute', from: startMs, to: endMs }); onOpenLink(link) }}
        >
          {label}
        </button>
      ))}
    </LinkRow>
  )
}

function LinkRow({ title, children }) {
  return (
    <div className="prof-links">
      <span>{title}</span>
      <ul>{children.map(link => <li key={link.key}>{link}</li>)}</ul>
    </div>
  )
}

// Aria-disabled at the ends and never disabled: a disabled button drops the
// focus it has, and this one is pressed again and again.
function Beside({ profile, onOpen }) {
  const { service, startSec } = profile
  const why = sec => missingText({ service, ...whyNoCapture(profile, sec) }, NOW)
  const button = (step, label) => {
    const next = captureBeside(profile, step)
    const title = next ? undefined
      : step < 0 ? `No earlier capture: ${why(startSec - CAPTURE_SEC)}` : 'This is the newest capture'
    return (
      <button type="button" className="hbtn small" aria-disabled={!next || undefined} title={title} onClick={() => { if (next) onOpen(next.id) }}>
        {label}
      </button>
    )
  }
  return <span className="prof-beside">{button(-1, '‹ Previous capture')}{button(1, 'Next capture ›')}</span>
}

// Cut down to a request or to endpoints, and nothing left of it.
function NothingShown({ look, ran, onShowAll }) {
  const { profile, state } = look
  const both = state.trace_id && state.endpoint.length > 0
  if (!ran) {
    return <EmptyState title="This trace did not run during this capture" action={<button type="button" className="hbtn" onClick={onShowAll.trace}>Show all samples</button>} />
  }
  if (both && profileTree(profile, { sampleType: state.sample_type, traceId: state.trace_id }).value > 0) {
    return (
      <EmptyState
        title="No samples from this trace"
        description={`It spent its time outside the ${state.endpoint.length === 1 ? 'endpoint' : 'endpoints'} picked here.`}
        action={<button type="button" className="hbtn" onClick={onShowAll.endpoints}>Show all endpoints</button>}
      />
    )
  }
  return (
    <EmptyState
      title="No samples from this trace"
      description={`The profiler takes a sample every 10 ms. This request spent less than that ${profile.type === 'cpu' ? 'on the CPU ' : ''}in ${profile.service}.`}
      action={<button type="button" className="hbtn" onClick={onShowAll.trace}>Show all samples</button>}
    />
  )
}
