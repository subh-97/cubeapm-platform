// Every figure a Mobile card can show: its name, what it says when asked, how
// it prints, and the tab that is about it. One table, so a figure reads the
// same on every tab that has it (docs/mobile/DESIGN.md 3).

import { fmtCompact, fmtLoadTime, fmtLoadTimeTick, fmtPct2, fmtPctTick } from '@/components/charts/chartDefaults'
import { browserColor } from '@/utils/chartPalette'
import { JUDGED, fmtSession } from './mobileLabels'

export const fmtWhole = v => (v == null || Number.isNaN(v) ? '' : Math.round(v).toLocaleString())
const sessionMs = ms => fmtSession(ms == null ? null : ms / 1000)
const minutes = min => fmtSession(min == null ? null : min * 60)
const megabytes = v => (v == null || Number.isNaN(v) ? '' : `${Math.round(v)} MB`)

// `yTop: 0` asks nothing of the axis but to fix its own round top, which the
// tick formatter then knows: left to the chart library, "1000 ms" stood over
// ticks that should have read in seconds.
const count = { fmt: fmtCompact, formatVal: fmtWhole, axisFormat: fmtWhole, whole: true }
const percent = { fmt: fmtPct2, axisFormat: fmtPctTick, yTop: 0 }
const time = { fmt: fmtLoadTime, axisFormat: fmtLoadTimeTick, yTop: 0 }

/**
 * Rows and their lines as LegendLineChart takes them, each in the colour that
 * is its own in every window (`nth`, data/mobile.js).
 */
export const linesOf = (rows, epSeries) => ({ eps: rows, epSeries, colorFor: i => browserColor(rows[i]?.nth ?? i) })

export const FIGURES = {
  crashRate: {
    title: 'Crash rate', tab: 'crashes', ...percent,
    info: `Sessions that ended in a crash, out of all sessions. ${JUDGED.crashRate.lines}`,
  },
  anrRate: {
    title: 'ANR rate', tab: 'anr', ...percent,
    info: `Android sessions in which the app stopped responding, out of all Android sessions. iOS does not report this. ${JUDGED.anrRate.lines}`,
  },
  httpErrPct: {
    title: 'HTTP error rate', tab: 'errors', ...percent,
    info: `Requests that failed, out of all requests the app made: a 4xx or 5xx answer, or no answer at all. A phone loses about 3% in a quiet hour. ${JUDGED.httpErrPct.lines}`,
  },
  crashes: { title: 'Crashes', tab: 'crashes', ...count, info: 'How many times the app crashed.' },
  anrs: { title: 'ANRs', tab: 'anr', ...count, info: 'How many times the app stopped responding.' },
  failed: { title: 'Failed requests', tab: 'errors', ...count, info: 'Requests answered with an error, or not answered.' },
  responseMs: {
    title: 'Response time (avg)', tab: 'external', ...time,
    info: 'The mean time a request took, as the phone measured it. Requests that timed out count with the time they waited.',
  },
  interactionMs: { title: 'Interaction time (avg)', ...time, info: 'The mean time a screen took to show after it was asked for.' },
  sessionMs: {
    // Drawn in minutes, so the axis steps by whole and half ones.
    title: 'Session duration (avg)', fmt: sessionMs, plot: ms => ms / 60_000, formatVal: minutes, axisFormat: minutes, yTop: 0,
    info: s => `From opening the app to leaving it.${s?.sessionMedianMs ? ` Half of all sessions are shorter than ${sessionMs(s.sessionMedianMs)}.` : ''}`,
  },
  launches: { title: 'App launches', tab: 'release-versions', ...count, info: 'Sessions started: one each time the app is opened.' },
  installs: { title: 'App installs', ...count, info: 'First launches after an install.' },
  requests: { title: 'Requests', tab: 'external', ...count, info: 'Every request the app made, failed ones included.' },
  crashFree: {
    title: 'Crash-free users', tab: 'crashes', ...percent, ceiling: 100,
    info: 'Devices with no crash in this range, out of all devices that used the app in it. It falls as the range grows, because a device that crashed once stays counted. The line is the running figure.',
  },
  memoryMb: {
    title: 'Memory when it crashed (avg)', fmt: megabytes, axisFormat: megabytes, yTop: 0,
    info: 'Memory in use at the moment of a crash. Phones report it only when they crash, so this says nothing about the ones that did not.',
  },
  anrUserRate: {
    title: 'ANR rate by users', ...percent,
    info: 'Android devices on which the app froze, out of all Android devices active in the range.',
  },
  noAnswer: {
    title: 'No answer', ...count,
    info: 'Requests that ended without a response: timed out, connection lost or phone offline. Recorded as status 0.',
  },
}
