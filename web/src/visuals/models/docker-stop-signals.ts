// What `docker stop` does to the API container. Outcomes measured with python:3.12.16-slim
// (Debian, /bin/sh is dash) and Docker's --init (tini); times rounded.
export type Form = 'exec' | 'shell' | 'shell-exec'

export interface Settings {
  form: Form
  handler: boolean
  init: boolean
}

export type File = 'dockerfile' | 'compose' | 'app'

export interface StopEvent {
  text: string
  file: File
  line: number
  ok: boolean
}

export interface StopResult {
  events: StopEvent[]
  seconds: number
  exitCode: number
  cleanup: boolean
}

export function dockerfile(s: Settings): string[] {
  const cmd =
    s.form === 'exec'
      ? 'CMD ["python", "/app/app.py"]'
      : s.form === 'shell'
        ? 'CMD python /app/app.py'
        : 'CMD exec python /app/app.py'
  return ['FROM python:3.12.16-slim', 'COPY app.py /app/app.py', cmd]
}

export function compose(s: Settings): string[] {
  return ['services:', '  api:', `    init: ${s.init}`, '    stop_grace_period: 10s']
}

export function app(s: Settings): string[] {
  return s.handler
    ? [
        'import signal, sys',
        'def stop(signum, frame):',
        '    close_connections()',
        '    sys.exit(0)',
        'signal.signal(signal.SIGTERM, stop)',
        'serve_forever()',
      ]
    : ['# no SIGTERM handler', 'serve_forever()']
}

const CMD_LINE = 2
const INIT_LINE = 2
const GRACE_LINE = 3

export function stop(s: Settings): StopResult {
  const direct = s.form !== 'shell'
  const pid1 = s.init ? 'tini (from --init)' : direct ? 'python' : 'sh'
  const ev: StopEvent[] = [
    {
      text: `docker stop sends SIGTERM to PID 1, which is ${pid1}`,
      file: s.init ? 'compose' : 'dockerfile',
      line: s.init ? INIT_LINE : CMD_LINE,
      ok: true,
    },
  ]
  // The handler registration line, or the "no handler" comment.
  const handlerLine = s.handler ? 4 : 0
  const kill = (why: string): StopResult => {
    ev.push({ text: why, file: 'app', line: handlerLine, ok: false })
    ev.push({
      text: 'After the 10 s grace period Docker sends SIGKILL: exit code 137, no clean-up',
      file: 'compose',
      line: GRACE_LINE,
      ok: false,
    })
    return { events: ev, seconds: 10, exitCode: 137, cleanup: false }
  }

  if (!s.init && !direct) {
    return kill('sh is PID 1 and does not pass SIGTERM on; python never hears it')
  }
  if (s.init && !direct) {
    ev.push({
      text: 'tini forwards SIGTERM to its child, sh, which exits at once',
      file: 'dockerfile',
      line: CMD_LINE,
      ok: false,
    })
    ev.push({
      text: 'python is killed with the container; its handler never runs: exit code 143',
      file: 'app',
      line: handlerLine,
      ok: false,
    })
    return { events: ev, seconds: 0.2, exitCode: 143, cleanup: false }
  }
  if (s.init) {
    ev.push({ text: 'tini forwards SIGTERM to python', file: 'compose', line: INIT_LINE, ok: true })
  }
  if (s.handler) {
    ev.push({
      text: 'python runs its handler, closes connections and exits 0',
      file: 'app',
      line: 2,
      ok: true,
    })
    return { events: ev, seconds: 0.2, exitCode: 0, cleanup: true }
  }
  if (s.init) {
    ev.push({
      text: 'python is not PID 1, so the default action ends it: exit code 143',
      file: 'app',
      line: 0,
      ok: true,
    })
    return { events: ev, seconds: 0.2, exitCode: 143, cleanup: false }
  }
  return kill('python is PID 1 with no handler, so the kernel ignores SIGTERM')
}
