// A change made in a Databricks Git folder, from branch to merged pull request. From the
// Databricks docs: branches are created and switched in the Git dialog, Commit & Push needs a
// message, the pull request is opened and merged in the Git provider, and Pull brings the
// merged change back into the Git folder.
export interface Step {
  why: string
  branch: string
  changes: string
  remoteBranches: string[]
  pr: 'none' | 'open' | 'merged'
  line: number
}

const FEATURE = 'feature/clean-dates'

export const STEPS: Step[] = [
  {
    why: 'Your Git folder is a clone of the repo, on main and in step with the remote',
    branch: 'main',
    changes: 'none',
    remoteBranches: ['main'],
    pr: 'none',
    line: 0,
  },
  {
    why: 'In the Git dialog you create feature/clean-dates from main and switch to it',
    branch: FEATURE,
    changes: 'none',
    remoteBranches: ['main'],
    pr: 'none',
    line: 1,
  },
  {
    why: 'You edit clean_orders.py; the Git dialog lists it as changed',
    branch: FEATURE,
    changes: '1 file',
    remoteBranches: ['main'],
    pr: 'none',
    line: 2,
  },
  {
    why: 'Commit & Push with a message: the branch and commit now exist on the remote',
    branch: FEATURE,
    changes: 'none',
    remoteBranches: ['main', FEATURE],
    pr: 'none',
    line: 3,
  },
  {
    why: 'You open the pull request in the Git provider, where CI and review run',
    branch: FEATURE,
    changes: 'none',
    remoteBranches: ['main', FEATURE],
    pr: 'open',
    line: 5,
  },
  {
    why: 'A reviewer approves and merges in the provider; main now has the change',
    branch: FEATURE,
    changes: 'none',
    remoteBranches: ['main'],
    pr: 'merged',
    line: 6,
  },
  {
    why: 'Back in the Git folder you switch to main and Pull, so your copy has the merge',
    branch: 'main',
    changes: 'none',
    remoteBranches: ['main'],
    pr: 'merged',
    line: 7,
  },
]

/** The same steps as plain git commands. */
export const CODE = [
  'git clone <repo-url>',
  'git switch -c feature/clean-dates',
  '# edit clean_orders.py',
  'git commit -am "Parse dates"',
  'git push -u origin HEAD',
  '# open the PR in the provider',
  '# a reviewer merges the PR',
  'git switch main && git pull',
]
