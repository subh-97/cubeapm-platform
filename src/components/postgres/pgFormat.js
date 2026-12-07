// Query Insights' formatters (docs/query-insights/DESIGN.md "Rules that apply
// throughout"): one duration formatter and one time format everywhere, so a
// wait, a query age and an average never disagree on units (R7, R8, C3).

import { formatLocal } from '@/utils/timeRange'

/** 340 µs · 1.35 ms · 133 ms · 1.26 s · 21.0 s · 2m 05s, at most three significant digits. */
export function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—'
  if (ms === 0) return '0'
  if (ms < 0.001) return '< 1 µs'
  if (ms < 1) return `${Math.round(ms * 1000)} µs`
  if (ms < 10) return `${ms.toFixed(2)} ms`
  if (ms < 100) return `${ms.toFixed(1)} ms`
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 10_000) return `${(ms / 1000).toFixed(2)} s`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return `${m}m ${String(s).padStart(2, '0')}s`
}

/** Average active sessions or executions: 1.49 · 0.052 · < 0.001. */
export function fmtAas(v) {
  if (v == null || !Number.isFinite(v)) return '—'
  if (v === 0) return '0'
  if (v < 0.001) return '< 0.001'
  if (v < 0.1) return v.toFixed(3)
  if (v < 10) return v.toFixed(2)
  return v.toFixed(1)
}

/** A share: 67% · 4.7% · < 0.1%. */
export function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return '—'
  if (v === 0) return '0%'
  if (v < 0.1) return '< 0.1%'
  if (v < 10) return `${v.toFixed(1)}%`
  return `${Math.round(v)}%`
}

/** Counts and rates: 1.2K · 384K · 23.2 · 0.7. */
export function fmtNum(v) {
  if (v == null || !Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `${Math.round(v / 1e3)}K`
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  if (a >= 100) return String(Math.round(v))
  if (Number.isInteger(v)) return String(v)
  if (a >= 10) return v.toFixed(1)
  return v.toFixed(a < 1 ? 2 : 1)
}

/** A moment in local time: `4:35:23 PM`-style 24h clock, with the date when asked. */
export function fmtTime(ms, { date = false } = {}) {
  if (ms == null) return '—'
  return formatLocal(ms, date ? 'MMM DD, HH:mm:ss' : 'HH:mm:ss')
}

/** How long ago: `39 s ago` · `12 min ago` · `3 h ago`. */
export function fmtAgo(ms, nowMs) {
  const d = Math.max(0, nowMs - ms) / 1000
  if (d < 60) return `${Math.round(d)} s ago`
  if (d < 3600) return `${Math.round(d / 60)} min ago`
  if (d < 86400) return `${Math.round(d / 3600)} h ago`
  return `${Math.round(d / 86400)} d ago`
}

/** A wait as production words it, `CPU` when there is none (R18). */
export function fmtWait(type, event) {
  if (!type) return 'CPU'
  return event ? `${type}: ${event}` : type
}
