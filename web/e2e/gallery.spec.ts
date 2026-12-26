import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { visualIds } from '../src/visuals/registry.ts'
import { layoutReport } from './visual-checks.ts'

// Runs against the dev server: /dev/visuals shows every registered visual.
const GALLERY = '/dev/visuals'

async function focusByTab(page: Page, target: Locator, max = 400) {
  // Move toward the target so reaching an earlier control does not wrap round every
  // visual in the gallery. When focus fell to <body> (a button that disabled itself),
  // the browser keeps its place, so try backwards briefly first.
  const where = await target.evaluate((el) => {
    const active = document.activeElement
    if (!active || active === document.body) return 'unknown'
    return el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING
      ? 'before'
      : 'after'
  })
  const passes: [string, number][] =
    where === 'before'
      ? [['Shift+Tab', max]]
      : where === 'after'
        ? [['Tab', max]]
        : [
            ['Shift+Tab', 15],
            ['Tab', max],
          ]
  for (const [key, presses] of passes) {
    for (let i = 0; i < presses; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return
      await page.keyboard.press(key)
    }
  }
  if (await target.evaluate((el) => el === document.activeElement)) return
  throw new Error(`Never reached ${target.toString()} by Tab`)
}

/** Presses a named button of one figure with the keyboard. */
const buttonPress = (page: Page, figure: Locator) => async (name: string) => {
  await focusByTab(page, figure.getByRole('button', { name, exact: true }))
  await page.keyboard.press('Enter')
}

