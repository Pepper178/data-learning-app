import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import {
  DsComposeNames,
  DsHairpin,
  DsSearchList,
  DsServiceEndpoints,
  DsStripPrefix,
} from './ds-name-resolution'
import { ASKERS, ENDPOINTS, lookups, NAMES, type EndpointEvent } from './models/ds-naming-views'
import { registry } from './registry'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-service-endpoints', DsServiceEndpoints],
    ['ds-search-list', DsSearchList],
    ['ds-compose-names', DsComposeNames],
    ['ds-strip-prefix', DsStripPrefix],
    ['ds-hairpin', DsHairpin],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a noted pod address works only until the pod is replaced', () => {
    const events: EndpointEvent[] = [{ type: 'restart' }, { type: 'name' }, { type: 'ip' }]
    for (const s of reachable(ENDPOINTS, events)) expect(s.noted).toBe(s.pod === 0)
    render(<DsServiceEndpoints />)
    click('Replace the pod')
    click('Call 10.42.0.12')
    expect(region('Nobody at this address').getByText('failed')).toBeInTheDocument()
    click('Call silo.storage')
    expect(region('Silo pod').getByText('arrived')).toBeInTheDocument()
  })

  test('only the dot at the end skips the search list', () => {
    const counts = Object.values(NAMES).map((n) => lookups(n.name).length)
    expect(counts).toEqual([2, 4, 1, 4])
    for (const n of Object.values(NAMES)) expect(lookups(n.name).at(-1)?.found).toBe(true)
    render(<DsSearchList />)
    pick('full name, with a dot')
    expect(screen.getByText(/1 lookup\./)).toBeInTheDocument()
  })

  test('Compose names are known inside the project only', () => {
    expect(Object.values(ASKERS).map((a) => a.found)).toEqual([true, false, false])
    for (const a of Object.values(ASKERS))
      for (const line of a.lines) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('without the strip the app gets a path it does not know', () => {
    render(<DsStripPrefix />)
    pick('Metabase, strip forgotten')
    expect(region('App').getByText('unknown path')).toBeInTheDocument()
  })

  test('the rewrite changes the answer for the pod only', () => {
    render(<DsHairpin />)
    click('The pod calls')
    expect(region('Router, public side').getByText('timed out')).toBeInTheDocument()
    click('Add the rewrite')
    click('The pod calls')
    expect(region('Traefik').getByText('request of the pod')).toBeInTheDocument()
    expect(screen.getByText('203.0.113.10 for the laptop')).toBeInTheDocument()
  })
})
