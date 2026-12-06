// Progress for a signed-in learner, saved on the server (task 07). It applies the same
// rules as LocalProgress at once, so the screen never waits for the network, and sends
// the changes in order through an outbox:
//   - each checked answer goes to POST /api/answers (the server applies the rules with
//     its own clock),
//   - lesson positions, milestones, scheduled reviews and exam attempts go to
//     PUT /api/progress as partial documents (later write wins per record).
// When the outbox is empty the server's document replaces the local copy.
// The outbox survives reloads (best effort, in localStorage, per account) and
// retries with backoff while offline.
import type { ApiClient } from '../auth/api'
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
import { exportDocument, parseExport } from './store'

export const OUTBOX_PREFIX = 'dla.outbox.'
const MAX_OUTBOX = 500
const MAX_BACKOFF_MS = 60_000

interface PartialDoc {
  version: 1
  lessons?: ProgressState['lessons']
  review?: ProgressState['review']
  exams?: ProgressState['exams']
  questions?: ProgressState['questions']
  days?: ProgressState['days']
  xp?: number
  finals?: ProgressState['finals']
}

export type OutboxOp =
  | {
      kind: 'answer'
      body: {
        questionId: string
        source: AnswerEvent['source']
        answer: number[]
        correct: boolean
        tzOffsetMinutes: number
      }
    }
  | { kind: 'put'; doc: PartialDoc }

export type SyncStatus = 'loading' | 'saving' | 'saved' | 'offline'

/** Records of `next` that are new or different from `prev`, except `skip`. */
function changed<T>(prev: Record<string, T>, next: Record<string, T>, skip?: string) {
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(next)) if (k !== skip && prev[k] !== v) out[k] = v
  return out
}

const isEmpty = (r: object) => Object.keys(r).length === 0

/** The server sends absent milestones as null; the browser schema leaves them out. */
export function fromServer(data: unknown): ProgressState | undefined {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip)
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => x !== null)
          .map(([k, x]) => [k, strip(x)]),
      )
    }
    return v
  }
  return parseState(strip(data))
}

function mergePut(a: PartialDoc, b: PartialDoc): PartialDoc {
  return {
    version: 1,
    lessons: { ...a.lessons, ...b.lessons },
    review: { ...a.review, ...b.review },
    exams: [...(a.exams ?? []), ...(b.exams ?? [])],
    questions: { ...a.questions, ...b.questions },
    days: [...new Set([...(a.days ?? []), ...(b.days ?? [])])],
    xp: Math.max(a.xp ?? 0, b.xp ?? 0),
    // Each entry is the whole attempt as last saved here, so the later one is complete.
    finals: { ...a.finals, ...b.finals },
  }
}

export interface RemoteOptions {
  storage?: Storage | undefined
  now?: () => Date
  /** Milliseconds before the first retry; doubles up to a minute. */
  retryMs?: number
}

export class RemoteProgress implements Progress {
  private state: ProgressState = emptyState()
  private outbox: OutboxOp[] = []
  private readonly listeners = new Set<() => void>()
  private readonly catalog: Catalog
  private readonly api: ApiClient
  private readonly key: string
  private readonly storage: Storage | undefined
  private readonly now: () => Date
  private readonly retryMs: number
  /** Bumped on every local change, so a stale server copy never overwrites it. */
  private revision = 0
  private pumping = false
  private started = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private backoff: number
  private sync: SyncStatus = 'loading'

  constructor(catalog: Catalog, api: ApiClient, owner: string, options: RemoteOptions = {}) {
    this.catalog = catalog
    this.api = api
    this.key = OUTBOX_PREFIX + owner
    this.storage = options.storage
    this.now = options.now ?? (() => new Date())
    this.retryMs = options.retryMs ?? 1000
    this.backoff = this.retryMs
  }

