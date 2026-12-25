// One daily batch, normally at 05:20 UTC, sometimes late at 07:40. From the Databricks docs:
// scheduled triggers use Quartz cron with a time zone and run whether or not data is there;
// file arrival watches a Unity Catalog volume or external location (checked about every
// minute); table update watches Unity Catalog tables; a continuous job keeps one run active
// at all times.
export type Trigger = 'daily' | 'hourly' | 'file' | 'table' | 'continuous'
export type Source = 'files' | 'table'

export interface Event {
  time: string
  text: string
  kind: 'arrival' | 'useful' | 'empty'
}

export interface Result {
  events: Event[]
  hiddenEmpty: number
  runs: string
  empty: string
  wait: string
  verdict: 'good' | 'bad' | 'neutral'
}

const pad = (n: number) => String(n).padStart(2, '0')
const hm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)

export function simulate(trigger: Trigger, late: boolean, source: Source): Result {
  const at = late ? 7 * 60 + 40 : 5 * 60 + 20
  const arrival: Event = {
    time: hm(at),
    text: source === 'files' ? 'files land in the volume' : 'bronze.orders gets a commit',
    kind: 'arrival',
  }
  const sorted = (e: Event[]) => [...e].sort((a, b) => a.time.localeCompare(b.time))

  if (trigger === 'daily') {
    const run = 6 * 60
    if (!late) {
      return {
        events: sorted([
          arrival,
          { time: hm(run), text: 'scheduled run processes the batch', kind: 'useful' },
        ]),
        hiddenEmpty: 0,
        runs: '1',
        empty: '0',
        wait: dur(run - at),
        verdict: 'good',
      }
    }
    return {
      events: sorted([
        arrival,
        { time: hm(run), text: 'scheduled run: batch not there yet', kind: 'empty' },
      ]),
      hiddenEmpty: 0,
      runs: '1',
      empty: '1',
      wait: dur(24 * 60 + run - at),
      verdict: 'bad',
    }
  }
  if (trigger === 'hourly') {
    const first = Math.ceil(at / 60) * 60
    return {
      events: sorted([
        arrival,
        { time: hm(first - 60), text: 'run: nothing new', kind: 'empty' },
        { time: hm(first), text: 'run processes the batch', kind: 'useful' },
        { time: hm(first + 60), text: 'run: nothing new', kind: 'empty' },
      ]),
      hiddenEmpty: 21,
      runs: '24',
      empty: '23',
      wait: dur(first - at),
      verdict: 'neutral',
    }
  }
  if (trigger === 'continuous') {
    return {
      events: sorted([
        { time: '00:00', text: 'one run is always active', kind: 'empty' },
        arrival,
        { time: hm(at), text: 'the active run picks it up', kind: 'useful' },
      ]),
      hiddenEmpty: 0,
      runs: '1, always on',
      empty: 'idle ~24 h',
      wait: 'seconds to minutes',
      verdict: 'neutral',
    }
  }
  const matches = (trigger === 'file') === (source === 'files')
  if (!matches) {
    return {
      events: [arrival],
      hiddenEmpty: 0,
      runs: '0',
      empty: '0',
      wait: 'never runs',
      verdict: 'bad',
    }
  }
  return {
    events: sorted([
      arrival,
      { time: hm(at + 2), text: 'triggered run processes the batch', kind: 'useful' },
    ]),
    hiddenEmpty: 0,
    runs: '1',
    empty: '0',
    wait: 'a few min',
    verdict: 'good',
  }
}

export function code(trigger: Trigger): string[] {
  if (trigger === 'daily' || trigger === 'hourly')
    return [
      'schedule:',
      '  quartz_cron_expression:',
      `    "0 0 ${trigger === 'daily' ? '6' : '*'} * * ?"`,
      '  timezone_id: UTC',
    ]
  if (trigger === 'file')
    return ['trigger:', '  file_arrival:', '    url: >-', '      /Volumes/raw/sales/orders/']
  if (trigger === 'table')
    return [
      'trigger:',
      '  table_update:',
      '    table_names:',
      '      - main.bronze.orders',
      '    condition: ANY_UPDATED',
    ]
  return ['continuous:', '  pause_status: UNPAUSED']
}

/** Line to highlight: the cron expression, the watched path or table, or the pause status. */
export function focusLine(trigger: Trigger): number {
  if (trigger === 'table' || trigger === 'file') return 3
  if (trigger === 'continuous') return 1
  return 2
}

export function why(trigger: Trigger, late: boolean, source: Source): string {
  if (trigger === 'daily')
    return late
      ? 'The 06:00 run starts on time but the batch is not there yet. It runs on missing data, and the batch waits for tomorrow'
      : 'The batch lands before 06:00, so the one scheduled run finds it. This only works while the batch is never late'
  if (trigger === 'hourly')
    return 'An hourly schedule catches the batch within the hour, late or not, but 23 of 24 runs start compute and find nothing'
  if (trigger === 'continuous')
    return 'A continuous job keeps one run active all day. Latency is low, but you pay for compute while no data arrives'
  if (trigger === 'file' && source === 'table')
    return 'File arrival watches a volume or external location. A commit to a table adds no files there, so the job never starts'
  if (trigger === 'table' && source === 'files')
    return 'Table update watches Unity Catalog tables. Raw files in a volume are not a table commit, so the job never starts'
  return `The job starts when the data arrives, ${late ? 'late' : 'on time'} or not, and never runs on missing data`
}