/** Drive each visual with the keyboard only and check that it reacts. */
const flows: Record<string, (page: Page, figure: Locator) => Promise<void>> = {
  'linux-inode-links': async (page, figure) => {
    for (const name of ['Loader opens', 'Skip', 'rm in/']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('no names left').first()).toBeVisible()
  },
  'linux-permission-check': async (page, figure) => {
    for (const name of ['Skip', 'Forward', 'Forward', 'Forward', 'Forward']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('group: denied').first()).toBeVisible()
  },
  'linux-pipeline-fds': async (page, figure) => {
    for (const name of ['Skip', 'Forward', 'Forward', 'Forward', 'Forward', 'Forward']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('ready/orders.csv').first()).toBeVisible()
  },
  'linux-process-signals': async (page, figure) => {
    for (const name of ['Disk stalls', 'Skip', 'kill -KILL', 'Disk answers']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('left behind').first()).toBeVisible()
  },
  'linux-memory-pressure': async (page, figure) => {
    for (const name of ['Read a big file', 'Skip', 'Loader grows']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('free: 0 GB').first()).toBeVisible()
  },
  'linux-service-restart': async (page, figure) => {
    for (const name of ['Skip', 'start', 'Loader ends', 'Wait']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.scene').getByText('start 2 of 5').first()).toBeVisible()
  },
  'spark-shuffle': async (page, figure) => {
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('VN = 8')).toBeVisible()
    await expect(figure.getByText(/Step 3 of 3/)).toBeVisible()
    const reset = figure.getByRole('button', { name: 'Reset' })
    await focusByTab(page, reset)
    await page.keyboard.press('Enter')
    await expect(figure.getByText(/Step 0 of 3/)).toBeVisible()
  },
  'spark-skew-sim': async (page, figure) => {
    const slider = figure.getByRole('slider')
    await focusByTab(page, slider)
    await page.keyboard.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuetext', '41%')
    await focusByTab(page, figure.getByRole('radio', { name: 'No fix' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'AQE skew join' })).toBeChecked()
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('p107 part 1')).toBeVisible()
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, forward)
    await page.keyboard.press('Enter')
    await expect(figure.getByText(/The stage is done after/).first()).toBeVisible()
  },
  'parquet-explorer': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Random' })).toBeChecked()
    const slider = figure.getByRole('slider')
    await focusByTab(page, slider)
    await page.keyboard.press('ArrowLeft')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Mar 14')
    const country = figure.getByRole('checkbox', { name: 'country' })
    await focusByTab(page, country)
    await page.keyboard.press('Space')
    await expect(country).toBeChecked()
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 5; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText(/Step 5 of 5/)).toBeVisible()
    await expect(figure.getByText('10 of 10')).toBeVisible()
    const rg7 = figure.getByRole('button', { name: 'RG7' })
    await focusByTab(page, rg7)
    await page.keyboard.press('Enter')
    await expect(rg7).toHaveAttribute('aria-pressed', 'true')
  },
  'pg-page-layout': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('UPDATE product 7')
    await expect(figure.getByText('live, heap-only')).toBeVisible()
    await press('CREATE INDEX on qty')
    await press('UPDATE product 8')
    await expect(figure.locator('.stepper__caption')).toContainText('not a HOT update')
    await press('VACUUM')
    await expect(figure.getByText('line pointer 5')).toBeVisible()
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowLeft')
    await expect(figure.getByRole('radio', { name: '100 (default)' })).toBeChecked()
    await press('UPDATE product 7')
    await expect(figure.getByRole('region', { name: 'Page 1' })).toContainText('product 7')
  },
  'pg-tuple-width': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('ArrowRight')
    await expect(figure.locator('.readout__value', { hasText: '185' })).toBeVisible()
  },
  'pg-toast': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText(/must fetch all chunks/)).toBeVisible()
  },
  'pg-wal-checkpoint': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('UPDATE product 7')
    await press('COMMIT A')
    await press('UPDATE product 9')
    await press('Crash the server')
    // Going backwards, an unanswered radio group is entered at its last option.
    await focusByTab(page, figure.getByRole('radio').last())
    await page.keyboard.press('Space')
    await press('Lock in')
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(forward).toBeFocused()
    await expect(figure.getByRole('status')).toContainText('product 7 = 9, product 9 = 20')
  },
  'iceberg-commit': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'One writer' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Two writers race' })).toBeChecked()
    await press('A: Write manifest list')
    await press('A: Write metadata.json')
    await press('B: Write manifest list')
    await press('B: Write metadata.json')
    await press('B: Swap the pointer')
    await press('Skip')
    await press('A: Swap the pointer')
    await expect(figure.getByText('-- UPDATE 0: refused')).toBeVisible()
    await press('Kill writer A')
    await expect(figure.getByRole('region', { name: 'Writer A' })).toContainText('killed')
  },
  'iceberg-folder-listing': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Job: delete old files' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Query: count rows' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText('count(*) = 0')).toBeVisible()
  },
  'iceberg-tree-walk': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Follow the next name' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('40 files named by a-m0.avro')).toBeVisible()
  },
  'iceberg-pointer-swap': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Swap the pointer' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Finish the query' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Start a query' }))
    await page.keyboard.press('Enter')
    await expect(figure.locator('[data-token="query"]')).toContainText('snapshot 71, 2,440 files')
  },
  'iceberg-metadata-tables': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'orders.snapshots' }))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('cell', { name: '2026-12-05' })).toBeVisible()
  },
  'iceberg-cow-mor': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Copy-on-write' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Merge-on-read, Spark' })).toBeChecked()
    await press('Update orders 2 and 7')
    await press('Skip')
    await press('Read the table')
    await expect(figure.getByRole('status')).toContainText('Result: 6 files')
    await press('Compact data files')
    await expect(figure.getByText('data file is gone', { exact: true })).toHaveCount(2)
    await press('Clean up delete files')
    await expect(figure.getByText('data file is gone', { exact: true })).toHaveCount(0)
  },
  'iceberg-rewrite-or-record': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Copy-on-write' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('The commit writes 2 KB', { exact: false })).toBeVisible()
  },
  'iceberg-delete-kinds': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Position deletes' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('dv-1.puffin, format v3')).toBeVisible()
  },
  'iceberg-pruning': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: '5 Dec, user 42' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'One hour of 5 Dec' })).toBeChecked()
    await press('Partition by hours')
    await press('Rewrite 5 Dec')
    await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText('skipped by partition')).toHaveCount(2)
  },
  'iceberg-partition-transforms': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('cell', { name: '2026-12-05-21' })).toBeVisible()
  },
  'iceberg-hidden-filter': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('read, then filtered')).toBeVisible()
  },
  'iceberg-sorted-ranges': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'WRITE ORDERED BY user_id' }))
    await page.keyboard.press('Space')
    await expect(figure.getByText('must be opened')).toHaveCount(1)
  },
  'iceberg-snapshot-expiry': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('Append to west')
    await press('Overwrite east')
    await press('Load crashes')
    await press('Skip')
    await press('Expire snapshots')
    await expect(figure.getByRole('status')).toContainText('Result: ')
    await press('Read snapshot 1')
    await expect(figure.getByText('failed, the snapshot is gone')).toBeVisible()
  },
  'iceberg-storage-growth': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Expire snapshots daily' }))
    await page.keyboard.press('Space')
    await expect(figure.getByText('1.0 TB')).toBeVisible()
  },
  'iceberg-concurrent-commit': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Compact 5 Dec' }).first())
    await page.keyboard.press('ArrowUp')
    await expect(
      figure.getByRole('radio', { name: 'Append late rows to 5 Dec' }).first(),
    ).toBeChecked()
    for (const name of ['A', 'B']) {
      await press(`${name}: Read and write files`)
      await press(`${name}: Refresh and check`)
    }
    await press('B: Ask to commit')
    await press('A: Ask to commit')
    await expect(figure.getByText('-- 409 CommitFailedException')).toBeVisible()
    await press('Skip')
    await press('A: Retry: refresh, check')
    await press('A: Ask to commit')
    await expect(figure.getByText('-- 200 OK')).toBeVisible()
  },
  'iceberg-format-versions': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Export script, up to v1' }))
    await page.keyboard.press('Space')
    await expect(figure.getByText('can go up to v2', { exact: false })).toBeVisible()
  },
  'lakehouse-maintenance': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('Start a long query')
    await press('Compact')
    await press('Expire all but the latest')
    await expect(figure.getByText('file not found')).toBeVisible()
    await press('Stream for a day')
    await expect(figure.getByText('d2-1, 2 MB')).toBeVisible()
  },
  'lakehouse-table-health': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'File size' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('expire_snapshots', { exact: true })).toBeVisible()
  },
  'lakehouse-commit-budget': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'One order' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('18,000', { exact: true })).toBeVisible()
  },
  'pg-mvcc-snapshots': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Read Committed' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Repeatable Read' })).toBeChecked()
    await press('A: SELECT')
    await press('B: UPDATE')
    await press('B: COMMIT')
    await press('Skip')
    await press('A: SELECT')
    await expect(figure.getByRole('status')).toContainText('Result: qty = 10')
    await press('A: UPDATE')
    await expect(figure.getByRole('region', { name: 'Session A' })).toContainText('error 40001')
  },
  'pg-snapshot-judge': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }).first())
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('801 is in the running list')).toBeVisible()
  },
  'pg-vacuum-horizon': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('B: open a transaction')
    await press('UPDATE product 7')
    await press('VACUUM')
    await press('Skip')
    await press('Finish the vacuum')
    await expect(figure.getByRole('status')).toContainText('Result: 0 of 1')
    await press('B: end it')
    await press('VACUUM')
    await press('Finish the vacuum')
    await expect(figure.locator('.stepper__caption')).toContainText('removed 1 dead version')
  },
  'pg-vacuum-blockers': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('cell', { name: 'standby_2' })).toBeVisible()
  },
  'pg-autovacuum-trigger': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('ArrowRight')
    await expect(figure.locator('.readout__value', { hasText: '200 million' })).toBeVisible()
  },
  'pg-xid-wraparound': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('End')
    await expect(figure.locator('.state-word')).toContainText('invisible')
    await focusByTab(page, figure.getByRole('button', { name: 'Row is frozen' }))
    await page.keyboard.press('Space')
    await expect(figure.locator('.stepper__caption')).toContainText('at any age')
  },
  'pg-btree-lookup': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('INCLUDE (total)')
    await press('Forward')
    await press('Skip')
    await press('Forward', 4)
    await expect(figure.getByRole('status')).toContainText('Result: Index Only Scan')
    await expect(figure.locator('.stepper__caption')).toContainText('no heap page is read')
    await press('UPDATE the row on page 15')
    await press('Forward', 4)
    await expect(figure.getByRole('region', { name: 'Heap pages read' })).toContainText('page 15')
  },
  'pg-btree-height': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('81,968')).toBeVisible()
  },
  'pg-scan-choice': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('End')
    await expect(figure.getByText('Cheapest: Seq Scan')).toBeAttached()
  },
  'pg-index-order': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }).first())
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('reads 3 of 12 entries to find 3')).toBeVisible()
  },
  'pg-index-variants': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }).first())
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('blue mug → (40,2)')).toBeVisible()
  },
  'pg-brin-gin': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByText('2 rows are left')).toBeVisible()
  },
  'pg-plan-estimates': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('Bulk fix: refund 2 million')
    await press('Plan the query')
    await press('Skip')
    await press('Compare the costs')
    await press('Execute the plan')
    await expect(figure.locator('.stepper__caption')).toContainText('2,000,000 loops, 140 s')
    await press('ANALYZE orders')
    await press('Plan the query')
    await press('Compare the costs')
    await press('Execute the plan')
    await expect(figure.locator('.stepper__caption')).toContainText('11 s')
  },
  'pg-explain-loops': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowLeft')
    await expect(figure.locator('.readout__value', { hasText: '22 s' })).toHaveCount(2)
  },
  'pg-stats-target': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { checked: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('cell', { name: 'no' })).toHaveCount(0)
  },
  'pg-join-costs': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('End')
    await expect(figure.getByText('Cheapest: Hash Join')).toBeAttached()
    await focusByTab(page, figure.getByRole('button', { name: 'Orders already sorted' }))
    await page.keyboard.press('Space')
    await expect(figure.getByText('Cheapest: Merge Join')).toBeAttached()
  },
  'pg-work-mem': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('End')
    await expect(figure.getByText('Sort Method: quicksort')).toBeVisible()
  },
  'spark-job-dag': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 6)
    await press('Lose executor 2')
    await expect(figure.getByText('process gone')).toBeVisible()
    await press('Start a new executor')
    await press('Forward', 5)
    await press('Skip')
    await press('Forward', 6)
    await expect(figure.locator('.readout__value', { hasText: '14' })).toBeVisible()
  },
  'spark-catalyst-pushdown': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Mixed' }))
    await page.keyboard.press('ArrowRight')
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 3)
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '3 of 9' })).toBeVisible()
  },
  'spark-partition-sizing': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 2)
    await press('Skip')
    await press('Forward', 5)
    await expect(figure.locator('.readout__value', { hasText: '60 MB' })).toBeVisible()
    await expect(figure.locator('.stepper__caption')).toContainText('after 2 waves')
  },
  'spark-join-strategy': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'vip_customers, 8 MB' }))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 2)
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.stepper__caption')).toContainText('walks both sorted lists')
    await expect(figure.getByText(/Result: 4 rows/)).toBeVisible()
  },
  'spark-memory-spill': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Cache customers, 3 GB')
    await expect(figure.locator('.readout__value', { hasText: '592 MB' })).toBeVisible()
    await press('Skip')
    await press('Forward', 5)
    await expect(figure.getByText('merged').first()).toBeVisible()
  },
  'spark-small-files': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward')
    await press('Skip')
    await press('Forward', 2)
    await press('The job fails now')
    await expect(figure.locator('.stepper__caption')).toContainText('the table is empty')
    await press('Run it again')
    await press('Forward', 3)
    await expect(figure.locator('.stepper__caption')).toContainText('now has 3 days')
  },
  'spark-watermark': async (page, figure) => {
    const press = async (name: string | RegExp, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 6)
    await press(/35 min late/)
    await press('Run the batch now')
    await expect(figure.locator('.readout__value', { hasText: '12:11' })).toBeVisible()
    await expect(figure.getByText('dropped', { exact: false }).first()).toBeVisible()
  },
  'k8s-reconcile': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      const button = figure.getByRole('button', { name })
      await focusByTab(page, button)
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 6)
    await expect(figure.locator('.stepper__caption')).toContainText('Wanted 3, ready 3')
    await press('Lose node-2')
    await expect(figure.getByText(/Predict first/)).toBeVisible()
    await press('Skip')
    await press('Forward', 6)
    await expect(figure.getByText(/Result: After about 6 minutes/)).toBeVisible()
    await expect(figure.locator('.stepper__caption')).toContainText('Wanted 3, ready 3')
  },
  'k8s-create-pods': async (page, figure) => {
    for (const name of ['ReplicaSet controller', 'Scheduler', 'Kubelets', 'Kubelets report']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.stepper__caption')).toContainText('Wanted 3, ready 3')
  },
  'k8s-pod-owners': async (page, figure) => {
    for (const name of [
      'Delete psql-client',
      'Delete an orders-api pod',
      'Let the cluster react',
    ]) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.stepper__caption')).toContainText('3 wanted, 2 found')
  },
  'k8s-label-selector': async (page, figure) => {
    for (const name of ['Change a label', 'Let the cluster react']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.stepper__caption')).toContainText('releases b4x2k')
  },
  'k8s-git-drift': async (page, figure) => {
    for (const name of ['kubectl scale: one more', 'kubectl apply -f']) {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await expect(figure.locator('.stepper__caption')).toContainText('the earlier scaling is undone')
  },
  'k8s-requests-limits': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 5)
    await expect(figure.getByText('Pending: no node fits').first()).toBeVisible()
    await press('Lower the trino-worker request')
    await press('Forward', 2)
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText(/Result: notebook/)).toBeVisible()
  },
  // Its slider starts at the right end.
  'k8s-paper-full': async (page, figure) => {
    await focusByTab(page, figure.getByRole('slider'))
    await page.keyboard.press('Home')
    await expect(figure.getByText(/on paper they need only 16 GiB/)).toBeVisible()
  },
  'k8s-pod-debug': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('get pods')
    await press('Skip')
    await press('describe pod')
    await press('logs --previous')
    await expect(figure.getByText(/KeyError/)).toBeVisible()
    // The output is right under the commands, not below the player.
    const buttons = await figure.getByRole('button', { name: 'get events' }).boundingBox()
    const output = await figure.locator('.code-panel').boundingBox()
    if (!buttons || !output) throw new Error('commands or output not on screen')
    expect(output.y - (buttons.y + buttons.height)).toBeGreaterThanOrEqual(0)
    expect(output.y - (buttons.y + buttons.height)).toBeLessThan(40)
    await press('Add the missing setting')
    await expect(figure.locator('.stepper__caption')).toContainText('Solved')
  },
  'k8s-rolling-update': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('v2 fails its readiness probe')
    await press('Change the image to v2')
    await press('Skip')
    await press('Forward', 6)
    await expect(figure.locator('.stepper__caption')).toContainText('ProgressDeadlineExceeded')
    await press('kubectl rollout undo')
    await press('Forward', 4)
    await expect(figure.locator('.stepper__caption')).toContainText('all 4 pods run v1')
  },
  'k8s-network-policy': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await press('Apply postgres-from-airflow')
    await press('notebook to postgres')
    await expect(figure.getByText('stops here')).toBeVisible()
    await press('airflow-worker to postgres')
    await expect(figure.getByText('connected', { exact: false }).first()).toBeVisible()
  },
  'k8s-statefulset-volumes': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 6)
    await press('Delete the newest running pod')
    await press('Skip')
    await press('Forward', 3)
    await expect(figure.getByText('attached to node-3', { exact: true })).toBeVisible()
  },
  'k8s-cronjob-concurrency': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Allow' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Forbid' })).toBeChecked()
    await press('Forward')
    await press('Skip')
    await press('Forward', 3)
    await expect(figure.getByText(/started late at 03:40/)).toBeVisible()
    await press('Stop the CronJob controller')
    await expect(figure.getByText(/controller ✕ down/)).toBeVisible()
  },
  'gitops-reconcile-loop': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('selfHeal')
    await press('kubectl scale --replicas=5')
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText(/Result: 2, as Git says/)).toBeVisible()
    await press('kubectl delete deploy')
    await press('Forward')
    await expect(figure.locator('.stepper__caption')).toContainText('the Deployment is created')
  },
  'gitops-rollback': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('argocd app rollback 41')
    await expect(figure.locator('.stepper__caption')).toContainText('Refused')
    await press('Turn auto-sync off')
    await press('argocd app rollback 41')
    await expect(figure.locator('.stepper__caption')).toContainText('OutOfSync until Git is fixed')
    await press('git revert, then push')
    await press('Forward', 2)
    await expect(figure.locator('.stepper__caption')).toContainText('There is nothing to apply')
  },
  'argocd-sync-waves': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 5)
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText(/Result: wave 5/)).toBeVisible()
    await press('Unseal Vault')
    await press('Forward', 7)
    await expect(figure.getByText('6 of 6')).toBeVisible()
  },
  'ds-request-path': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 12)
    await press('Skip')
    await press('Forward', 8)
    await expect(figure.getByRole('row', { name: 'dashboard ✕ fails' })).toBeVisible()
    await press('Open Airflow')
    await press('Forward', 4)
    await expect(figure.getByRole('row', { name: 'Airflow UI ✓ works' })).toBeVisible()
  },
  'ds-cache-warmup': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: '6 GB', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: '24 GB' })).toBeChecked()
    await press('Forward', 4)
    await press('Skip')
    await press('Forward', 4)
    await expect(figure.getByRole('cell', { name: '4 of 4' })).toBeVisible()
  },
  'ds-replication-lag': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Async' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Sync (on)' })).toBeChecked()
    await press('Stop the replica')
    await press('Read from the replica')
    await expect(figure.locator('.stepper__caption')).toContainText('gets an error')
  },
  'ds-startup-order': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 5)
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText('not started', { exact: true }).first()).toBeVisible()
  },
  'ds-rpo-timeline': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward', 9)
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '16 h 4 min' })).toBeVisible()
  },
  'ds-access-path': async (page, figure) => {
    const press = async (name: string, times = 1) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      for (let i = 0; i < times; i++) await page.keyboard.press('Enter')
    }
    await press('Forward')
    await press('Skip')
    await press('Forward', 3)
    await expect(figure.getByText(/Result: Stopped by Ranger/)).toBeVisible()
    await press('Grant it in the Ranger UI')
    await press('Send it again')
    await press('Next check', 3)
    await expect(figure.locator('.stepper__caption')).toContainText('The statement runs')
  },
  'docker-stop-signals': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Shell form', exact: true }))
    await page.keyboard.press('ArrowLeft')
    await expect(figure.getByRole('radio', { name: 'Exec form' })).toBeChecked()
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'yes' })).toBeVisible()
    await expect(figure.locator('.code-panel .is-current')).toHaveCount(1)
  },
  'docker-multistage': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    for (let i = 0; i < 7; i++) await press('Forward')
    await press('Skip')
    for (let i = 0; i < 2; i++) await press('Forward')
    await expect(figure.getByText('login found').first()).toBeVisible()
  },
  'docker-storage-lifecycle': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Nothing mounted' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Named volume' })).toBeChecked()
    for (let i = 0; i < 3; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText(/Result: All of them/)).toBeVisible()
    await press('down -v')
    await expect(figure.getByText('gone', { exact: true })).toBeVisible()
  },
  'docker-network-reach': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: '5432:5432', exact: true }))
    await page.keyboard.press('ArrowRight')
    await press('Laptop')
    await press('Skip')
    for (let i = 0; i < 2; i++) await press('Forward')
    await expect(figure.getByText('no answer, then a timeout').first()).toBeVisible()
    await expect(figure.getByText(/Result: ufw drops it/)).toBeVisible()
  },
  'dbx-platform-planes': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    // A radio group takes one Tab stop (the checked radio); arrows move the choice.
    await focusByTab(page, figure.getByRole('radio', { name: 'Classic' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Serverless' })).toBeChecked()
    for (let i = 0; i < 2; i++) await press('Forward')
    await press('Skip')
    for (let i = 0; i < 2; i++) await press('Forward')
    await press('Lose worker 2')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '90 GB' })).toBeVisible()
  },
  'airflow-task-lifecycle': async (page, figure) => {
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Kill worker' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText(/no heartbeat/)).toBeVisible()
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, forward)
    await page.keyboard.press('Enter')
    await expect(figure.locator('.inspector').getByText('up_for_retry')).toBeVisible()
  },
  'airflow-data-intervals': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Backfill 1 to 4 Dec' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText('4 of 4 days')).toBeVisible()
  },
  'airflow-idempotent-rerun': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 5; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('2,000 rows for readers')).toBeVisible()
  },
  'airflow-trigger-rules': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await expect(figure.locator('.scene').getByText('upstream_failed').first()).toBeVisible()
  },
  'airflow-xcom-size': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Kill worker 2' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText(/s3:\/\/lake\/clicks/).first()).toBeVisible()
  },
  'airflow-sensor-slots': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText('1 of 12')).toBeVisible()
  },
  'airflow-pool-slots': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'A task of orders_load hangs' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await expect(figure.locator('.scene').getByText(/hangs/).first()).toBeVisible()
  },
  'delta-log-versions': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    for (let i = 0; i < 5; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '4,000' })).toBeVisible()
    await press('VACUUM 8 days later')
    await press('RESTORE to 1')
    await expect(figure.locator('.readout__value', { hasText: 'fails' })).toBeVisible()
  },
  'dbx-compute-chooser': async (page, figure) => {
    const forward = figure.getByRole('button', { name: 'Forward' })
    await focusByTab(page, forward)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'works, not ideal' })).toBeVisible()
  },
  'dbx-ingestion-patterns': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'Full batch reload' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Incremental batch' })).toBeChecked()
    for (let i = 0; i < 2; i++) await press('Forward')
    await press('Delete the checkpoint')
    await press('Run the job')
    await expect(figure.getByText('2 times')).toHaveCount(3)
  },
  'copy-into-ledger': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    for (let i = 0; i < 5; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.getByText('Result: It skips a.csv')).toBeVisible()
    await press('With force')
    await expect(figure.locator('.readout__value', { hasText: '600' })).toBeVisible()
  },
  'auto-loader-schema': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: 'addNewColumns' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'rescue' })).toBeChecked()
    for (let i = 0; i < 3; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.getByRole('region', { name: 'Table bronze.orders' })).toContainText(
      '_rescued_data',
    )
  },
  'dbx-connector-chooser': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'works, not ideal' })).toBeVisible()
  },
  'jdbc-parallel-read': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    await focusByTab(page, figure.getByRole('radio', { name: '1,000,000' }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: '100,000' })).toBeChecked()
    for (let i = 0; i < 2; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '93%' })).toBeVisible()
    await expect(figure.getByText('1 of 16 cores busy')).toBeVisible()
  },
  'dbx-nested-json': async (page, figure) => {
    const press = async (name: string) => {
      await focusByTab(page, figure.getByRole('button', { name, exact: true }))
      await page.keyboard.press('Enter')
    }
    for (let i = 0; i < 3; i++) await press('Forward')
    await press('Skip')
    await press('Forward')
    await expect(figure.locator('.readout__value', { hasText: '1 of 2' })).toBeVisible()
    await press('An order with a new field arrives')
    await focusByTab(page, figure.getByRole('radio', { name: 'from_json, a struct' }))
    await page.keyboard.press('ArrowRight')
    await press('coupon')
    await expect(figure.getByRole('region', { name: 'Result' })).toContainText('TET')
  },
  'medallion-cleaning': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: '3' })).toBeVisible()
  },
  'join-result-explorer': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: '3', exact: true }))
    await page.keyboard.press('Space')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward', exact: true }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: '3' })).toBeVisible()
  },
  'explode-arrays': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: '2 of 3' })).toBeVisible()
  },
  'dedupe-window': async (page, figure) => {
    const forward = figure.getByRole('button', { name: 'Forward', exact: true })
    await focusByTab(page, forward)
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('radio', { name: 'o1 09:00 new', exact: true }))
    await page.keyboard.press('ArrowDown')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, forward)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'paid' })).toBeVisible()
  },
  'spark-tuning-knobs': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: '4 GB', exact: true }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown')
    await expect(figure.getByRole('radio', { name: '44 GB', exact: true })).toBeChecked()
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Run the job', exact: true }))
    await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'sort-merge join' })).toBeVisible()
  },
  'gold-object-chooser': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'View', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(
      figure.getByRole('radio', { name: 'Materialized view', exact: true }),
    ).toBeChecked()
    await expect(figure.locator('.readout__value', { hasText: 'good fit' })).toBeVisible()
  },
  'expectations-flow': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: '0', exact: true }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown')
    await expect(figure.getByRole('radio', { name: '5', exact: true })).toBeChecked()
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward', exact: true }))
    for (let i = 0; i < 7; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'committed' })).toBeVisible()
  },
  'lakeflow-job-dag': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'clean', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'checks', exact: true })).toBeChecked()
    await focusByTab(page, figure.getByRole('button', { name: 'ingest fails' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText('upstream failed').first()).toBeVisible()
  },
  'job-params-timeouts': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'The query hangs' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('load failed: Timed Out')).toBeVisible()
  },
  'job-control-flow': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('attempt 1', { exact: true })).toBeVisible()
  },
  'job-repair-run': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Fix the cause' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByText(/The cause in load_fx is fixed/).first()).toBeVisible()
  },
  'job-trigger-runs': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 2; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText('run 2').first()).toBeVisible()
  },
  'job-trigger-timeline': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Daily at 06:00', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Hourly', exact: true })).toBeChecked()
    await expect(figure.locator('.readout__value', { hasText: '24' })).toBeVisible()
    await focusByTab(page, figure.getByRole('button', { name: 'Batch is late today' }))
    await page.keyboard.press('Space')
    await expect(figure.locator('.readout__value', { hasText: '20 min' })).toBeVisible()
  },
  'git-folder-flow': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: 'open' })).toBeVisible()
  },
  'bundle-targets': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Set --var', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('radio', { name: 'sandbox', exact: true }))
    await page.keyboard.press('Space')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    await page.keyboard.press('Enter')
    await expect(
      figure.getByRole('region', { name: 'Places, searched from the top' }),
    ).toContainText('wins')
  },
  'bundle-ci-pipeline': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Run in a fork' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Skip', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Runner: steps' })).toContainText('failed')
  },
  'job-run-history': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'One slow run', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(figure.getByRole('radio', { name: 'Slowly slower', exact: true })).toBeChecked()
    await expect(figure.locator('.readout__value', { hasText: 'steady trend' })).toBeVisible()
    await focusByTab(page, figure.getByRole('button', { name: 'Skip' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(figure.getByText(/times the usual input rows/).first()).toBeVisible()
  },
  'liquid-clustering': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'OPTIMIZE', exact: true }))
    await page.keyboard.press('Enter')
    await expect(figure.locator('.readout__value', { hasText: '1 of 4' })).toBeVisible()
  },
  'dbx-failure-triage': async (page, figure) => {
    await focusByTab(page, figure.getByRole('radio', { name: 'Cluster never starts', exact: true }))
    await page.keyboard.press('ArrowRight')
    await expect(
      figure.getByRole('radio', { name: 'ImportError after %pip', exact: true }),
    ).toBeChecked()
    await expect(figure.locator('.readout__value', { hasText: 'version conflict' })).toBeVisible()
  },
  'uc-hierarchy': async (page, figure) => {
    await focusByTab(
      page,
      figure.getByRole('radio', { name: 'main.sales.orders', exact: true }).last(),
    )
    await page.keyboard.press('Space')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Full name' })).toContainText('found')
  },
  'managed-vs-external': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'DROP TABLE', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('radio', { name: 'Deleted', exact: true }))
    await page.keyboard.press('Space')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Wait 4 days' }))
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Managed storage' })).toContainText('deleted')
  },
  'uc-grant-inheritance': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'GRANT', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('radio', { name: 'Allowed', exact: true }))
    await page.keyboard.press('Space')
    await focusByTab(page, figure.getByRole('button', { name: 'Lock in' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'table main.sales.orders' })).toContainText(
      'SELECT ok',
    )
  },
  'row-filter-mask': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Skip', exact: true }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Forward' }))
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Result for eu_analysts' })).toContainText(
      '***',
    )
  },
  'abac-tag-policies': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'Add catalog policy' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'Tag customers' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'main.crm' })).toContainText('***')
    await focusByTab(page, figure.getByRole('button', { name: 'Add schema policy' }))
    await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'main.crm' })).toContainText('query blocked')
  },
  'bundle-deploy-state': async (page, figure) => {
    await focusByTab(page, figure.getByRole('button', { name: 'bundle deploy', exact: true }))
    await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Jobs in the workspace' })).toContainText('101')
    await focusByTab(page, figure.getByRole('button', { name: 'Rename the job key' }))
    await page.keyboard.press('Enter')
    await focusByTab(page, figure.getByRole('button', { name: 'bundle deploy', exact: true }))
    await page.keyboard.press('Enter')
    await expect(figure.getByRole('region', { name: 'Jobs in the workspace' })).toContainText('102')
  },
  'model-normalize': async (page, figure) => {
    const press = buttonPress(page, figure)
    await press('Move Ana to Paris')
    await expect(figure.getByRole('status')).toContainText('Result: 2')
    await press('Repair all copies')
    await press('Split the table')
    await expect(figure.getByRole('region', { name: 'customers' })).toContainText('Paris')
  },
  'model-grain-fanout': async (page, figure) => {
    const press = buttonPress(page, figure)
    await press('Join payments too')
    await expect(figure.getByRole('status')).toContainText('Result: 250')
    await press('Pre-aggregate')
    await expect(figure.locator('.stepper__caption')).toContainText('nothing is copied')
  },
  'model-star-query': async (page, figure) => {
    const press = buttonPress(page, figure)
    for (let i = 0; i < 3; i++) await press('Load next line')
    await press('Run the report')
    await expect(figure.getByRole('status')).toContainText('Result: 100')
    await press('Add unknown member')
    await press('Run the report')
    await expect(figure.locator('.stepper__caption')).toContainText('125 of 125')
  },
  'model-scd2': async (page, figure) => {
    const press = buttonPress(page, figure)
    await press('Load a sale')
    await press('Customer moves')
    await press('Load a sale')
    await press('Run the report')
    await expect(figure.getByRole('status')).toContainText('Result: 100')
    await press('Add the constraint')
    await press('Insert an overlap')
    await expect(figure.locator('.stepper__caption')).toContainText('refused')
  },
  'model-fact-types': async (page, figure) => {
    const press = buttonPress(page, figure)
    await press('Place an order')
    await press('Pay')
    await press('Ship')
    await expect(figure.getByRole('status')).toContainText('Result: 1')
    await press('End the day')
    await press('Retry the daily job')
    await expect(figure.getByRole('region', { name: 'periodic: stock' })).toContainText('copy')
  },
  'model-late-arrivals': async (page, figure) => {
    const press = buttonPress(page, figure)
    for (let i = 0; i < 5; i++) await press('Load next record')
    await expect(figure.getByRole('status')).toContainText('Result: Lyon')
    await press('Rerun the sales load')
    await expect(figure.locator('.stepper__caption')).toContainText('skips every row')
  },
}

