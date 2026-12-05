import { loadComponentContent } from 'virtual:content'

import type { ComponentBundle } from './content-types'

// One cached promise per component, so React's use() sees a stable promise.
const cache = new Map<string, Promise<ComponentBundle>>()

export function componentBundle(componentId: string): Promise<ComponentBundle> | undefined {
  const load = loadComponentContent[componentId]
  if (!load) return undefined
  let promise = cache.get(componentId)
  if (!promise) {
    promise = load().then((m) => m.default)
    cache.set(componentId, promise)
  }
  return promise
}
