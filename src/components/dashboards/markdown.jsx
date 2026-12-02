// A Markdown panel's text as React elements: headings, paragraphs, bullet and
// numbered lists, fenced code, block quotes, rules, and inline bold, italic,
// code and links. Built as elements, never as an HTML string, so nothing a
// viewer types is ever run as markup. Production renders the same subset but
// unstyled, so its headings and bullets vanish (study D8); these are styled.

import { Fragment } from 'react'

const SAFE_URL = /^(https?:|mailto:|\/|#)/i

// Inline: `code`, **bold**, *italic* / _italic_, [text](url). Earlier patterns
// win, and code is never parsed further.
const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/

export function inline(text, keyBase = 'i') {
  const out = []
  let rest = String(text ?? '')
  let n = 0
  while (rest) {
    const m = INLINE.exec(rest)
    if (!m) { out.push(rest); break }
    if (m.index > 0) out.push(rest.slice(0, m.index))
    const tok = m[0]
    const key = `${keyBase}-${n++}`
    if (m[1]) out.push(<code key={key}>{tok.slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={key}>{inline(tok.slice(2, -2), key)}</strong>)
    else if (m[3]) out.push(<em key={key}>{inline(tok.slice(1, -1), key)}</em>)
    else {
      const [, label, url] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)
      out.push(SAFE_URL.test(url)
        ? <a key={key} href={url} target="_blank" rel="noreferrer noopener">{inline(label, key)}</a>
        : <Fragment key={key}>{label}</Fragment>)
    }
    rest = rest.slice(m.index + tok.length)
  }
  return out
}

/** Markdown text → an array of block elements. */
export function renderMarkdown(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let k = 0
  const key = () => `b${k++}`
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (/^```/.test(line)) {
      const body = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++])
      i++
      blocks.push(<pre key={key()}><code>{body.join('\n')}</code></pre>)
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      const Tag = `h${Math.min(h[1].length + 1, 5)}`
      blocks.push(<Tag key={key()}>{inline(h[2])}</Tag>)
      i++
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push(<hr key={key()} />); i++; continue }
    if (/^>\s?/.test(line)) {
      const body = []
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push(<blockquote key={key()}>{inline(body.join(' '))}</blockquote>)
      continue
    }
    const bullet = /^\s*[-*+]\s+/
    const numbered = /^\s*\d+[.)]\s+/
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line)
      const re = ordered ? numbered : bullet
      const items = []
      while (i < lines.length && re.test(lines[i])) items.push(lines[i++].replace(re, ''))
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={key()}>{items.map((t, j) => <li key={j}>{inline(t, `l${j}`)}</li>)}</List>)
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[i])) para.push(lines[i++])
    blocks.push(<p key={key()}>{inline(para.join(' '))}</p>)
  }
  return blocks
}
