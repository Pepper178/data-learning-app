import { afterEach, describe, expect, test, vi } from 'vitest'

import { answer, catalog, L1, L1_QS } from './fixtures.test-helpers'
import { emptyState } from './state'
import {
  CORRUPT_KEY,
  createLocalProgress,
  localStoragePersistence,
  MAX_IMPORT,
  ProgressStore,
  STORAGE_KEY,
  type Persistence,
} from './store'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('LocalProgress in localStorage', () => {
  test('saves every change and reads it back', () => {
    const a = createLocalProgress(catalog)
    expect(a.getStatus()).toBe('ok')
    a.recordAnswer(answer(L1_QS[0], true))
    a.recordPosition(L1, 3, 9)
    const b = createLocalProgress(catalog)
    expect(b.getState().questions[L1_QS[0]]?.correct).toBe(true)
    expect(b.getState().lessons[L1]).toMatchObject({ step: 3, steps: 9 })
  })

  test.each([
    ['not JSON', '{oops'],
    ['the wrong shape', JSON.stringify({ version: 1, questions: 'x' })],
    ['an unknown field', JSON.stringify({ ...emptyState(), extra: true })],
    ['a future version', JSON.stringify({ ...emptyState(), version: 99 })],
    [
      'a bad date',
      JSON.stringify({ ...emptyState(), lessons: { [L1]: { step: 0, steps: 1, updatedAt: 'x' } } }),
    ],
  ])('a stored value with %s resets cleanly and is kept aside', (_, raw) => {
    localStorage.setItem(STORAGE_KEY, raw)
    const store = createLocalProgress(catalog)
    expect(store.getStatus()).toBe('reset')
    expect(store.getState()).toEqual(emptyState())
    expect(localStorage.getItem(CORRUPT_KEY)).toBe(raw)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '')).toEqual(emptyState())
    store.recordAnswer(answer(L1_QS[0], true))
    expect(store.getState().xp).toBe(10)
  })

  test('when storage is blocked the store works in memory', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(localStoragePersistence()).toBeUndefined()
    const store = createLocalProgress(catalog)
    expect(store.getStatus()).toBe('unavailable')
    store.recordAnswer(answer(L1_QS[0], true))
    expect(store.getState().xp).toBe(10)
  })

  test('when writing starts failing (quota) the store keeps going in memory', () => {
    const store = createLocalProgress(catalog)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => store.recordAnswer(answer(L1_QS[0], true))).not.toThrow()
    expect(store.getStatus()).toBe('unavailable')
    expect(store.getState().xp).toBe(10)
  })

  test('a change in another tab is picked up', () => {
    const store = createLocalProgress(catalog)
    const other = createLocalProgress(catalog)
    other.recordAnswer(answer(L1_QS[1], true))
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: STORAGE_KEY,
        newValue: localStorage.getItem(STORAGE_KEY),
      }),
    )
    expect(store.getState().xp).toBe(10)
  })
})

describe('ProgressStore', () => {
  test('notifies listeners and keeps the same state object until something changes', () => {
    const store = new ProgressStore(catalog, undefined)
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    const before = store.getState()
    expect(store.getState()).toBe(before)
    store.recordLessonComplete(L1)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getState()).not.toBe(before)
    unsubscribe()
    store.recordPosition(L1, 1, 5)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test('a read error from storage counts as unavailable', () => {
    const broken: Persistence = {
      read: () => {
        throw new Error('denied')
      },
      write: () => {},
      quarantine: () => {},
    }
    const store = new ProgressStore(catalog, broken)
    expect(store.getStatus()).toBe('unavailable')
  })

  test('export then import into another browser merges the progress', () => {
    const a = new ProgressStore(catalog, undefined)
    a.recordAnswer(answer(L1_QS[0], true))
    const b = new ProgressStore(catalog, undefined)
    b.recordAnswer(answer(L1_QS[1], false))
    expect(b.importData(a.exportData())).toEqual({ ok: true })
    expect(Object.keys(b.getState().questions).sort()).toEqual([L1_QS[0], L1_QS[1]].sort())
  })

  test.each([
    ['not JSON', 'nope', 'not valid JSON'],
    ['another kind of file', JSON.stringify({ hello: 1 }), 'not a progress export'],
    [
      'invalid progress',
      JSON.stringify({ kind: 'data-learning-app/progress', progress: { version: 1 } }),
      'not valid',
    ],
    ['a huge file', 'x'.repeat(MAX_IMPORT + 1), 'too large'],
  ])('import rejects %s without changing anything', (_, text, message) => {
    const store = new ProgressStore(catalog, undefined)
    const before = store.getState()
    const result = store.importData(text)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(message)
    expect(store.getState()).toBe(before)
  })
})
