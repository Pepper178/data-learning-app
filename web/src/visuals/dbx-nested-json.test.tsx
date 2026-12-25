import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import DbxNestedJson, {
  ExplodeRepeats,
  IngestPicker,
  JsonPathWalk,
  SchemaFit,
} from './dbx-nested-json'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import {
  code,
  evaluate,
  linesOf,
  MACHINE,
  opened,
  PATHS,
  type Form,
  type NestedEvent,
} from './models/dbx-nested-json'
import { RAW_LINES } from './models/dbx-nested-views'

const after = (...events: NestedEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const FORMS: readonly Form[] = ['string', 'struct', 'variant']
const outer: NestedEvent = { type: 'explode', outer: true }
const plain: NestedEvent = { type: 'explode', outer: false }

describe('dbx-nested-json model', () => {
  test('names ignore case except on VARIANT, and [*] is for strings', () => {
    const o = opened(after())
    const read = (form: Form, path: (typeof PATHS)[number]) => evaluate(o, form, path)
    expect(read('string', 'Customer.City')).toMatchObject({ value: 'Hue', type: 'STRING' })
    expect(read('struct', 'Customer.City')).toMatchObject({ value: 'Hue' })
    expect(read('variant', 'Customer.City')).toEqual({ value: null })
    expect(read('string', 'items[*].sku')).toMatchObject({ value: '["A1","B4"]' })
    for (const form of ['struct', 'variant'] as const)
      expect(read(form, 'items[*].sku')).toHaveProperty('error')
  })

  test('a new field survives in the string and the VARIANT, not in the struct', () => {
    const o = opened(after({ type: 'arrive' }))
    expect(evaluate(o, 'string', 'coupon')).toMatchObject({ value: 'TET' })
    expect(evaluate(o, 'variant', 'coupon')).toMatchObject({ value: 'TET' })
    expect(evaluate(o, 'struct', 'coupon')).toHaveProperty('error')
  })

  test('explode_outer loses no order; explode loses only empty arrays', () => {
    for (const form of ['struct', 'variant'] as const)
      for (const late of [[], [{ type: 'arrive' }]] as const) {
        const start = [{ type: 'parse', form }, ...late] as NestedEvent[]
        const kept = (e: NestedEvent) => [
          ...new Set(linesOf(after(...start, e)).map((l) => l.order)),
        ]
        expect(kept(outer)).toEqual(after(...start).orders.map((o) => o.id))
        expect(kept(plain)).not.toContain(2)
        expect(kept(plain)).toHaveLength(kept(outer).length - 1)
      }
    expect(linesOf(after(plain))).toEqual([])
  })

  test('code fits a phone in every form', () => {
    for (const form of FORMS)
      for (const e of [
        plain,
        outer,
        ...PATHS.slice(0, 4).map((path) => ({ type: 'read', path }) as const),
      ]) {
        const parse = form === 'string' ? [] : [{ type: 'parse', form } as const]
        for (const line of code(after(...parse, e))) expect(line.length).toBeLessThanOrEqual(34)
      }
    for (const line of RAW_LINES) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('Forward asks once and ends by reading the new field', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s).toMatchObject({ form: 'variant', read: 'coupon' })
  })
})

describe('dbx-nested-json visual', () => {
  test('open the string, explode the items, meet a new field', async () => {
    const user = userEvent.setup()
    const { container } = render(<DbxNestedJson />)
    expect(screen.getByText(/one text of \d+ characters/)).toBeInTheDocument()
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    expect(
      place('Order 1 as a struct').getByText('qty', {
        exact: false,
        selector: '[data-token="items[0].qty"] > span',
      }),
    ).toBeInTheDocument()
    await user.click(radio('3 rows'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You said: 3 rows. Result: 2 rows')
    expect(readout('orders still there')).toBe('1 of 2')
    await user.click(button('explode_outer'))
    expect(readout('orders still there')).toBe('2 of 2')
    await user.click(button('An order with a new field arrives'))
    expect(screen.getByText('not in the schema, dropped')).toBeInTheDocument()
    await user.click(button('coupon'))
    expect(place('Result').getByText('error')).toBeInTheDocument()
    await user.click(radio('parse_json, a VARIANT'))
    await user.click(button('coupon'))
    expect(place('Result').getByText('VARIANT')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('brackets match case exactly', async () => {
    const user = userEvent.setup()
    const { container } = render(<JsonPathWalk />)
    expect(screen.getByText('Hue')).toBeInTheDocument()
    await user.click(radio("raw:['total']"))
    expect(screen.getByText('NULL')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('from_json loses what the schema does not expect', async () => {
    const user = userEvent.setup()
    const { container } = render(<SchemaFit />)
    expect(screen.getByText('field lost')).toBeInTheDocument()
    await user.click(radio('has a wrong type'))
    expect(screen.getByText('id NULL, city Hue')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the total repeats on every row', async () => {
    const { container } = render(<ExplodeRepeats />)
    expect(screen.getByText('120')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } })
    expect(screen.getByText('no row')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('each source leads to one method', async () => {
    const user = userEvent.setup()
    const { container } = render(<IngestPicker />)
    await user.click(radio('Postgres, two lookups a week'))
    expect(screen.getByRole('columnheader', { name: 'Lakehouse Federation' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
