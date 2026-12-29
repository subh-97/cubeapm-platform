// What the browser agent collects, records and hides before anyone changes it,
// and where the recordings are kept. One place, because three screens say the
// same facts: Agent Configuration edits them, the player's Privacy tab states
// them, and data/replays.js records its sessions under them.
//
// The first five settings and their help text are production's. Privacy and
// storage are this app's own.

/**
 * An app's settings until some are saved.
 *
 *   sessionSampleRate      % of sessions the agent collects at all
 *   replaySampleRate       % of those it also records, from start to finish
 *   errorReplaySampleRate  % of the rest it records from their first error on
 *   logs, logLevel         whether console output is kept, and from which level
 *   maskFields             typed text is replaced by bullets in the browser
 *   maskAllText            so is every other text on the page
 *   maskSelectors          parts whose text is hidden whatever the two above say
 *   blockSelectors         parts that are not recorded at all, only their outline
 *   retentionDays          how long a recording is kept
 */
export const REPLAY_DEFAULTS = Object.freeze({
  sessionSampleRate: 100,
  replaySampleRate: 10,
  errorReplaySampleRate: 20,
  logs: true,
  logLevel: 'warn',
  maskFields: true,
  maskAllText: false,
  maskSelectors: Object.freeze(['[data-private]']),
  blockSelectors: Object.freeze(['.card-frame']),
  retentionDays: 30,
})

/** Console levels, quietest first: a level keeps itself and everything after it. */
export const REPLAY_LOG_LEVELS = ['debug', 'info', 'warn', 'error']

// The back office shows customers' orders on every page, so nobody records it.
const APP_DEFAULTS = {
  'cubedemo-admin': Object.freeze({ ...REPLAY_DEFAULTS, replaySampleRate: 0, errorReplaySampleRate: 0 }),
}

/** What an app is on until Agent Configuration has been saved for it. */
export const replayConfigFor = appId => APP_DEFAULTS[appId] ?? REPLAY_DEFAULTS

/** Whether any session of an app is recorded under `config`. */
export const replayIsOn = config => config.sessionSampleRate > 0
  && (config.replaySampleRate > 0 || config.errorReplaySampleRate > 0)

/** Where recordings are written: the same storage as the rest of this CubeAPM. */
export const REPLAY_STORAGE = Object.freeze({
  location: 's3://cubedemo-observability/replay/',
  region: 'ap-south-1',
  account: 'Your AWS account',
  sentElsewhere: false,
})

const DAY_MS = 86400000

/** When a recording that started at `startMs` is deleted. */
export const replayDeletedAtMs = (startMs, retentionDays = REPLAY_DEFAULTS.retentionDays) => startMs + retentionDays * DAY_MS