  /** Begin syncing: resend what an earlier visit left, then load the server copy. */
  start(): void {
    if (this.started) return
    this.started = true
    if (this.outbox.length === 0) this.outbox = this.loadOutbox()
    window.addEventListener('online', this.onOnline)
    void this.pump()
  }

  /** Stop syncing (sign-out); unsent changes stay in the outbox for next time. */
  stop(): void {
    this.started = false
    window.removeEventListener('online', this.onOnline)
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /** Forget unsent changes (the account was deleted). */
  discardOutbox(): void {
    this.outbox = []
    try {
      this.storage?.removeItem(this.key)
    } catch {
      // Nothing more to do.
    }
  }

  getState = (): ProgressState => this.state
  getStatus = (): StorageStatus => 'ok'
  getSyncStatus = (): SyncStatus => this.sync

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  recordAnswer(event: AnswerEvent): void {
    const prev = this.state
    const next = applyAnswer(prev, event, this.catalog)
    if (next === prev) return
    this.change(next)
    const at = new Date(event.at)
    this.enqueue({
      kind: 'answer',
      body: {
        questionId: event.questionId,
        source: event.source,
        answer: event.answer.slice(0, 10),
        correct: event.correct,
        tzOffsetMinutes: -at.getTimezoneOffset(),
      },
    })
    // Milestones and mastery reviews the rules derived from this answer, which the
    // server does not derive itself (it does not know the lesson's questions).
    const lessons = changed(prev.lessons, next.lessons)
    // The server schedules the answered question itself after a wrong answer or a
    // review; a correct lesson answer can only seed a mastery review, which it cannot.
    const serverOwned = !event.correct || event.source === 'review'
    const review = changed(prev.review, next.review, serverOwned ? event.questionId : undefined)
    if (!isEmpty(lessons) || !isEmpty(review)) {
      this.enqueue({ kind: 'put', doc: { version: 1, lessons, review } })
    }
  }

  recordPosition(lessonId: string, step: number, steps: number): void {
    this.changeLessons(applyPosition(this.state, lessonId, step, steps, this.now()))
  }

  recordLessonComplete(lessonId: string): void {
    this.changeLessons(applyLessonComplete(this.state, lessonId, this.now()))
  }

  recordExamAttempt(attempt: ExamAttempt): void {
    this.change(applyExamAttempt(this.state, attempt))
    this.enqueue({ kind: 'put', doc: { version: 1, exams: [attempt] } })
  }

  startFinal(attempt: NewFinal): void {
    this.changeFinal(applyFinalStart(this.state, attempt, this.now()), attempt.id)
  }

  answerFinal(attemptId: string, questionId: string, answer: readonly number[]): void {
    this.changeFinal(
      applyFinalAnswer(this.state, attemptId, questionId, answer, this.now()),
      attemptId,
    )
  }

  flagFinal(attemptId: string, questionId: string, flagged: boolean): void {
    this.changeFinal(
      applyFinalFlag(this.state, attemptId, questionId, flagged, this.now()),
      attemptId,
    )
  }

  submitFinal(attemptId: string, score: FinalScore): void {
    const prev = this.state
    const next = applyFinalSubmit(prev, attemptId, score, this.now())
    if (next === prev) return
    this.change(next)
    const attempt = next.finals?.[attemptId]
    this.enqueue({
      kind: 'put',
      doc: {
        version: 1,
        ...(attempt && { finals: { [attemptId]: attempt } }),
        review: changed(prev.review, next.review),
        days: next.days.filter((d) => !prev.days.includes(d)),
      },
    })
  }

  exportData(): string {
    return exportDocument(this.state, this.now())
  }

  importData(json: string): ImportResult {
    const parsed = parseExport(json)
    if (!parsed.ok) return parsed
    this.change(mergeStates(this.state, parsed.state))
    this.enqueue({ kind: 'put', doc: parsed.state })
    return { ok: true }
  }

  /** Replace the local copy with a document the server just returned. */
  acceptServerState(data: unknown): void {
    const state = fromServer(data)
    if (state && this.outbox.length === 0) this.change(state)
  }

  /** Send the whole attempt: it is small, and the server merges it per answer. */
  private changeFinal(next: ProgressState, attemptId: string): void {
    if (next === this.state) return
    this.change(next)
    const attempt = next.finals?.[attemptId]
    if (attempt)
      this.enqueue({ kind: 'put', doc: { version: 1, finals: { [attemptId]: attempt } } })
  }

  private changeLessons(next: ProgressState): void {
    const prev = this.state
    if (next === prev) return
    this.change(next)
    this.enqueue({ kind: 'put', doc: { version: 1, lessons: changed(prev.lessons, next.lessons) } })
  }

  private change(next: ProgressState): void {
    if (next === this.state) return
    this.revision++
    this.state = next
    this.emit()
  }

  private setSync(sync: SyncStatus): void {
    if (sync === this.sync) return
    this.sync = sync
    this.emit()
  }

  private emit(): void {
    for (const l of this.listeners) l()
  }

  private enqueue(op: OutboxOp): void {
    const last = this.outbox[this.outbox.length - 1]
    // The first entry may be on its way to the server; later ones can still merge.
    const lastIsFree = this.outbox.length > 1 || !this.pumping
    if (op.kind === 'put' && last?.kind === 'put' && lastIsFree) {
      this.outbox[this.outbox.length - 1] = { kind: 'put', doc: mergePut(last.doc, op.doc) }
    } else {
      this.outbox.push(op)
    }
    if (this.outbox.length > MAX_OUTBOX) this.outbox.splice(0, this.outbox.length - MAX_OUTBOX)
    this.saveOutbox()
    if (this.started && !this.timer) void this.pump()
  }

  private onOnline = (): void => {
    clearTimeout(this.timer)
    this.timer = undefined
    this.backoff = this.retryMs
    void this.pump()
  }

  private async pump(): Promise<void> {
    if (this.pumping || !this.started) return
    this.pumping = true
    try {
      while (this.outbox.length > 0) {
        this.setSync('saving')
        const op = this.outbox[0]
        if (!op) break
        const result =
          op.kind === 'answer'
            ? await this.api.request('POST', '/answers', op.body)
            : await this.api.request('PUT', '/progress', op.doc)
        const retry = result.status === 0 || result.status === 429 || result.status >= 500
        if (retry || result.status === 401) {
          this.setSync('offline')
          this.scheduleRetry()
          return
        }
        // Success, or a request the server will never accept (dropped, not retried).
        this.outbox.shift()
        this.saveOutbox()
        this.backoff = this.retryMs
        if (!this.started) return
      }
      const revision = this.revision
      const result = await this.api.request<{ progress: unknown }>('GET', '/progress')
      if (!result.ok) {
        this.setSync('offline')
        this.scheduleRetry()
        return
      }
      if (revision === this.revision && this.outbox.length === 0) {
        const state = fromServer(result.data?.progress)
        if (state) this.change(state)
      }
      this.setSync('saved')
    } finally {
      this.pumping = false
    }
    // Changes made while the server copy was loading: send them too.
    if (this.outbox.length > 0 && this.started) void this.pump()
  }

  private scheduleRetry(): void {
    if (!this.started) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.pump()
    }, this.backoff)
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
  }

  private loadOutbox(): OutboxOp[] {
    try {
      const raw = this.storage?.getItem(this.key)
      const data: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(data) ? (data as OutboxOp[]).slice(-MAX_OUTBOX) : []
    } catch {
      return []
    }
  }

  private saveOutbox(): void {
    try {
      if (this.outbox.length === 0) this.storage?.removeItem(this.key)
      else this.storage?.setItem(this.key, JSON.stringify(this.outbox))
    } catch {
      // Storage full or blocked: the outbox lives in memory until it is sent.
    }
  }
}
