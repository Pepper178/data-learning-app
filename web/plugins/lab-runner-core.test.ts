import { describe, expect, test } from 'vitest'

import {
  cleanOutput,
  exitProblem,
  failureHint,
  formatLog,
  MAX_EXPECTED,
  outputProblem,
  readLab,
  writeExpected,
} from './lab-runner-core.ts'

const LAB = `# DE1 self-lab
image: postgres:17.6
steps:
  - title: Start Postgres
    purpose: Run the pinned version.
    command: docker run -d --name pg -e POSTGRES_PASSWORD=lab postgres:17.6
    expected: TODO # filled in by lab-runner
  - title: Break it
    purpose: See the error.
    command: docker exec pg psql -U postgres -c "SELECT nope"
    expected: TODO
    fails: true
`

describe('readLab', () => {
  test('parses a valid lab', () => {
    const lab = readLab(LAB)
    expect(lab.image).toBe('postgres:17.6')
    expect(lab.steps[1]?.fails).toBe(true)
  })

  test('lists schema problems', () => {
    expect(() => readLab(LAB.replace('postgres:17.6\n', 'postgres:latest\n'))).toThrow(
      /image: .*never latest/,
    )
  })
})

describe('cleanOutput', () => {
  test('drops colour codes, redraws, trailing spaces and edge blank lines', () => {
    const raw = '\n\n\u001b[32mOK\u001b[0m   \r\nPulling 10%\rPulling 100%\n\n'
    expect(cleanOutput(raw)).toBe('OK\nPulling 100%')
  })

  test('keeps blank lines inside the output', () => {
    expect(cleanOutput('a\n\nb\n')).toBe('a\n\nb')
  })
})

test('outputProblem rejects empty and oversized output', () => {
  expect(outputProblem('')).toMatch(/no output/)
  expect(outputProblem('x'.repeat(MAX_EXPECTED + 1))).toMatch(/max 8000/)
  expect(outputProblem('ok')).toBeUndefined()
})

test('failureHint explains the TTY error', () => {
  expect(failureHint('the input device is not a TTY')).toMatch(/-it/)
  expect(failureHint('ERROR: column "nope" does not exist')).toBeUndefined()
})

test('exitProblem matches exit codes with fails', () => {
  const run = { index: 0, title: 't', command: 'c', output: 'o', seconds: 1 }
  expect(exitProblem({ ...run, exitCode: 0 }, undefined)).toBeUndefined()
  expect(exitProblem({ ...run, exitCode: 1 }, true)).toBeUndefined()
  expect(exitProblem({ ...run, exitCode: 2 }, undefined)).toMatch(/exited 2/)
  expect(exitProblem({ ...run, exitCode: 0 }, true)).toMatch(/must really break/)
})

test('writeExpected replaces only expected fields and keeps comments', () => {
  const out = writeExpected(
    LAB,
    new Map([
      [0, 'a1b2c3'],
      [1, 'ERROR:  column "nope" does not exist\nLINE 1: SELECT nope'],
    ]),
  )
  expect(out).toContain('# DE1 self-lab')
  expect(out).toContain('command: docker exec pg psql -U postgres -c "SELECT nope"')
  expect(out).toContain(
    '    expected: |-\n      ERROR:  column "nope" does not exist\n      LINE 1: SELECT nope',
  )
  expect(out).toContain('fails: true')
  const lab = readLab(out)
  expect(lab.steps[0]?.expected).toBe('a1b2c3')
  expect(lab.steps[1]?.expected).toBe('ERROR:  column "nope" does not exist\nLINE 1: SELECT nope')
})

test('formatLog records each step with its exit code', () => {
  const log = formatLog(
    {
      lab: 'content/de/de1-postgres/lab.yaml',
      image: 'postgres:17.6',
      runner: 'docker:29.10.1-dind',
      startedAt: '2026-12-06T00:00:00Z',
    },
    [{ index: 0, title: 'Start', command: 'echo hi', exitCode: 0, output: 'hi', seconds: 0.2 }],
  )
  expect(log).toContain('== step 1: Start  (exit 0, 0.2 s)')
  expect(log).toContain('$ echo hi\nhi')
})
