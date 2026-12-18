import { useEffect, useMemo, useRef, useState } from 'react'
import { previewRule } from '@/data/alerts'

const DEBOUNCE_MS = 350

/**
 * What the preview is keyed on: what the evaluator reads of the rule, and
 * nothing more. These are the fields `previewRule` reads, the list the saved
 * rules' histories are memoised on (`historyKey` in data/alerts.js) less
 * `status`, which a preview ignores. Everything else is left out: the name
 * (and the `alertname` annotation it fills), the summary and description,
 * receivers, mutes, folder, tags and access. The preview's box sits in the
 * held head row, in view while those are typed or chosen (all but the summary,
 * which a template sets and, since 2026-12-17, nothing here), and would otherwise dim
 * and brighten at every pause; the notification preview reads them from the
 * rule as it stands, not from the answer. A test changes every field left out
 * and checks that the evaluator's answer does not move
 * (headPreview.test.js).
 */
export const previewKey = rule => JSON.stringify(rule && [
  rule.id, rule.datasource, rule.kind, rule.query, rule.query2, rule.interval, rule.duration,
  rule.labels?.severity ?? null, rule.labels?.slo_id ?? null, rule.labels?.speed ?? null, rule.config?.model ?? null,
])

/**
 * Whether an answer was worked out for other inputs than these: there is none
 * yet, or it was for another key, range or context. Read in the render that
 * changed them, so nothing takes the old answer for the new draft's.
 */
export const isStale = (answer, key, win, ctx) => !answer || answer.key !== key || answer.win !== win || answer.ctx !== ctx

/**
 * The draft's preview, worked out a moment after it stops changing (R25: no
 * "Generate Graph"), by the evaluator a saved rule's page reads. Returns
 * `{ result, stale }`: the last answer, and whether it was worked out for
 * another draft, range or context than the one on the page now, with a newer
 * answer on its way. The old answer stays up meanwhile, so the chart dims
 * rather than blinking empty on every keystroke. `stale` is known in the
 * render that changed the draft, not one after it, so nothing reads the old
 * answer as the new draft's, even for a frame.
 *
 * Keyed on the rule's contents (`previewKey`), not its identity: the page
 * rebuilds the rule object on every render, and only a change to what it says
 * should rerun it.
 */
export function useRulePreview(rule, win, ctx) {
  const [answer, setAnswer] = useState(null)
  const key = useMemo(() => previewKey(rule), [rule])
  const latest = useRef(null)
  latest.current = { rule, key, win, ctx }

  useEffect(() => {
    const timer = setTimeout(() => {
      const { rule: r, key: k, win: w, ctx: c } = latest.current
      if (!r) return
      setAnswer({ result: previewRule(r, w, c), key: k, win: w, ctx: c })
    }, answer ? DEBOUNCE_MS : 0)
    return () => clearTimeout(timer)
    // `answer` is read for the first run only: the first answer comes at once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, win, ctx])

  const stale = isStale(answer, key, win, ctx)
  return { result: answer?.result ?? null, stale }
}
