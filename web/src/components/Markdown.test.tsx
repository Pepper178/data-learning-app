import { render } from '@testing-library/react'

import { safeHref } from '../lib/safe-href'
import { Markdown } from './Markdown'

test('raw HTML renders as text, not as an element', () => {
  const { container } = render(<Markdown>{'Hi <script>alert(1)</script> there'}</Markdown>)
  expect(container.querySelector('script')).toBeNull()
  expect(container).toHaveTextContent('<script>alert(1)</script>')
})

test('an inline event handler in raw HTML stays text', () => {
  const { container } = render(<Markdown>{'<img src=x onerror="alert(1)">'}</Markdown>)
  expect(container.querySelector('img')).toBeNull()
  expect(container).toHaveTextContent('<img src=x onerror="alert(1)">')
})

test.each([
  ['http://example.com', 'http'],
  ['javascript:alert(1)', 'javascript'],
  ['data:text/html,<b>x</b>', 'data'],
  ['/relative/path', 'relative'],
])('a link to %s is not rendered as a link (%s)', (url) => {
  const { container } = render(<Markdown>{`[click me](${url})`}</Markdown>)
  expect(container.querySelector('a')).toBeNull()
  expect(container).toHaveTextContent('click me')
})

test('an https link opens in a new tab without opener or referrer', () => {
  const { container } = render(
    <Markdown>{'[Spark docs](https://spark.apache.org/docs/)'}</Markdown>,
  )
  const a = container.querySelector('a')
  expect(a).toHaveAttribute('href', 'https://spark.apache.org/docs/')
  expect(a).toHaveAttribute('target', '_blank')
  expect(a).toHaveAttribute('rel', 'noopener noreferrer')
})

test('autolinks follow the same rule', () => {
  const { container } = render(
    <Markdown>{'<http://example.com> and <https://example.com>'}</Markdown>,
  )
  const links = container.querySelectorAll('a')
  expect(links).toHaveLength(1)
  expect(links[0]).toHaveAttribute('href', 'https://example.com/')
})

test('supported elements render: bold, italic, inline code, code block, lists', () => {
  const md = '**bold** *italic* `code`\n\n- one\n- two\n\n1. first\n\n```python\nprint(1)\n```'
  const { container } = render(<Markdown>{md}</Markdown>)
  for (const tag of ['strong', 'em', 'code', 'ul', 'ol', 'li', 'pre']) {
    expect(container.querySelector(tag), tag).not.toBeNull()
  }
})

test('unsupported elements are unwrapped to text', () => {
  const md = '# Heading\n\n![alt text](https://example.com/x.png)\n\n> quote'
  const { container } = render(<Markdown>{md}</Markdown>)
  for (const tag of ['h1', 'img', 'blockquote']) {
    expect(container.querySelector(tag), tag).toBeNull()
  }
  expect(container).toHaveTextContent('Heading')
  expect(container).toHaveTextContent('quote')
})

test('inline mode drops the wrapping paragraph', () => {
  const { container } = render(<Markdown inline>{'`spark.sql.shuffle.partitions` = 200'}</Markdown>)
  expect(container.querySelector('p')).toBeNull()
  expect(container.querySelector('code')).toHaveTextContent('spark.sql.shuffle.partitions')
})

test('safeHref keeps https only', () => {
  expect(safeHref('https://a.example/')).toBe('https://a.example/')
  expect(safeHref('HTTPS://A.example')).toBe('https://a.example/')
  expect(safeHref('http://a.example')).toBeUndefined()
  expect(safeHref(' javascript:alert(1)')).toBeUndefined()
  expect(safeHref(undefined)).toBeUndefined()
})
