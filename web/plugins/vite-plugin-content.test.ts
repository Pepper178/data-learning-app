import { expect, test } from 'vitest'

import { jsLiteral } from './vite-plugin-content.ts'

test('jsLiteral escapes characters JSON leaves raw, and keeps the same value', () => {
  const value = {
    text: '</script> a/b \u2028 \u2029 <img>',
    id: 'virtual:content/de1-postgres',
  }
  const literal = jsLiteral(value)
  expect(literal).not.toMatch(/[<>/\u2028\u2029]/)
  expect(JSON.parse(literal)).toEqual(value)
})
