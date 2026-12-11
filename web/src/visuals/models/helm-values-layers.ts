// How Helm merges values for the orders-api chart: chart defaults, then each values file in
// order (later files win), with maps merged key by key and lists replaced whole. A key the
// chart's templates never read (such as a typo) is kept in the values but changes nothing.
export type DevEdit = 'tag' | 'typo' | 'list'

export interface Settings {
  edit: DevEdit
  reversed: boolean
}

export interface Rendered {
  tag: string
  memory: string
  env: string[]
}

export interface Layer {
  name: string
  rendered: Rendered
  why: string
  line: number
}

const CHART: Rendered = { tag: '1.0.0', memory: '256Mi', env: ['LOG_LEVEL=info', 'REGION=eu'] }

export function code(s: Settings): string[] {
  const file = (f: string) => `    - $values/values/${f}/orders-api.yaml`
  const devKey = s.edit === 'typo' ? '  tags: 9f3c2e1      # typo' : '  tag: 9f3c2e1'
  const lines = [
    'helm:',
    '  valueFiles:',
    ...(s.reversed ? [file('dev'), file('base')] : [file('base'), file('dev')]),
    '# values/dev/orders-api.yaml',
    'image:',
    devKey,
    'resources: {requests: {memory: 1Gi}}',
  ]
  if (s.edit === 'list') lines.push('env: [{name: LOG_LEVEL, value: debug}]')
  return lines
}

export function layers(s: Settings): Layer[] {
  const baseLine = s.reversed ? 3 : 2
  const devLine = s.reversed ? 2 : 3
  const chart: Layer = {
    name: 'chart values.yaml',
    rendered: CHART,
    why: 'The chart’s own defaults come first',
    line: 0,
  }
  const applyBase = (r: Rendered): Rendered => ({ ...r, memory: '512Mi' })
  const applyDev = (r: Rendered): Rendered => ({
    tag: s.edit === 'typo' ? r.tag : '9f3c2e1',
    memory: '1Gi',
    env: s.edit === 'list' ? ['LOG_LEVEL=debug'] : r.env,
  })
  const devWhy =
    s.edit === 'typo'
      ? 'image.tags is not a key the templates read, so the tag stays at the chart default'
      : s.edit === 'list'
        ? 'Lists are replaced, not merged: env now has only LOG_LEVEL, and REGION is gone'
        : 'Maps merge key by key: only image.tag and the memory request change'
  if (!s.reversed) {
    const base = applyBase(CHART)
    const dev = applyDev(base)
    return [
      chart,
      {
        name: 'values/base',
        rendered: base,
        why: 'base sets the memory request to 512Mi',
        line: baseLine,
      },
      {
        name: 'values/dev',
        rendered: dev,
        why: `dev is listed last, so it wins. ${devWhy}`,
        line: devLine,
      },
      {
        name: 'rendered Deployment',
        rendered: dev,
        why: 'helm template writes these values into the manifest Argo CD applies',
        line: s.edit === 'list' ? 8 : 6,
      },
    ]
  }
  const dev = applyDev(CHART)
  const base = applyBase(dev)
  return [
    chart,
    { name: 'values/dev', rendered: dev, why: `dev is listed first now. ${devWhy}`, line: devLine },
    {
      name: 'values/base',
      rendered: base,
      why: 'base is listed last, so its 512Mi overwrites dev’s 1Gi',
      line: baseLine,
    },
    {
      name: 'rendered Deployment',
      rendered: base,
      why: 'helm template writes these values into the manifest Argo CD applies',
      line: 7,
    },
  ]
}
