// Postgres fails at 18:00. Three protection levels, three failures, and whether the backups
// are copied off the VM. Example times: restoring dumps takes 20 min, a point-in-time restore
// 30 min, a failover to a replica 30 s, rebuilding a lost VM 60 min more.
export type Strategy = 'dump' | 'wal' | 'replica'
export type Failure = 'disk' | 'bad-migration' | 'vm'

export interface Settings {
  strategy: Strategy
  failure: Failure
  offsite: boolean
}

export interface Recovery {
  /** Data lost, as text, e.g. "16 h". */
  lost: string
  /** Time until service is back, as text. */
  downtime: string
  /** Total loss: no usable copy. */
  total: boolean
  how: string
  /** Code panel lines that matter for this case. */
  lines: number[]
}

export function code(s: Settings): string[] {
  const lines = [
    'kind: CronJob   # pg-dump-nightly',
    'spec:',
    '  schedule: "0 2 * * *"',
    '  # pg_dump -d "$db" | gzip > silo/backups/...',
  ]
  if (s.strategy !== 'dump')
    lines.push(
      'kind: ObjectStore   # Barman Cloud plugin',
      '  destinationPath: s3://backups/platform-pg/',
      'kind: Cluster',
      '  plugins: [{name: barman-cloud.cloudnative-pg.io,',
      '             isWALArchiver: true}]',
    )
  if (s.strategy === 'replica') lines.push('  instances: 2  # + a synchronous replica')
  lines.push(
    s.offsite
      ? 'mc mirror silo/backups offsite/backups   # off the VM'
      : '# backups stay in Silo, on the same VM',
  )
  return lines
}

export function recover(s: Settings): Recovery {
  const lines = code(s)
  const at = (needle: string) => lines.findIndex((l) => l.includes(needle))
  const where = at(s.offsite ? 'mc mirror' : 'same VM')
  if (s.failure === 'vm' && !s.offsite)
    return {
      lost: 'everything',
      downtime: 'no restore possible',
      total: true,
      how: 'The backups were in Silo on the lost VM, so they are gone with it.',
      lines: [where],
    }
  const rebuild = s.failure === 'vm' ? 60 : 0
  if (s.strategy === 'replica' && s.failure === 'disk')
    return {
      lost: 'nothing',
      downtime: '30 s',
      total: false,
      how: 'The synchronous replica already has every commit; it is promoted.',
      lines: [at('instances: 2')],
    }
  if (s.strategy === 'dump')
    return {
      lost: '16 h',
      downtime: `${20 + rebuild} min`,
      total: false,
      how:
        s.failure === 'bad-migration'
          ? 'Restore the 02:00 dump: the bad migration is undone, and so is the whole day.'
          : 'Restore the 02:00 dump: everything since then is lost.',
      lines: [at('schedule'), where],
    }
  return {
    lost: 'about 1 min',
    downtime: `${30 + rebuild} min`,
    total: false,
    how:
      s.failure === 'bad-migration'
        ? s.strategy === 'replica'
          ? 'The replica applied the drop too. Restore to 17:59 from the base backup and WAL.'
          : 'Restore to 17:59, just before the migration, from the base backup and WAL.'
        : 'Restore the base backup and replay archived WAL up to the failure.',
    lines: [at('isWALArchiver'), where],
  }
}
