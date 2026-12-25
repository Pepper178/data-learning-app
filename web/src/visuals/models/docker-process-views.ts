// Small views for "Containers are processes". Facts:
// - Namespaces: https://man7.org/linux/man-pages/man7/namespaces.7.html (pid, net, mnt, uts); the
//   host name of a container is its id unless you set one.
// - exec replaces the shell and keeps the process number:
//   https://docs.docker.com/reference/dockerfile/#entrypoint
// - SIGTERM, the grace period and SIGKILL: https://docs.docker.com/reference/cli/docker/container/stop/
// - Exit codes: https://docs.docker.com/engine/containers/run/#exit-status and signal(7)
// - Restart policies: https://docs.docker.com/engine/containers/start-containers-automatically/
// Process numbers, names and times are example values.

// ---------- 1. One process, two views ----------

export type Space = 'pid' | 'uts' | 'mnt' | 'net'
export const SPACES: Record<
  Space,
  { ask: string; host: readonly string[]; container: readonly string[]; note: string }
> = {
  pid: {
    ask: 'Which processes run?',
    host: ['1 systemd', '812 dockerd', '48211 uvicorn'],
    container: ['1 uvicorn'],
    note: 'It is one process with two numbers. The host sees every process; the container sees only its own.',
  },
  uts: {
    ask: 'What is your name?',
    host: ['vm-prod'],
    container: ['3f9c2b71d0ae'],
    note: 'The container has its own host name: the start of its id, unless you set another one.',
  },
  mnt: {
    ask: 'What is in /etc/os-release?',
    host: ['Ubuntu 24.04'],
    container: ['Debian 13'],
    note: 'The process sees the files of the image as its root folder. The files of the host are not hidden inside it: they are simply not mounted.',
  },
  net: {
    ask: 'Which ports are in use?',
    host: ['22 sshd'],
    container: ['8000 uvicorn'],
    note: 'Each side has its own network cards and ports. Ten containers can all listen on 8000 without a conflict.',
  },
}

// ---------- 2. A start script with and without exec ----------

export const script = (exec: boolean) => [
  '#!/bin/sh',
  'node migrate.js',
  exec ? 'exec "$@"' : '"$@"',
]
export const processes = (exec: boolean) =>
  exec
    ? [{ pid: 1, name: 'node server.js' }]
    : [
        { pid: 1, name: '/bin/sh /start.sh' },
        { pid: 14, name: 'node server.js' },
      ]

// ---------- 3. The grace period against the work ----------

/** Seconds the app needs to finish its open requests after SIGTERM. */
export const WORK_S = 20
export function stopWith(grace: number) {
  const clean = WORK_S <= grace
  return { clean, seconds: Math.min(WORK_S, grace), exitCode: clean ? 0 : 137 }
}

// ---------- 4. Reading an exit code ----------

const SIGNALS: Record<number, string> = { 6: 'SIGABRT', 9: 'SIGKILL', 11: 'SIGSEGV', 15: 'SIGTERM' }
export const signalOf = (code: number): string | null =>
  code > 128 ? (SIGNALS[code - 128] ?? null) : null
export const CODES: Record<string, { who: string; look: string }> = {
  1: {
    who: 'The app ended itself after an error',
    look: 'docker logs: the reason is in the last lines',
  },
  127: {
    who: 'The command was not found, so the app never started',
    look: 'the spelling and the PATH of CMD and ENTRYPOINT',
  },
  139: {
    who: 'The kernel, after the program touched memory that is not its own',
    look: 'compiled code: a C library, or one built for another base image',
  },
  143: {
    who: 'Somebody asked it to stop, and the default action ended it',
    look: 'who stopped it: a deploy, docker stop or another tool',
  },
}

// ---------- 5. Restart policies ----------

export const POLICIES = ['no', 'on-failure', 'always', 'unless-stopped'] as const
export type Policy = (typeof POLICIES)[number]
export type End = 'error' | 'clean' | 'stopped'
export const ENDS: readonly { end: End; text: string }[] = [
  { end: 'error', text: 'The process exits with 1' },
  { end: 'clean', text: 'The process exits with 0' },
  { end: 'stopped', text: 'You ran docker stop, and later the VM reboots' },
]
export function restarts(policy: Policy, end: End): boolean {
  switch (policy) {
    case 'no':
      return false
    case 'on-failure':
      return end === 'error'
    case 'always':
      return true
    case 'unless-stopped':
      return end !== 'stopped'
  }
}
export const POLICY_NOTE: Record<Policy, string> = {
  no: 'The default. Fine for a job that should run once, wrong for a service.',
  'on-failure': 'Good for a job that may fail and try again: success ends it.',
  always: 'Even a container that you stopped on purpose comes back after a reboot of the VM.',
  'unless-stopped':
    'Like always, but Docker remembers that you stopped it. This is what most services want.',
}
