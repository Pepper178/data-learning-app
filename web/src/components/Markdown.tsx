import ReactMarkdown, { type Components } from 'react-markdown'

import { safeHref } from '../lib/safe-href'

// The only elements lesson Markdown may produce (content guide, task 02).
// Raw HTML in the source is escaped by react-markdown and shown as text; any
// other element (headings, images, tables…) is unwrapped to its text.
const ALLOWED = ['p', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'a', 'br']

const components: Components = {
  // Code blocks scroll sideways on a phone; focusable so the arrow keys can scroll them.
  pre({ children }) {
    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable (WCAG 2.1.1)
      <pre tabIndex={0}>{children}</pre>
    )
  },
  a({ href, children }) {
    const safe = safeHref(href)
    if (!safe) return <span>{children}</span>
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    )
  },
}

interface MarkdownProps {
  children: string
  /** Render inline: drop the wrapping paragraph (for short strings like card items). */
  inline?: boolean
}

export function Markdown({ children, inline = false }: MarkdownProps) {
  return (
    <ReactMarkdown
      allowedElements={inline ? ALLOWED.filter((t) => t !== 'p') : ALLOWED}
      unwrapDisallowed
      urlTransform={(url) => safeHref(url) ?? ''}
      components={components}
    >
      {children}
    </ReactMarkdown>
  )
}
