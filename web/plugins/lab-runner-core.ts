// Pure parts of scripts/lab-runner: reading a lab.yaml, cleaning captured output and
// writing it back into the `expected` fields without disturbing the rest of the file.
import { isMap, isSeq, parseDocument, Scalar } from 'yaml'

import { labSchema, type Lab } from '../src/content/schema.ts'

/** Same cap as the schema's `expected` field. */
export const MAX_EXPECTED = 8000

/** Parses and validates a lab file; throws with every schema problem listed. */
export function readLab(text: string): Lab {
  const doc = parseDocument(text, { uniqueKeys: true })
  if (doc.errors.length > 0) throw new Error(doc.errors.map((e) => e.message).join('\n'))
  const r = labSchema.safeParse(doc.toJS())
  if (!r.success) {
    const lines = r.error.issues.map((i) => `${i.path.join('.') || '(file)'}: ${i.message}`)
    throw new Error(lines.join('\n'))
  }
  return r.data
}

// ANSI colour and cursor sequences (CSI and OSC), which terminals hide but files keep.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g

/**
 * Output as a learner would read it on screen: no colour codes or carriage-return
 * redraws, no trailing spaces, no leading or trailing blank lines.
 */
export function cleanOutput(raw: string): string {
  const lines = raw
    .replace(ANSI, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    // A progress bar redraws its line with \r; keep what was shown last.
    .map((line) => (line.split('\r').at(-1) ?? '').replace(/\s+$/, ''))
  while (lines.length > 0 && lines[0] === '') lines.shift()
  while (lines.length > 0 && lines.at(-1) === '') lines.pop()
  return lines.join('\n')
}

/** Why a captured output cannot go into `expected`, or undefined when it can. */
export function outputProblem(output: string): string | undefined {
  if (output === '') return 'produced no output; add a command that shows a result (e.g. a SELECT)'
  if (output.length > MAX_EXPECTED)
    return `output has ${output.length} characters (max ${MAX_EXPECTED}); trim it with head, LIMIT or -q`
  return undefined
}

/** Hints for failures that come from how the step is written, not from the tool. */
export function failureHint(output: string): string | undefined {
  if (/input device is not a TTY|not a tty/i.test(output))
    return 'the command asks for a terminal (-it); labs must run without one, e.g. `docker exec pg psql -c "…"`'
  return undefined
}

/**
 * Returns the lab file with `steps[i].expected` replaced for each entry in `outputs`.
 * Comments, key order and every other value stay exactly as they were.
 */
export function writeExpected(text: string, outputs: ReadonlyMap<number, string>): string {
  const doc = parseDocument(text, { uniqueKeys: true })
  const steps = doc.get('steps', true)
  if (!isSeq(steps)) throw new Error('lab file has no steps list')
  for (const [i, output] of outputs) {
    const step = steps.items[i]
    if (!isMap(step)) throw new Error(`steps[${i}] is not a mapping`)
    const node = new Scalar(output)
    node.type = Scalar.BLOCK_LITERAL
    step.set('expected', node)
  }
  return doc.toString({ lineWidth: 0 })
}

export interface StepRun {
  index: number
  title: string
  command: string
  exitCode: number
  output: string
  seconds: number
}

/** Whether a step ended the way the lab says it should. */
export function exitProblem(run: StepRun, fails: boolean | undefined): string | undefined {
  if (fails && run.exitCode === 0)
    return 'is marked `fails: true` but exited 0; the "break it" step must really break'
  if (!fails && run.exitCode !== 0)
    return `exited ${run.exitCode}; mark it \`fails: true\` if that is the point of the step`
  return undefined
}

/** The log attached to a content PR: what ran, where, and what came out. */
export function formatLog(
  meta: { lab: string; image: string; runner: string; startedAt: string },
  runs: readonly StepRun[],
): string {
  const head = [
    `lab-runner log`,
    `lab:        ${meta.lab}`,
    `lab image:  ${meta.image}`,
    `runner:     ${meta.runner}`,
    `started:    ${meta.startedAt}`,
    '',
  ]
  const body = runs.flatMap((r) => [
    `== step ${r.index + 1}: ${r.title}  (exit ${r.exitCode}, ${r.seconds.toFixed(1)} s)`,
    '$ ' + r.command.replace(/\n/g, '\n  '),
    r.output,
    '',
  ])
  return [...head, ...body].join('\n')
}
