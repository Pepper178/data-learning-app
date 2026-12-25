// An app marks order 1042 as paid on the primary, then reads it back. One replica follows by
// streaming WAL. Example numbers: the replica receives WAL in 3 ms and applies it 800 ms later
// under load (replay lag).
export type Mode = 'async' | 'sync-on' | 'remote-apply'
export type ReadFrom = 'primary' | 'replica'
export type Event = 'none' | 'replica-down' | 'primary-crash'

export interface Settings {
  mode: Mode
  readFrom: ReadFrom
  event: Event
}

export interface Step {
  text: string
  /** Lines of the code panel this step is about. */
  lines: number[]
}

export interface Outcome {
  steps: Step[]
  /** Commit time seen by the app, or null when the commit waits forever. */
  commitMs: number | null
  /** What the read returns (error: the replica cannot answer), or null when there is no read. */
  read: 'paid' | 'pending' | 'error' | null
  lostOnFailover: boolean
}

export function code(mode: Mode): string[] {
  const lines = [
    'kind: Cluster   # CloudNativePG',
    'spec:',
    '  instances: 2  # primary + 1 replica',
  ]
  if (mode === 'async') lines.push('  # no synchronous block: commits do not wait')
  else lines.push('  postgresql:', '    synchronous:', '      method: any', '      number: 1')
  lines.push('-- the app', 'BEGIN;')
  if (mode === 'remote-apply') lines.push('SET LOCAL synchronous_commit = remote_apply;')
  lines.push("UPDATE orders SET status = 'paid' WHERE id = 1042;", 'COMMIT;')
  return lines
}

export function simulate(s: Settings): Outcome {
  const lines = code(s.mode)
  const at = (needle: string) => lines.findIndex((l) => l.includes(needle))
  const commitLine = at('COMMIT')
  const syncLine = s.mode === 'async' ? at('no synchronous') : at('number: 1')
  const steps: Step[] = [
    { text: 'The app updates order 1042 to paid on the primary.', lines: [at('UPDATE')] },
  ]

  if (s.event === 'replica-down' && s.mode !== 'async') {
    steps.push({
      text: 'COMMIT waits for a replica that is down: the write hangs until it returns.',
      lines: [syncLine, commitLine],
    })
    return { steps, commitMs: null, read: null, lostOnFailover: false }
  }

  const commitMs = s.mode === 'async' ? 2 : s.mode === 'sync-on' ? 5 : 802
  steps.push({
    text:
      s.mode === 'async'
        ? 'COMMIT returns at once (2 ms); WAL is sent to the replica afterwards.'
        : s.mode === 'sync-on'
          ? 'COMMIT waits until the replica has the WAL on disk (5 ms), not until it is applied.'
          : 'COMMIT waits until the replica has applied the change (802 ms).',
    lines: [syncLine, commitLine],
  })

  if (s.event === 'primary-crash') {
    const lost = s.mode === 'async'
    steps.push({
      text: lost
        ? 'The primary dies before the WAL left it. The replica is promoted without the update: the paid status is lost.'
        : 'The primary dies. The replica already had the WAL, so after promotion the update is there.',
      lines: [syncLine],
    })
    return { steps, commitMs, read: lost ? 'pending' : 'paid', lostOnFailover: lost }
  }

  if (s.event === 'replica-down')
    steps.push({ text: 'The replica is down; async commits do not notice.', lines: [syncLine] })

  let read: 'paid' | 'pending' | 'error'
  if (s.readFrom === 'primary') read = 'paid'
  else if (s.event === 'replica-down') read = 'error'
  else read = s.mode === 'remote-apply' ? 'paid' : 'pending'
  steps.push({
    text:
      s.readFrom === 'primary'
        ? 'The app reads from the primary at once: paid.'
        : read === 'paid'
          ? 'The app reads from the replica: the change is applied, so it sees paid.'
          : s.event === 'replica-down'
            ? 'The read goes to the replica that is down: the connection fails, so the app gets an error, not an old value.'
            : 'The app reads from the replica 100 ms later, before replay: still pending.',
    lines: [at('instances')],
  })
  return { steps, commitMs, read, lostOnFailover: false }
}
