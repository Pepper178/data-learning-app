// A change to orders-api goes through CI gates, a merge and two deploys. Simplified from
// GitHub Actions and branch protection: `needs:` skips a job when the job it needs fails,
// a failing check blocks the merge only when it is required, and an image rebuilt at deploy
// time is a different artifact from the one CI tested.
export type Failing = 'none' | 'lint' | 'test' | 'scan'

export interface Settings {
  failing: Failing
  required: boolean
  buildOnce: boolean
}

export type State =
  'pass' | 'fail' | 'skipped' | 'merged' | 'blocked' | 'deployed' | 'rebuilt' | 'no image'

export interface Stage {
  id: string
  name: string
  state: State
  why: string
  line: number
}

export interface Run {
  stages: Stage[]
  merged: boolean
  /** What production runs at the end: yes, no, no deploy or old release. */
  prod: 'yes' | 'no' | 'no deploy' | 'old release'
}

export function code(s: Settings): string[] {
  const deploy = s.buildOnce
    ? 'image: orders-api:${{ github.sha }}'
    : 'run: docker build -t orders-api .'
  return [
    'jobs:',
    '  lint:  { ... }',
    '  test:  { needs: lint }',
    '  build: { needs: test }  # tag = commit SHA',
    '  scan:  { needs: build } # trivy --exit-code 1',
    s.required ? '# main: required checks = lint, test, scan' : '# main: no required checks',
    'deploy-staging:',
    `  ${deploy}`,
    'deploy-prod:',
    `  ${deploy}`,
  ]
}

const CHECKS: readonly { id: Exclude<Failing, 'none'> | 'build'; name: string; line: number }[] = [
  { id: 'lint', name: 'lint', line: 1 },
  { id: 'test', name: 'test', line: 2 },
  { id: 'build', name: 'build', line: 3 },
  { id: 'scan', name: 'scan', line: 4 },
]

export function run(s: Settings): Run {
  const stages: Stage[] = []
  let failed = false
  for (const c of CHECKS) {
    if (failed) {
      stages.push({ ...c, state: 'skipped', why: 'Its needs: job failed', line: c.line })
    } else if (c.id === s.failing) {
      failed = true
      stages.push({ ...c, state: 'fail', why: 'The check found a problem', line: c.line })
    } else {
      stages.push({
        ...c,
        state: 'pass',
        why: c.id === 'build' ? 'Image pushed with the commit SHA as its tag' : 'Check passed',
        line: c.line,
      })
    }
  }
  const merged = !failed || !s.required
  stages.push({
    id: 'merge',
    name: 'merge',
    state: merged ? 'merged' : 'blocked',
    why: merged
      ? failed
        ? 'Nothing is required, so the red run did not stop the merge'
        : 'Every required check passed'
      : 'A required check failed, so main is protected',
    line: 5,
  })
  const tested = !failed
  const built = s.failing !== 'lint' && s.failing !== 'test'
  for (const env of ['staging', 'prod'] as const) {
    const line = env === 'staging' ? 7 : 9
    if (!merged) {
      stages.push({ id: env, name: env, state: 'skipped', why: 'Nothing was merged', line })
    } else if (s.buildOnce && !built) {
      stages.push({
        id: env,
        name: env,
        state: 'no image',
        why: 'The build was skipped, so no image has this commit’s tag; the pull fails and the old release keeps running',
        line,
      })
    } else if (s.buildOnce) {
      stages.push({
        id: env,
        name: env,
        state: 'deployed',
        why: tested
          ? 'Runs the exact image CI tested'
          : 'Runs the image whose scan failed: a known vulnerability is live',
        line,
      })
    } else {
      stages.push({
        id: env,
        name: env,
        state: 'rebuilt',
        why: 'Rebuilt at deploy time: base layers and packages may differ from the tested build',
        line,
      })
    }
  }
  return {
    stages,
    merged,
    prod: !merged
      ? 'no deploy'
      : s.buildOnce && !built
        ? 'old release'
        : s.buildOnce && tested
          ? 'yes'
          : 'no',
  }
}
