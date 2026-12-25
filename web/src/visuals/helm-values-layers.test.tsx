import { fireEvent, render as show, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, radio } from './dbx-test-kit'
import {
  HelmGateCatches,
  HelmMergeRules,
  HelmRenamedKey,
  HelmRenderHoles,
  HelmValuesRef,
} from './helm-values-layers'
import {
  CHART,
  gates,
  LAYERS,
  logLevel,
  lookUp,
  merge,
  NEW_KEY,
  OLD_KEY,
  render,
  TEMPLATE,
  yaml,
} from './models/helm-views'

describe('helm small models', () => {
  // The same results as `helm template` v3.22.1 prints for these values.
  test('maps merge, lists are replaced, null deletes', () => {
    expect(merge(CHART, LAYERS.map.values)).toEqual({
      labels: { team: 'geo', tier: 'api', env: 'staging' },
      args: ['--port=8080', '--metrics'],
    })
    expect(merge(CHART, LAYERS.list.values)['args']).toEqual(['--debug'])
    expect(merge(CHART, LAYERS.null.values)['labels']).toEqual({ team: 'geo' })
    expect(yaml(CHART)[0]).toBe('labels: {team: geo, tier: api}')
  })

  test('no hole is left, and lines fit', () => {
    const out = render({ replicas: 2, tag: '2.3.0' })
    expect(out).toContain('  replicas: 2')
    expect(out).toContain('  image: geo-api:2.3.0')
    for (const line of [...TEMPLATE, ...out]) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('exactly one gate stops each mistake', () => {
    for (const m of ['brace', 'type', 'value'] as const)
      expect(gates(m).filter((g) => g.result === 'stops it')).toHaveLength(1)
  })

  test('only the key the chart version reads counts', () => {
    expect([logLevel(2, OLD_KEY), logLevel(3, OLD_KEY)]).toEqual(['warn', 'info'])
    expect([logLevel(2, NEW_KEY), logLevel(3, NEW_KEY)]).toEqual(['info', 'warn'])
  })

  test('$values starts at the root, other paths in the chart folder', () => {
    expect(lookUp('$values/values/dev/airflow.yaml').found).toBe(true)
    expect(lookUp('values/dev/airflow.yaml')).toEqual({
      path: '.charts/airflow/values/dev/airflow.yaml',
      found: false,
    })
    expect(lookUp('values.yaml').found).toBe(true)
  })
})

describe('helm small views', () => {
  test('helm-render-holes', async () => {
    const { container } = show(<HelmRenderHoles />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } })
    expect(screen.getByText('replicas: 5')).toBeVisible()
    fireEvent.click(radio('2.4.0'))
    expect(screen.getByText('image: geo-api:2.4.0')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('helm-merge-rules', async () => {
    const { container } = show(<HelmMergeRules />)
    fireEvent.click(radio('a list'))
    expect(place('Result').getByText('args: [--debug]')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('helm-gate-catches', async () => {
    const { container } = show(<HelmGateCatches />)
    fireEvent.click(radio('A brace is missing'))
    expect(screen.getAllByText('not reached')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('helm-renamed-key', async () => {
    const { container } = show(<HelmRenamedKey />)
    fireEvent.click(radio('version 3.0.0'))
    expect(screen.getByText('the default')).toBeVisible()
    fireEvent.click(button('Use the new key'))
    expect(screen.getByText('your value')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('helm-values-ref', async () => {
    const { container } = show(<HelmValuesRef />)
    fireEvent.click(radio('values/dev/airflow.yaml'))
    expect(screen.getByText('no such file')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })
})
