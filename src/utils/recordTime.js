import { formatLocal } from '@/utils/timeRange'

/**
 * The moment of a Logs or Traces record, as text. The milliseconds are the ones
 * the list shows (`timeStr`): a log line's own Date holds others.
 */
const millis = ({ timeStr }) => timeStr.slice(-3)

/** For a machine: UTC, as its Z says. What the JSON and the CSV write. */
export const recordIso = record => `${record.time.toISOString().slice(0, 20)}${millis(record)}Z`

/** For the reader: the date and time of the list, in the browser's own zone. */
export const recordClock = record => `${formatLocal(record.time.getTime(), 'YYYY-MM-DD HH:mm:ss')}.${millis(record)}`
