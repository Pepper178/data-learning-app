import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, radio } from './dbx-test-kit'
import { MergeThenPull, NotebookInGit, SwitchBranch } from './git-folder-views'

describe('small views of Git folders', () => {
  test('outputs stay out, a switch changes files, a merge needs a pull', async () => {
    const user = userEvent.setup()
    const parts = render(<NotebookInGit />)
    await user.click(radio('Cell output'))
    expect(place('Commit').getByText('not included')).toBeInTheDocument()
    parts.unmount()
    const branch = render(<SwitchBranch />)
    await user.click(button('Switch to main'))
    expect(branch.queryByText('clean_dates.py')).not.toBeInTheDocument()
    branch.unmount()
    const merge = render(<MergeThenPull />)
    await user.click(button('Merge the pull request'))
    expect(place('Your Git folder on main').getByText('behind')).toBeInTheDocument()
    await user.click(button('Pull'))
    expect(place('Your Git folder on main').getByText('pulled')).toBeInTheDocument()
    expect(await seriousViolations(merge.container)).toEqual([])
  })
})
