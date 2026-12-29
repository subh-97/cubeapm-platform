import { useState } from 'react'

/**
 * The rule or monitor a form is open on: `item`, what the store has under `id`
 * now, or what it last had there. One deleted in another tab does not take the
 * form, and what was typed in it, off the screen; Save then says that it has
 * gone. Null only when nothing has been there since the form opened.
 */
export function useLastKnown(item, id) {
  const [known, setKnown] = useState(item ?? null)
  if (item && item !== known) setKnown(item)
  return item ?? (known && String(known.id) === String(id) ? known : null)
}
