// Small models for the Learn steps of the CI lesson. Sources as in bundle-ci-pipeline.ts.
export const COMMANDS = {
  init: { label: 'init', does: 'new files from a template, on your machine', changes: false },
  validate: { label: 'validate', does: 'a check of the configuration', changes: false },
  destroy: { label: 'destroy', does: 'deletes what the bundle deployed', changes: true },
} as const
export type Command = keyof typeof COMMANDS

export const JOBS = {
  ours: { label: 'acme/orders, prod', sub: 'repo:acme/orders:environment:prod' },
  env: { label: 'acme/orders, test', sub: 'repo:acme/orders:environment:test' },
  fork: { label: 'A fork, prod', sub: 'repo:eve/orders:environment:prod' },
} as const
export type CiJob = keyof typeof JOBS

export const TRUSTED = 'repo:acme/orders:environment:prod'