const ids = Object.keys(flows)

/** Every small Learn scene works the same way: do its first action, read what happened. */
async function miniFlow(page: Page, figure: Locator) {
  const caption = figure.locator('[data-mini-sim] [aria-live]')
  const before = await caption.textContent()
  await focusByTab(page, figure.locator('[data-mini-sim] button:enabled').first())
  await page.keyboard.press('Enter')
  await expect(caption).not.toHaveText(before ?? '')
}

/** Any other visual: work its first control and see that something changed. */
async function firstControlFlow(page: Page, figure: Locator) {
  const checked = figure.locator('input[type="radio"]:checked').first()
  const controls = figure.locator('input:enabled, button:enabled:not([aria-disabled="true"])')
  if ((await controls.count()) === 0) return // a worked example with nothing to operate
  const first = controls.first()
  const type = await first.evaluate((el) => (el as HTMLInputElement).type)
  const state = () =>
    figure.evaluate((el) =>
      [
        el.textContent,
        ...[...el.querySelectorAll('input')].map((i) => `${i.value} ${i.checked}`),
        ...[...el.querySelectorAll('[aria-pressed]')].map((b) => b.getAttribute('aria-pressed')),
      ].join('|'),
    )
  const before = await state()
  await focusByTab(page, type === 'radio' ? checked : first)
  await page.keyboard.press(
    type === 'radio' || type === 'range' ? 'ArrowRight' : type === 'checkbox' ? 'Space' : 'Enter',
  )
  await expect.poll(state).not.toBe(before)
}

