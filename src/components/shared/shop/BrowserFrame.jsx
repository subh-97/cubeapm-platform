import { ArrowLeft, ArrowRight, Copy, Lock, RotateCw } from 'lucide-react'
import './stage.css'

/**
 * The browser a page was seen in: an address bar, and under it whatever is put
 * inside, which is given the rest of the height.
 *
 *   url      the page's full address; its protocol is not drawn
 *   onCopy   makes the address a button that copies it: called with `url`, and
 *            the caller copies and says so (utils/clipboard, the page's toast)
 *   note     a few words at the bar's right end, such as '1280 × 800'
 */
export default function BrowserFrame({ url, onCopy, note, className = '', children }) {
  const address = (
    <>
      <Lock aria-hidden="true" />
      <span className="browser-frame-url">{url.replace(/^https?:\/\//, '')}</span>
    </>
  )
  return (
    <div className={`browser-frame ${className}`}>
      <div className="browser-frame-bar">
        <span className="browser-frame-keys" aria-hidden="true"><ArrowLeft /><ArrowRight /><RotateCw /></span>
        {onCopy
          ? <button type="button" className="browser-frame-address" onClick={() => onCopy(url)} title="Copy the page's address" aria-label={`Copy the address ${url}`}>{address}<Copy className="browser-frame-copy" aria-hidden="true" /></button>
          : <span className="browser-frame-address" title={url}>{address}</span>}
        {note && <span className="browser-frame-note">{note}</span>}
      </div>
      <div className="browser-frame-body">{children}</div>
    </div>
  )
}
