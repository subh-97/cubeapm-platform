// The time monitors are written in, for the three modules that share it
// (monitors.js, monitorLocations.js, monitorScripts.js). Whole minutes, counted
// back from the minute the page was loaded in, in unix seconds.

import { BASE_TIME } from './timeWindow'

export const MIN = 60
export const DAY = 86400

/** The minute the page was loaded in. Its first check has run. */
export const MONITORS_NOW = Math.floor(BASE_TIME.getTime() / 1000 / MIN) * MIN
/** The end of what is known: the current minute, which has been checked. */
export const END = MONITORS_NOW + MIN
/**
 * How far back answers are kept. A monitor that has not changed since then has
 * been that way for "90d+": the page cannot say for how long.
 */
export const HISTORY_FROM = MONITORS_NOW - 90 * DAY

export const minutesAgo = min => MONITORS_NOW - min * MIN
/** Which minute before now `tSec` is in: 0 for the current one. */
export const minuteBack = tSec => Math.round((MONITORS_NOW - Math.floor(tSec / MIN) * MIN) / MIN)
