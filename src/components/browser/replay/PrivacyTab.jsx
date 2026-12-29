import { useId } from 'react'
import { Cloud, EyeOff, Settings2 } from 'lucide-react'
import { REPLAY_STORAGE, replayConfigFor, replayDeletedAtMs } from '@/data/replayConfig'
import { formatLocal } from '@/utils/timeRange'
import { clockText } from './replayText'
import './privacy-tab.css'

const LOGS_KEPT = {
  debug: 'all console output',
  info: 'console output from info up',
  warn: 'console warnings and errors',
  error: 'console errors',
}

function pathOf(url) {
  try { return new URL(url).pathname } catch { return url }
}

/**
 * The player's Privacy tab: what was recorded, what was hidden and where the
 * recording is kept.
 *
 *   replay       the session on screen, as replayFor (data/replays.js) gives it
 *   onSeek(ms)   moves the player to a moment in it, paused
 *   onOpenSettingsTab('Agent Configuration')
 *
 * It states the settings the session was recorded under, which are its app's
 * own (replayConfig.js). What is saved in Agent Configuration afterwards is for
 * new sessions, and the tab says that beside the way there.
 */
export default function PrivacyTab({ replay, onSeek, onOpenSettingsTab }) {
  if (!replay) return null
  const config = replayConfigFor(replay.appId)
  const { masked, maskedCount } = replay
  const of = kind => masked.filter(m => m.kind === kind)
  return (
    <div className="rpv">
      <Section icon={Cloud} title="Kept in your cloud" className="is-storage">
        <dl className="rpv-facts">
          <dt className="is-wide">Stored in</dt>
          <dd className="is-wide mono rpv-path">{REPLAY_STORAGE.location}</dd>
          <dt>Account</dt>
          <dd>{REPLAY_STORAGE.account}, {REPLAY_STORAGE.region}</dd>
          <dt>Sent anywhere else</dt>
          <dd><strong>{REPLAY_STORAGE.sentElsewhere ? 'Yes' : 'No'}</strong></dd>
          <dt>Kept for</dt>
          <dd>{config.retentionDays} days, deleted on {formatLocal(replayDeletedAtMs(replay.startMs, config.retentionDays), 'MMM DD, YYYY')}</dd>
        </dl>
      </Section>

      <Section icon={EyeOff} title="Hidden before it left the browser" count={maskedCount.total}>
        <p className="rpv-text">
          Pages, clicks{config.logs ? `, calls, and ${LOGS_KEPT[config.logLevel]}` : ' and calls'} were recorded.{' '}
          {maskedCount.total ? 'What was in these parts was never sent.' : 'Nothing on these pages had to be hidden.'}
        </p>
        <Hidden name="Form fields" verb="masked" items={of('field')} none="Nothing typed" onSeek={onSeek} />
        <Hidden name="Text marked private" verb="masked" items={of('text')} none="None on these pages" onSeek={onSeek} />
        <Hidden name="Blocked parts" verb="not recorded" items={of('blocked')} none="None on these pages" onSeek={onSeek} />
      </Section>

      <div className="rpv-foot">
        <p className="rpv-text">Changes apply to new sessions.</p>
        <button type="button" className="hbtn small" onClick={() => onOpenSettingsTab?.('Agent Configuration')}>
          <Settings2 aria-hidden="true" />
          Edit in settings
        </button>
      </div>
    </div>
  )
}

function Section({ icon: Icon, title, count, className = '', children }) {
  const id = useId()
  return (
    <section className={`rpv-section ${className}`} aria-labelledby={id}>
      <h3 id={id} className="rpv-title">
        <Icon aria-hidden="true" />
        {title}
        {count != null && <span className="rpv-count">{count}</span>}
      </h3>
      {children}
    </section>
  )
}

/** One way of hiding: how many parts it hid, and each with the moment it first shows, which the player goes to. */
function Hidden({ name, verb, items, none, onSeek }) {
  return (
    <div className="rpv-group">
      <div className="rpv-group-head">
        <span>{name}</span>
        <span className="rpv-group-note">{items.length ? `${items.length} ${verb}` : none}</span>
      </div>
      {items.length > 0 && (
        <ul className="rpv-list">
          {items.map((m) => {
            const at = clockText(m.atMs)
            const path = pathOf(m.url)
            return (
              <li key={`${m.atMs} ${m.name} ${m.url}`}>
                <button type="button" className="rpv-item" title={`Go to ${at}`} aria-label={`${m.label} on ${path}, go to ${at}`} onClick={() => onSeek(m.atMs)}>
                  <span className="rpv-item-label">{m.label}</span>
                  <span className="rpv-item-path mono">{path}</span>
                  <span className="rpv-item-at mono">{at}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
