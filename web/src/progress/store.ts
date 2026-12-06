// A progress store over a pluggable place to keep one string. LocalProgress keeps it
// in localStorage; when storage is blocked it keeps it in memory for this tab.
import type { Catalog } from './catalog'
import type { AnswerEvent, ExamAttempt, ImportResult, Progress, StorageStatus } from './progress'
import {
  applyAnswer,
  applyExamAttempt,
  applyFinalAnswer,
  applyFinalFlag,
  applyFinalStart,
  applyFinalSubmit,
  applyLessonComplete,
  applyPosition,
  emptyState,
  mergeStates,
  parseState,
  type FinalScore,
  type NewFinal,
  type ProgressState,
} from './state'

export const STORAGE_KEY = 'dla.progress'
/** Where an unreadable value is moved so it is not lost outright. */
export const CORRUPT_KEY = 'dla.progress.unreadable'
/** Largest import file accepted, in characters. */
export const MAX_IMPORT = 2_000_000
const EXPORT_KIND = 'data-learning-app/progress'

export interface Persistence {
  read(): string | null
  write(value: string): void
  /** Keep an unreadable value aside; failure is fine. */
  quarantine(value: string): void
  /** Called with the new raw value when another tab changes it. */
  watch?(onChange: (value: string | null) => void): void
}

/** localStorage, or undefined when the browser blocks it (private modes, policies). */
export function localStoragePersistence(): Persistence | undefined {
  let storage: Storage
  try {
    storage = window.localStorage
    const probe = `${STORAGE_KEY}.probe`
    storage.setItem(probe, '1')
    storage.removeItem(probe)
  } catch {
    return undefined
  }
  return {
    read: () => storage.getItem(STORAGE_KEY),
    write: (value) => storage.setItem(STORAGE_KEY, value),
    quarantine: (value) => {
      try {
        storage.setItem(CORRUPT_KEY, value)
      } catch {
        // Nothing more to do: the value is dropped.
      }
    },
    watch: (onChange) =>
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) onChange(e.newValue)
      }),
  }
}

/** The progress export file: what the learner saves and imports elsewhere. */
export function exportDocument(state: ProgressState, at: Date): string {
  return JSON.stringify(
    { kind: EXPORT_KIND, exportedAt: at.toISOString(), progress: state },
    null,
    2,
  )
}

export function parseExport(
  json: string,
): { ok: true; state: ProgressState } | { ok: false; error: string } {
  if (json.length > MAX_IMPORT) return { ok: false, error: 'The file is too large.' }
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' }
  }
  const doc = data as { kind?: unknown; progress?: unknown } | null
  if (!doc || typeof doc !== 'object' || doc.kind !== EXPORT_KIND) {
    return { ok: false, error: 'The file is not a progress export from this app.' }
  }
  const state = parseState(doc.progress)
  if (!state) return { ok: false, error: 'The file’s progress data is not valid.' }
  return { ok: true, state }
}

function decode(raw: string): ProgressState | undefined {
  try {
    return parseState(JSON.parse(raw))
  } catch {
    return undefined
  }
}

export class ProgressStore implements Progress {
  private state: ProgressState
  private status: StorageStatus
  private readonly listeners = new Set<() => void>()
  private readonly catalog: Catalog
  private readonly persistence: Persistence | undefined
  private readonly now: () => Date

  constructor(
    catalog: Catalog,
    persistence: Persistence | undefined,
    now: () => Date = () => new Date(),
  ) {
    this.catalog = catalog
    this.persistence = persistence
    this.now = now
    this.status = persistence ? 'ok' : 'unavailable'
    this.state = emptyState()
    if (!persistence) return
    persistence.watch?.((value) => {
      const next = value === null ? emptyState() : decode(value)
      if (next) this.replace(next, false)
    })
    let raw: string | null
    try {
      raw = persistence.read()
    } catch {
      this.status = 'unavailable'
      return
    }
    if (raw === null) return
    const parsed = decode(raw)
    if (parsed) this.state = parsed
    else {
      persistence.quarantine(raw)
      this.status = 'reset'
      this.save()
    }
  }

  getState = (): ProgressState => this.state
  getStatus = (): StorageStatus => this.status

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  recordAnswer(event: AnswerEvent): void {
    this.replace(applyAnswer(this.state, event, this.catalog))
  }

  recordPosition(lessonId: string, step: number, steps: number): void {
    this.replace(applyPosition(this.state, lessonId, step, steps, this.now()))
  }

  recordLessonComplete(lessonId: string): void {
    this.replace(applyLessonComplete(this.state, lessonId, this.now()))
  }

  recordExamAttempt(attempt: ExamAttempt): void {
    this.replace(applyExamAttempt(this.state, attempt))
  }

  startFinal(attempt: NewFinal): void {
    this.replace(applyFinalStart(this.state, attempt, this.now()))
  }

  answerFinal(attemptId: string, questionId: string, answer: readonly number[]): void {
    this.replace(applyFinalAnswer(this.state, attemptId, questionId, answer, this.now()))
  }

  flagFinal(attemptId: string, questionId: string, flagged: boolean): void {
    this.replace(applyFinalFlag(this.state, attemptId, questionId, flagged, this.now()))
  }

  submitFinal(attemptId: string, score: FinalScore): void {
    this.replace(applyFinalSubmit(this.state, attemptId, score, this.now()))
  }

  exportData(): string {
    return exportDocument(this.state, this.now())
  }

  importData(json: string): ImportResult {
    const parsed = parseExport(json)
    if (!parsed.ok) return parsed
    this.replace(mergeStates(this.state, parsed.state))
    return { ok: true }
  }

  private replace(next: ProgressState, persist = true): void {
    if (next === this.state) return
    this.state = next
    if (persist) this.save()
    for (const l of this.listeners) l()
  }

  private save(): void {
    if (!this.persistence || this.status === 'unavailable') return
    try {
      this.persistence.write(JSON.stringify(this.state))
    } catch {
      // Quota exceeded or storage revoked: keep going in memory.
      this.status = 'unavailable'
    }
  }
}

/** The store the app uses: localStorage when it works, memory otherwise. */
export function createLocalProgress(catalog: Catalog): ProgressStore {
  return new ProgressStore(catalog, localStoragePersistence())
}
