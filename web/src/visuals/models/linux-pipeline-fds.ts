// A two-stage nightly load in bash: redirections, exit codes and what the script does next.
// Facts, all from https://man7.org/linux/man-pages/man1/bash.1.html (REDIRECTION, Pipelines,
// set -e, pipefail, word splitting and pathname expansion) and
// https://man7.org/linux/man-pages/man7/pipe.7.html (SIGPIPE).
// The scripts, messages and file names are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Redirect = 'out' | 'split' | 'both' | 'late'
export type Fails = 'none' | 'extract' | 'transform'
export interface Settings {
  redirect: Redirect
  fails: Fails
  pipefail: boolean
  errexit: boolean
}

export const REDIRECT_TEXT: Record<Redirect, string> = {
  out: '> orders.csv',
  split: '> orders.csv 2> err.log',
  both: '> orders.csv 2>&1',
  late: '2>&1 > orders.csv',
}

export const script = (s: Settings): string[] => [
  '#!/bin/bash',
  `set ${s.errexit ? '-e' : '+e'}; set ${s.pipefail ? '-o' : '+o'} pipefail`,
  'extract | transform \\',
  `  ${REDIRECT_TEXT[s.redirect]}`,
  'mv orders.csv ready/',
]

/** Where transform's stderr goes. Its stdout always goes to orders.csv. */
export const errTarget = (r: Redirect) =>
  r === 'split' ? 'err.log' : r === 'both' ? 'orders.csv' : 'terminal'

/** 128 + 13: the status of a writer ended by SIGPIPE. */
const SIGPIPE = 141

export function result(s: Settings) {
  // When transform ends part way, the next write of extract meets a pipe with no reader.
  const first = s.fails === 'extract' ? 1 : s.fails === 'transform' ? SIGPIPE : 0
  const codes = [first, Number(s.fails === 'transform')] as const
  const status = s.pipefail ? codes[1] || codes[0] : codes[1]
  const stops = s.errexit && status !== 0
  const dirty = errTarget(s.redirect) === 'orders.csv'
  const partial = s.fails !== 'none'
  const published = stops ? 'No' : dirty || partial ? 'Yes, but broken' : 'Yes, complete'
  return { codes, status, stops, dirty, partial, published }
}

export interface Run {
  done: number
}
export type RunEvent = { type: 'step' }
export const STEPS = 4

export function pipeline(s: Settings) {
  const r = result(s)
  const err = errTarget(s.redirect)
  const notes = [
    'The shell makes a pipe: stdout of extract goes in, stdin of transform reads it.',
    `The redirections of transform are applied left to right: stdout to orders.csv, stderr to ${err === 'terminal' ? 'the terminal' : err}.`,
    s.fails === 'none'
      ? 'Both run at once. Rows flow through; transform writes a warning to stderr.'
      : `Both run at once. ${s.fails} fails part way, so only some rows arrive.`,
    `extract ${r.codes[0] === SIGPIPE ? 'lost its reader: SIGPIPE, 141' : `exits ${r.codes[0]}`}, transform exits ${r.codes[1]}. The pipeline status is ${r.status}${s.pipefail ? ' (pipefail)' : ', from transform alone'}.`,
  ]
  notes.push(
    r.stops
      ? 'set -e sees a non-zero status and ends the script. mv never runs.'
      : `The script goes on and runs mv${r.published === 'Yes, complete' ? ': a complete file is published.' : r.partial ? ': a half-made file is published.' : ': the warning text is inside the file.'}`,
  )
  const machine: Machine<Run, RunEvent> = {
    initial: { done: 0 },
    intro: 'The script is about to run. Step through it.',
    step: ({ done }) => {
      const note = notes[done]
      return note ? { state: { done: done + 1 }, note } : null
    },
    next: ({ done }) => (done <= STEPS ? { type: 'step' } : null),
  }
  return predictOnce(machine, {
    place: 'script',
    ask: ({ done }) =>
      done <= STEPS
        ? {
            text: 'Will orders.csv reach ready/?',
            options: ['Yes, complete', 'Yes, but broken', 'No'],
            answer: r.published,
            why: r.stops
              ? 'The failure reached the status, and set -e stopped the script.'
              : r.published === 'Yes, complete'
                ? 'Nothing failed and no error text went into the file.'
                : r.partial
                  ? s.errexit
                    ? 'The status was 0, because only transform counts without pipefail.'
                    : 'Without set -e the script goes on after a failure.'
                  : '2>&1 after the redirect sends the warning into the file.',
          }
        : null,
    decides: (_, { done }) => done === STEPS,
  })
}

// ---------- Small view: the order of redirections ----------

export type Order = 'file-first' | 'dup-first'
export const ORDERS: Record<
  Order,
  { code: string; steps: readonly string[]; out: string; err: string }
> = {
  'file-first': {
    code: 'load.sh > run.log 2>&1',
    steps: ['1. fd 1 → run.log', '2. fd 2 → copy of fd 1: run.log'],
    out: 'run.log',
    err: 'run.log',
  },
  'dup-first': {
    code: 'load.sh 2>&1 > run.log',
    steps: ['1. fd 2 → copy of fd 1: terminal', '2. fd 1 → run.log'],
    out: 'run.log',
    err: 'terminal',
  },
}

// ---------- Small view: the status of a three-stage pipeline ----------

export type Case = 'ok' | 'nomatch' | 'nofile'
export const CASES: Record<Case, { codes: readonly [number, number, number]; ask: string }> = {
  ok: { codes: [0, 0, 0], ask: 'Rows match' },
  nomatch: { codes: [0, 1, 0], ask: 'No row matches' },
  nofile: { codes: [1, 1, 0], ask: 'File missing' },
}
export const pipeStatus = (codes: readonly number[], pipefail: boolean) =>
  pipefail ? ([...codes].reverse().find((c) => c !== 0) ?? 0) : (codes.at(-1) ?? 0)

// ---------- Small view: word splitting ----------

export type Quoting = 'bare' | 'double' | 'single'
export type Value = 'space' | 'star'
export const VALUES: Record<Value, string> = { space: 'daily sales.csv', star: '*.csv' }
/** The files of the example folder that a pattern expands to. */
export const FOLDER = ['a.csv', 'b.csv'] as const
export function words(value: Value, q: Quoting): readonly string[] {
  if (q === 'single') return ['$f']
  if (q === 'double') return [VALUES[value]]
  return value === 'space' ? ['daily', 'sales.csv'] : FOLDER
}
