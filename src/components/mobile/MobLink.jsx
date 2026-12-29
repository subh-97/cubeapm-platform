import AppLink from '@/components/shared/AppLink'

/**
 * A way on from this page. With an `href` it is a real link, so it opens in a
 * new tab and can be copied; a plain click goes to `onOpen` and stays in the
 * app. Without one it is a button: Mobile Traces' query is not in its address,
 * so there is no address to give. Either way its click stops at it, because
 * most of these stand inside a row that a click also opens.
 */
export default function MobLink({ href, onOpen, title, label, className = '', children }) {
  const look = { className: `mob-link${className ? ` ${className}` : ''}`, title, 'aria-label': label }
  if (href) return <AppLink href={href} onOpen={onOpen} {...look}>{children}</AppLink>
  return <button type="button" {...look} onClick={(e) => { e.stopPropagation(); onOpen() }}>{children}</button>
}
