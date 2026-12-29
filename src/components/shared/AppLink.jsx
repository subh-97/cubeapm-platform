import { openInPlace } from '@/utils/plainClick'

/**
 * A real link followed in place: a plain click goes through `onOpen` (App's or
 * the router's), a modified one is left to the browser, so it opens a tab. The
 * click stops here either way, for a link in a table row that opens something
 * of its own.
 */
export default function AppLink({ href, onOpen, children, ...rest }) {
  return <a href={href} onClick={openInPlace(onOpen)} {...rest}>{children}</a>
}
