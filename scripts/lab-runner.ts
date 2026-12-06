// scripts/lab-runner — runs a self-lab exactly as a learner would and writes the real
// output of every step into its `expected` field (content guide § 4).
//
//   node scripts/lab-runner.ts content/de/de1-postgres/lab.yaml [--dry-run] [--keep]
//
// Each run starts a throwaway Docker-in-Docker container (pinned below) on its own
// bridge network, so the lab's own `docker run --name pg …` commands cannot clash with
// anything on this machine. Steps run in order with `sh -c` in /lab inside it; files
// and containers persist between steps, shell variables do not. Commands must not need
// a terminal (no `-it`). The step's stdout and stderr are captured together.
//
// The DinD container is privileged (Docker needs it to run containers inside), but it
// gets memory, CPU and process limits, its daemon listens only on its Unix socket, and
// it is removed at the end unless --keep is given. Run it on a dev machine, not
// unattended in prod.
//
// Output: the lab file is rewritten in place (only `expected` fields change; review
// the diff), and a log for the content PR is saved under .lab-runner/.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

import {
  cleanOutput,
  exitProblem,
  failureHint,
  formatLog,
  outputProblem,
  readLab,
  writeExpected,
  type StepRun,
} from '../web/plugins/lab-runner-core.ts'

/** Pinned runner image; bump it like any other version (docs/versions.md). */
const RUNNER_IMAGE = 'docker:29.10.1-dind'
const LIMITS = ['--memory', '6g', '--cpus', '4', '--pids-limit', '4096']
const STEP_TIMEOUT_S = Number(process.env.LAB_STEP_TIMEOUT ?? 600)
const REPO_ROOT = join(import.meta.dirname, '..')

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const files = args.filter((a) => !a.startsWith('--'))
for (const f of flags) {
  if (!['--dry-run', '--keep', '--help'].includes(f)) usage(`unknown option ${f}`)
}
if (flags.has('--help')) usage()
if (files.length !== 1) usage('give exactly one lab.yaml')

function usage(error?: string): never {
  if (error) console.error(`lab-runner: ${error}`)
  console.error('usage: node scripts/lab-runner.ts <content/.../lab.yaml> [--dry-run] [--keep]')
  console.error('  --dry-run  run and print, but do not rewrite the lab file')
  console.error('  --keep     leave the runner container up for debugging')
  process.exit(error ? 2 : 0)
}

function docker(argv: string[], opts: { input?: string; timeoutS?: number } = {}) {
  const r = spawnSync('docker', argv, {
    encoding: 'utf8',
    input: opts.input,
    timeout: (opts.timeoutS ?? 120) * 1000,
    maxBuffer: 64 * 1024 * 1024,
  })
  const timedOut = r.error && 'code' in r.error && r.error.code === 'ETIMEDOUT'
  return {
    status: timedOut ? 124 : (r.status ?? 1),
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    timedOut: Boolean(timedOut),
  }
}

function must(argv: string[], what: string) {
  const r = docker(argv)
  if (r.status !== 0) throw new Error(`${what} failed: ${r.stderr.trim() || r.stdout.trim()}`)
  return r.stdout.trim()
}

const labPath = files[0] as string
const labRel = relative(REPO_ROOT, join(process.cwd(), labPath)).split('\\').join('/')
const text = readFileSync(labPath, 'utf8')
const lab = (() => {
  try {
    return readLab(text)
  } catch (e) {
    console.error(`lab-runner: ${labRel} is not a valid lab:\n${(e as Error).message}`)
    process.exit(1)
  }
})()

const id = `lab-runner-${randomBytes(4).toString('hex')}`
const startedAt = new Date().toISOString()
const runs: StepRun[] = []
const problems: string[] = []

function cleanup() {
  if (flags.has('--keep')) {
    console.error(
      `lab-runner: kept container ${id} (remove: docker rm -f ${id}; docker network rm ${id})`,
    )
    return
  }
  docker(['rm', '-f', '-v', id])
  docker(['network', 'rm', id])
}

try {
  console.log(`lab-runner: ${labRel} (image ${lab.image}) in ${RUNNER_IMAGE}`)
  must(['network', 'create', '--label', 'lab-runner=1', id], 'creating the network')
  must(
    [
      'run',
      '-d',
      '--privileged',
      '--name',
      id,
      '--hostname',
      'lab',
      '--network',
      id,
      '--label',
      'lab-runner=1',
      ...LIMITS,
      RUNNER_IMAGE,
      'dockerd',
      '--host=unix:///var/run/docker.sock',
    ],
    'starting the runner',
  )
  // Wait for the inner daemon, then make the working directory.
  const deadline = Date.now() + 60_000
  while (docker(['exec', id, 'docker', 'info'], { timeoutS: 10 }).status !== 0) {
    if (Date.now() > deadline) throw new Error('the inner Docker daemon did not start in 60 s')
    spawnSync('sleep', ['1'])
  }
  must(['exec', id, 'mkdir', '-p', '/lab'], 'creating /lab')

  for (const [index, step] of lab.steps.entries()) {
    process.stdout.write(`  step ${index + 1}/${lab.steps.length}: ${step.title} … `)
    const t0 = performance.now()
    const r = docker(['exec', '-w', '/lab', id, 'sh', '-c', `exec 2>&1\n${step.command}`], {
      timeoutS: STEP_TIMEOUT_S,
    })
    const output = cleanOutput(r.stdout + r.stderr)
    const run: StepRun = {
      index,
      title: step.title,
      command: step.command,
      exitCode: r.status,
      output,
      seconds: (performance.now() - t0) / 1000,
    }
    runs.push(run)
    const stepProblems = [
      r.timedOut ? `timed out after ${STEP_TIMEOUT_S} s` : undefined,
      exitProblem(run, step.fails),
      outputProblem(output),
    ].filter(Boolean)
    if (stepProblems.length === 0) {
      console.log(`ok (exit ${run.exitCode}, ${run.seconds.toFixed(1)} s)`)
      continue
    }
    console.log('FAILED')
    const hint = failureHint(output)
    for (const p of stepProblems) problems.push(`step ${index + 1} (${step.title}) ${p}`)
    if (hint) problems.push(`  hint: ${hint}`)
    console.error(output.split('\n').slice(-15).join('\n'))
    // Later steps depend on this one; running them would only add noise.
    break
  }
} catch (e) {
  problems.push((e as Error).message)
} finally {
  cleanup()
}

const logDir = join(REPO_ROOT, '.lab-runner')
mkdirSync(logDir, { recursive: true })
const stamp = startedAt.replace(/[:.]/g, '-')
const logFile = join(logDir, `${basename(dirname(labPath))}-${stamp}.log`)
writeFileSync(
  logFile,
  formatLog({ lab: labRel, image: lab.image, runner: RUNNER_IMAGE, startedAt }, runs) +
    (problems.length ? `\nPROBLEMS\n${problems.join('\n')}\n` : ''),
)
console.log(`lab-runner: log ${relative(process.cwd(), logFile)}`)

if (problems.length > 0) {
  console.error(`lab-runner: ${labRel} not updated:\n${problems.join('\n')}`)
  process.exit(1)
}
if (flags.has('--dry-run')) {
  for (const r of runs) console.log(`\n== step ${r.index + 1}: ${r.title}\n${r.output}`)
  console.log('\nlab-runner: dry run, lab file unchanged')
} else {
  writeFileSync(labPath, writeExpected(text, new Map(runs.map((r) => [r.index, r.output]))))
  console.log(`lab-runner: wrote ${runs.length} expected output(s) to ${labRel}; review the diff`)
}