// The whole gallery is too big for one page load in a test: visit it in groups.
const GROUP = 25
const groups = Array.from({ length: Math.ceil(visualIds.length / GROUP) }, (_, i) =>
  visualIds.slice(i * GROUP, (i + 1) * GROUP),
)

test('every keyboard flow belongs to a registered visual', () => {
  expect(ids.filter((id) => !(visualIds as readonly string[]).includes(id))).toEqual([])
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test.describe(`prefers-reduced-motion: ${motion}`, () => {
    test.use({ reducedMotion: motion })

    for (const id of visualIds) {
      test(`${id} works by keyboard`, async ({ page }) => {
        await page.goto(`${GALLERY}?only=${id}`)
        const figure = page.locator(`[data-visual="${id}"]`)
        await expect(figure).toBeVisible()
        await expect(figure).toHaveClass(motion === 'reduce' ? /viz--still/ : /^viz$/)
        if (motion === 'reduce') {
          const transitions = await figure.evaluate((root) =>
            [...root.querySelectorAll('*')]
              .map((el) => getComputedStyle(el).transitionDuration)
              .filter((d) => d.split(',').some((part) => parseFloat(part) > 0)),
          )
          expect(transitions).toEqual([])
        }
        const mini = (await figure.locator('[data-mini-sim]').count()) > 0
        const flow = flows[id] ?? (mini ? miniFlow : firstControlFlow)
        // Start at this visual, so the test does not tab through all the others first.
        await figure.evaluate((el: HTMLElement) => {
          el.tabIndex = -1
          el.focus()
        })
        await flow(page, figure)
      })
    }
  })
}

for (const theme of ['light', 'dark'] as const) {
  groups.forEach((group, i) => {
    test(`no serious axe issues in the gallery (${theme}, group ${i + 1})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(`${GALLERY}?only=${group.join(',')}`)
      for (const id of group) await expect(page.locator(`[data-visual="${id}"]`)).toBeVisible()
      const results = await new AxeBuilder({ page }).include('.viz').analyze()
      const serious = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      )
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    })
  })
}

test('the layout check reports a label placed over another', async ({ page }) => {
  await page.goto(`${GALLERY}?only=spark-shuffle`)
  const figure = page.locator('[data-visual="spark-shuffle"]')
  await figure.evaluate((root) => {
    const title = root.querySelector('.box__title')
    if (!title) throw new Error('no box title')
    const r = title.getBoundingClientRect()
    const clash = document.createElement('span')
    clash.textContent = 'clash'
    clash.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;font-size:16px`
    root.append(clash)
  })
  const report = await layoutReport(figure)
  expect(report.overlaps.some((o) => o.includes('clash'))).toBe(true)
})

for (const width of [360, 1024]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 800 } })

    // Every registered visual, not only those with a keyboard flow above.
    for (const id of visualIds) {
      test(`${id}: no overlapping labels, text at least 13 px, no sideways scroll`, async ({
        page,
      }, info) => {
        await page.goto(`${GALLERY}?only=${id}`)
        const figure = page.locator(`[data-visual="${id}"]`)
        await expect(figure).toBeVisible()
        // Check the first and the last step, where the most labels are on screen.
        const forward = figure.getByRole('button', { name: 'Forward' })
        for (const phase of ['start', 'end']) {
          if (phase === 'end' && (await forward.count())) {
            // Forward waits at a prediction; skip it to reach the last step.
            const skip = figure.getByRole('button', { name: 'Skip', exact: true })
            for (;;) {
              if (await forward.isEnabled()) await forward.click()
              else if (await skip.count()) await skip.click()
              else break
            }
          }
          const report = await layoutReport(figure)
          expect(report.overlaps, `${phase}: overlaps`).toEqual([])
          expect(report.smallText, `${phase}: small text`).toEqual([])
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
          expect(scrollWidth).toBeLessThanOrEqual(width)
          await figure.screenshot({ path: info.outputPath(`${id}-${width}-${phase}.png`) })
          await info.attach(`${id}-${width}-${phase}`, {
            path: info.outputPath(`${id}-${width}-${phase}.png`),
            contentType: 'image/png',
          })
        }
      })
    }
  })
}
