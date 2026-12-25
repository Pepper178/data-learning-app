import { describe, expect, test } from 'vitest'

import { simulate as replication } from './ds-replication-lag'

// Facts the visuals must keep right, whatever the controls say.

describe('ds-replication-lag', () => {
  test('a replica that is down returns an error, not an old value', () => {
    const r = replication({ mode: 'async', readFrom: 'replica', event: 'replica-down' })
    expect(r.read).toBe('error')
  })
})
