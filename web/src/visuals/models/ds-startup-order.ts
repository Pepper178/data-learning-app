// The Compose edition's start-up chain for the catalog: postgres → polaris → polaris-init →
// starrocks-init → airflow-scheduler. Example times in seconds; Polaris takes 30 s to be ready.
export type Condition = 'service_started' | 'service_healthy'
export type Run = 'first' | 'second'

export interface Settings {
  condition: Condition
  idempotent: boolean
  run: Run
}

export interface StartEvent {
  t: number
  text: string
  ok: boolean
  /** Line of the code panel. */
  line: number
}

export interface StartResult {
  events: StartEvent[]
  ready: boolean
  stuckAt: string | null
}

export function code(s: Settings): string[] {
  return [
    'polaris:',
    '  healthcheck:',
    '    test: curl -fsS http://127.0.0.1:8182/q/health/ready',
    'polaris-init:',
    '  depends_on:',
    `    polaris: {condition: ${s.condition}}`,
    s.idempotent
      ? '  # creates catalog warehouse if it is missing'
      : '  # creates catalog warehouse (fails if it exists)',
    'starrocks-init:',
    '  depends_on:',
    '    polaris-init: {condition: service_completed_successfully}',
    'airflow-scheduler:',
    '  depends_on:',
    '    starrocks-init: {condition: service_completed_successfully}',
  ]
}

export function start(s: Settings): StartResult {
  const ev: StartEvent[] = [
    { t: 0, text: 'postgres starts; healthy at 5 s', ok: true, line: 0 },
    { t: 5, text: 'polaris starts; it needs 30 s to be ready', ok: true, line: 2 },
  ]
  const initAt = s.condition === 'service_started' ? 6 : 35
  if (s.condition === 'service_started') {
    ev.push({
      t: 6,
      text: 'polaris-init starts as soon as polaris has started, not when it is ready',
      ok: true,
      line: 5,
    })
    if (s.run === 'first') {
      ev.push({
        t: 7,
        text: 'polaris-init: connection refused (Polaris still booting); exits 1',
        ok: false,
        line: 5,
      })
      ev.push({
        t: 7,
        text: 'starrocks-init and airflow-scheduler never start: their condition failed',
        ok: false,
        line: 9,
      })
      return { events: ev, ready: false, stuckAt: 'polaris-init' }
    }
    ev.push({
      t: 7,
      text: 'Second run: Polaris data is warm, but the init still races its start-up',
      ok: true,
      line: 5,
    })
    ev.push({
      t: 8,
      text: 'polaris-init: connection refused; exits 1',
      ok: false,
      line: 5,
    })
    return { events: ev, ready: false, stuckAt: 'polaris-init' }
  }
  ev.push({ t: initAt, text: 'polaris is healthy; polaris-init starts', ok: true, line: 5 })
  if (s.run === 'second' && !s.idempotent) {
    ev.push({
      t: initAt + 2,
      text: 'polaris-init: catalog warehouse already exists (409); exits 1',
      ok: false,
      line: 6,
    })
    ev.push({
      t: initAt + 2,
      text: 'starrocks-init and airflow-scheduler never start',
      ok: false,
      line: 9,
    })
    return { events: ev, ready: false, stuckAt: 'polaris-init' }
  }
  ev.push({
    t: initAt + 2,
    text:
      s.run === 'second'
        ? 'polaris-init: catalog warehouse exists, nothing to do; exits 0'
        : 'polaris-init: catalog warehouse created; exits 0',
    ok: true,
    line: 6,
  })
  ev.push({ t: initAt + 3, text: 'starrocks-init runs and exits 0', ok: true, line: 9 })
  ev.push({ t: initAt + 8, text: 'airflow-scheduler starts: platform ready', ok: true, line: 12 })
  return { events: ev, ready: true, stuckAt: null }
}
