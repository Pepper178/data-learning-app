// Small models for the Learn steps of op5-gitops/01. Sources: https://docs.github.com/actions
// (jobs and needs, security hardening: pin actions to a full commit SHA), and
// https://docs.github.com/repositories (protected branches: require branches to be up to date),
// https://github.com/opencontainers/image-spec/blob/main/descriptor.md#digests . Job times, ids,
// names and versions are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. Jobs in a row or side by side ----------

export const JOBS = [
  { name: 'lint', seconds: 20 },
  { name: 'test', seconds: 120 },
  { name: 'build', seconds: 180 },
  { name: 'scan', seconds: 60 },
] as const
export type Fails = 'none' | (typeof JOBS)[number]['name']

export interface JobRun {
  name: string
  from: number
  to: number
  result: 'passed' | 'failed' | 'skipped'
}

/** `needs` puts lint, test and build in a row. scan always needs the image that build makes. */
export function schedule(needs: boolean, fails: Fails) {
  let clock = 0
  let broken = false
  const jobs = JOBS.map(({ name, seconds }): JobRun => {
    const waits = needs || name === 'scan'
    if (needs ? broken : name === 'scan' && fails === 'build')
      return { name, from: clock, to: clock, result: 'skipped' }
    const from = waits ? clock : 0
    const to = from + seconds
    clock = to
    if (name === fails) broken = true
    return { name, from, to, result: name === fails ? 'failed' : 'passed' }
  })
  const ran = jobs.filter((j) => j.result !== 'skipped')
  return {
    jobs,
    used: ran.reduce((sum, j) => sum + j.to - j.from, 0),
    /** When the author knows the result: the first red job, or the last green one. */
    known: jobs.find((j) => j.result === 'failed')?.to ?? Math.max(...ran.map((j) => j.to)),
  }
}
export const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// ---------- 2. Green on an old main ----------

export interface MergeState {
  strict: boolean
  /** PR 8 contains the newest main. */
  updated: boolean
  fixed: boolean
  merged: boolean
}
export type MergeEvent = { type: 'merge' | 'update' | 'fix' }

/** PR 8 still calls the old name, and only a test against the newest main shows it. */
export const checkIsRed = (s: MergeState) => s.updated && !s.fixed
export const mainIsRed = (s: MergeState) => s.merged && !s.fixed

export const mergeMachine = (strict: boolean): Machine<MergeState, MergeEvent> => ({
  initial: { strict, updated: false, fixed: false, merged: false },
  intro:
    'PR 7 renamed load() to load_orders() and is merged. PR 8 adds a new call to load(). Its tests passed before that, on the old main.',
  next: () => null,
  step(s, { type }) {
    if (s.merged) return null
    if (type === 'update')
      return s.updated
        ? null
        : {
            state: { ...s, updated: true },
            note: 'The branch now contains the newest main, and CI runs again. load() does not exist any more, so the check turns red before the merge.',
          }
    if (type === 'fix')
      return s.fixed
        ? null
        : {
            state: { ...s, fixed: true, updated: true },
            note: `${s.updated ? 'You' : 'You take in the newest main,'} change the call to load_orders(), and push. CI tests the branch together with PR 7, and it is green.`,
          }
    if (checkIsRed(s))
      return { state: s, note: 'The merge is blocked: the required check test is red.' }
    if (s.strict && !s.updated)
      return {
        state: s,
        note: 'The merge is blocked: the branch is out of date. The green check is about the old main, so GitHub asks for an update first.',
      }
    return {
      state: { ...s, merged: true },
      note: s.fixed
        ? 'PR 8 is merged, and main is still green.'
        : 'PR 8 is merged with a green check, and main is red. Nobody had tested the two changes together.',
    }
  },
})

// ---------- 3. The same commit, built again ----------

export interface BuildState {
  /** Patch number of libssl in the base image now. */
  base: number
  /** The libssl patch in each build, oldest first. */
  builds: readonly number[]
}
export type BuildEvent = { type: 'base' | 'build' }

export const digest = (n: number) =>
  `sha256:${(((n + 9) * 0x9e3779b1) >>> 0).toString(16).padStart(8, '0').slice(0, 4)}…`

export const REBUILD: Machine<BuildState, BuildEvent> = {
  initial: { base: 1, builds: [1] },
  intro:
    'Build 1 of commit 7d02f51 was tested. Build the same commit again without a cache, before or after the base image changes.',
  next: () => null,
  step(s, { type }) {
    if (type === 'base')
      return {
        state: { ...s, base: s.base + 1 },
        note: `The base image gets libssl 3.0.${s.base + 1}. Your repository has no new commit, and the existing builds do not change.`,
      }
    const n = s.builds.length + 1
    const tested = s.builds[0]
    return {
      state: { ...s, builds: [...s.builds, s.base] },
      note: `Build ${n} comes from the same commit but has another digest. ${
        s.base === tested
          ? 'The libraries are the same this time, but new file times alone change the digest.'
          : `It holds libssl 3.0.${s.base}, and the tests ran with 3.0.${tested}.`
      }`,
    }
  },
}

// ---------- 4. What a pin points at ----------

export type ActionPin = 'tag' | 'sha'
export interface ActionState {
  pin: ActionPin
  moved: boolean
  /** The code the last run executed. */
  ran: 'none' | 'reviewed' | 'unknown'
}
export type ActionEvent = { type: 'move' | 'run' }
export const REVIEWED = '5b1e…'
export const FOREIGN = 'c90a…'

export const actionMachine = (pin: ActionPin): Machine<ActionState, ActionEvent> => ({
  initial: { pin, moved: false, ran: 'none' },
  intro: `You reviewed commit ${REVIEWED} of the action upload-report. Its tag v2 points at that commit today.`,
  next: () => null,
  step(s, { type }) {
    if (type === 'move')
      return s.moved
        ? null
        : {
            state: { ...s, moved: true },
            note: `Someone with access to the action moves its tag v2 to commit ${FOREIGN}. Your repository shows no change at all.`,
          }
    const bad = s.pin === 'tag' && s.moved
    return {
      state: { ...s, ran: bad ? 'unknown' : 'reviewed' },
      note: bad
        ? `GitHub looks up v2 now and gets ${FOREIGN}. Code you never saw runs with the token of this job.`
        : `The runner downloads commit ${REVIEWED}, the code you reviewed.${s.moved ? ' A full SHA cannot be moved.' : ''}`,
    }
  },
})
