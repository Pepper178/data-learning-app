// Drawing a final test (content guide § 3.5, task 13). Pure and deterministic for a
// given `random`, so it is unit-tested and also used by scripts/content-check to
// prove the bank can fill three attempts without repeats.
//
// How a draw works:
//   1. Quotas: `cross` questions from the cross-topic bank, the rest spread evenly over
//      the components (the components that get one extra rotate at random).
//   2. Case studies are units: all of their questions or none. They are taken first,
//      freshest first, while they fit their component's quota and the level mix, up
//      to a budget: the fresh case questions spread evenly over the attempts that the
//      fresh questions last, so cases (and the levels they hold) are not used up early.
//   3. Single questions fill what is left with a min-cost flow, so the level mix comes
//      out exact and every group (component or cross-topic) gets its quota, or one off
//      it when that is the only way to avoid repeating a question. Unseen questions cost almost nothing, seen ones cost
//      more the more recently they were seen. Within one (component, level) cell each
//      further question costs a little more, so a draw takes from every cell in
//      proportion to what it has left; that keeps later attempts possible.
//   4. Order: by level, random within a level.

export interface Blueprint {
  /** Questions per attempt (50). */
  questions: number
  /** Questions at levels 1–5; they add up to `questions`. */
  levels: readonly number[]
  /** Cross-topic questions per attempt (10). */
  cross: number
  /**
   * Fixed questions per component, e.g. weighted like a real exam's sections. Without it
   * the non-cross questions are spread evenly. With it, they add up to questions - cross.
   */
  quotas?: Readonly<Record<string, number>>
}

export const CROSS = 'cross'

export interface BankItem {
  /** Full question id, e.g. de1-postgres/bank#wal-full-disk. */
  id: string
  /** Component id, or CROSS for the cross-topic bank. */
  group: string
  level: number
  /** Case study id; questions of one case are drawn together. */
  caseId?: string
}

/** When each question was last part of an attempt (ISO time); absent = never seen. */
export type SeenHistory = ReadonlyMap<string, string>

export class DrawError extends Error {
  override name = 'DrawError'
}

/** A small seeded generator (mulberry32 over a string hash), so draws can be replayed. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j] as T, out[i] as T]
  }
  return out
}

/** Component groups in a stable order, cross-topic last. */
export function groupsOf(items: readonly BankItem[]): string[] {
  const groups = [...new Set(items.map((i) => i.group))].filter((g) => g !== CROSS).sort()
  return items.some((i) => i.group === CROSS) ? [...groups, CROSS] : groups
}

/** Questions per group for one attempt: cross first, the rest as even as possible. */
export function quotas(
  blueprint: Blueprint,
  groups: readonly string[],
  random: () => number,
  /** Unseen questions left per group: the extra questions go where most are left. */
  fresh: (group: string) => number = () => 0,
): Map<string, number> {
  const components = groups.filter((g) => g !== CROSS)
  const out = new Map<string, number>()
  const cross = groups.includes(CROSS) ? blueprint.cross : 0
  const rest = blueprint.questions - cross
  if (components.length === 0) {
    if (rest > 0) throw new DrawError('the bank has no component questions')
  } else if (blueprint.quotas) {
    for (const c of components) out.set(c, blueprint.quotas[c] ?? 0)
  } else {
    const base = Math.floor(rest / components.length)
    const extra = rest % components.length
    const lucky = new Set(
      shuffled(components, random)
        .sort((a, b) => fresh(b) - fresh(a))
        .slice(0, extra),
    )
    for (const c of components) out.set(c, base + (lucky.has(c) ? 1 : 0))
  }
  if (cross > 0) out.set(CROSS, cross)
  return out
}

interface Unit {
  items: BankItem[]
  group: string
  caseId?: string
  /** 0 when no question in it was seen; otherwise 1 + recency rank (older = smaller). */
  staleness: number
  tieBreak: number
}

// --- min-cost flow (successive shortest paths, Bellman-Ford queue) ------------------

interface Edge {
  to: number
  cap: number
  cost: number
  rev: number
  item?: BankItem
}

class Flow {
  readonly adj: Edge[][]
  constructor(n: number) {
    this.adj = Array.from({ length: n }, () => [])
  }
  add(from: number, to: number, cap: number, cost: number, item?: BankItem) {
    const a = this.adj[from] as Edge[]
    const b = this.adj[to] as Edge[]
    a.push({ to, cap, cost, rev: b.length, ...(item ? { item } : {}) })
    b.push({ to: from, cap: 0, cost: -cost, rev: a.length - 1 })
  }
  /** Pushes up to `want` units from s to t at minimum cost; returns the units pushed. */
  run(s: number, t: number, want: number): number {
    const n = this.adj.length
    let pushed = 0
    while (pushed < want) {
      const dist = new Array<number>(n).fill(Infinity)
      const inQueue = new Array<boolean>(n).fill(false)
      const prev: [number, number][] = new Array(n)
      dist[s] = 0
      const queue = [s]
      inQueue[s] = true
      while (queue.length > 0) {
        const u = queue.shift() as number
        inQueue[u] = false
        for (const [k, e] of (this.adj[u] as Edge[]).entries()) {
          const d = (dist[u] as number) + e.cost
          if (e.cap > 0 && d < (dist[e.to] as number) - 1e-12) {
            dist[e.to] = d
            prev[e.to] = [u, k]
            if (!inQueue[e.to]) {
              inQueue[e.to] = true
              queue.push(e.to)
            }
          }
        }
      }
      if (dist[t] === Infinity) break
      for (let v = t; v !== s;) {
        const [u, k] = prev[v] as [number, number]
        const e = (this.adj[u] as Edge[])[k] as Edge
        e.cap -= 1
        ;((this.adj[v] as Edge[])[e.rev] as Edge).cap += 1
        v = u
      }
      pushed++
    }
    return pushed
  }
}

const UNSEEN_COST = 0
const SEEN_COST = 1000
/** Cost of a component ending one off its quota: more than any fresh pick, less than a repeat. */
const DEVIATION_COST = 100
const LEVELS = [1, 2, 3, 4, 5] as const

/**
 * The blueprint the bank can fill today. While the bank is still growing (content guide
 * § 3.5 asks for 150 questions), an attempt takes as many questions as the bank holds, up
 * to the blueprint's count: the level mix is scaled down and capped at what each level
 * has, and cross-topic questions at what the cross-topic bank has. A full bank returns
 * the blueprint unchanged.
 */
export function fitBlueprint(blueprint: Blueprint, bank: readonly BankItem[]): Blueprint {
  const crossHave = bank.filter((i) => i.group === CROSS).length
  const cross = Math.min(blueprint.cross, crossHave)
  const have = LEVELS.map((l) => bank.filter((i) => i.level === l).length)
  const questions = Math.min(
    blueprint.questions,
    bank.length - (crossHave - cross),
    have.reduce((a, b) => a + b, 0),
  )
  const fits = LEVELS.every((l) => (blueprint.levels[l - 1] ?? 0) <= (have[l - 1] ?? 0))
  if (questions === blueprint.questions && cross === blueprint.cross && fits) return blueprint
  // A smaller test (the bank is still growing) cannot keep fixed quotas: spread evenly.

  // Largest remainder over the blueprint's mix, then capped at what each level has; any
  // shortfall goes to the levels with questions to spare, nearest to the mix first.
  const total = blueprint.levels.reduce((a, b) => a + b, 0) || 1
  const exact = LEVELS.map((l) => ((blueprint.levels[l - 1] ?? 0) * questions) / total)
  const levels = exact.map(Math.floor)
  const byRemainder = LEVELS.map((_, i) => i).sort(
    (a, b) => (exact[b] ?? 0) - (levels[b] ?? 0) - ((exact[a] ?? 0) - (levels[a] ?? 0)),
  )
  let left = questions - levels.reduce((a, b) => a + b, 0)
  for (const i of byRemainder) {
    if (left <= 0) break
    levels[i] = (levels[i] ?? 0) + 1
    left--
  }
  for (const i of LEVELS.map((_, k) => k)) {
    const over = (levels[i] ?? 0) - (have[i] ?? 0)
    if (over > 0) {
      levels[i] = have[i] ?? 0
      left += over
    }
  }
  while (left > 0) {
    const spare = LEVELS.map((_, k) => k)
      .filter((k) => (levels[k] ?? 0) < (have[k] ?? 0))
      .sort((a, b) => (exact[b] ?? 0) - (levels[b] ?? 0) - ((exact[a] ?? 0) - (levels[a] ?? 0)))
    const k = spare[0]
    if (k === undefined) break
    levels[k] = (levels[k] ?? 0) + 1
    left--
  }
  return { questions: questions - left, levels, cross }
}

/** Questions one attempt takes from a component: its quota, or an even share. */
export function quotaOf(blueprint: Blueprint, group: string, componentCount: number): number {
  if (blueprint.quotas) return blueprint.quotas[group] ?? 0
  return componentCount ? Math.ceil((blueprint.questions - blueprint.cross) / componentCount) : 0
}

/**
 * The question ids of one attempt, in display order. Throws DrawError when the bank
 * cannot meet the blueprint at all (repeats are allowed when unseen ones run out).
 */
export function drawFinal(
  blueprint: Blueprint,
  bank: readonly BankItem[],
  seen: SeenHistory,
  random: () => number,
): string[] {
  // A bank no larger than one attempt (while it is still growing) is the whole test.
  if (
    bank.length === blueprint.questions &&
    blueprint.cross === bank.filter((i) => i.group === CROSS).length
  ) {
    return LEVELS.flatMap((l) =>
      shuffled(
        bank.filter((i) => i.level === l),
        random,
      ).map((i) => i.id),
    )
  }
  const groups = groupsOf(bank)
  // Recency rank of every seen question: the least recently seen gets 1.
  const seenTimes = [...new Set(bank.flatMap((i) => seen.get(i.id) ?? []))].sort()
  const rank = new Map(seenTimes.map((t, i) => [t, i + 1]))
  const staleness = (item: BankItem) => {
    const t = seen.get(item.id)
    return t === undefined ? 0 : (rank.get(t) ?? 1)
  }

  // Units: cases whole, everything else on its own.
  const cases = new Map<string, BankItem[]>()
  const singles: BankItem[] = []
  for (const item of bank) {
    if (item.caseId) {
      const key = `${item.group}\u0000${item.caseId}`
      cases.set(key, [...(cases.get(key) ?? []), item])
    } else singles.push(item)
  }
  const caseUnits: Unit[] = [...cases.values()].map((items) => ({
    items,
    group: (items[0] as BankItem).group,
    caseId: (items[0] as BankItem).caseId as string,
    staleness: Math.max(...items.map(staleness)),
    tieBreak: random(),
  }))

  let lastShortfall = ''
  for (let attempt = 0; attempt < 40; attempt++) {
    const quota = quotas(
      blueprint,
      groups,
      random,
      (g) => bank.filter((i) => i.group === g && staleness(i) === 0).length,
    )
    const need = [...blueprint.levels]
    const cap = new Map(quota)
    const chosen: BankItem[] = []

    // Case budget: fresh case questions spread evenly over the attempts this round of
    // fresh questions lasts, so every attempt gets its share of cases (and of the
    // levels they hold). Once everything was seen, all cases count.
    const fresh = bank.filter((i) => staleness(i) === 0)
    const pool = fresh.length >= blueprint.questions ? fresh : bank
    const rounds = Math.max(1, Math.floor(pool.length / blueprint.questions))
    const poolCaseQs = caseUnits
      .filter((u) => pool === bank || u.staleness === 0)
      .reduce((n, u) => n + u.items.length, 0)
    let caseBudget = Math.round(poolCaseQs / rounds)
    // Freshest cases first; among those, groups with the most fresh cases still left
    // (a group can take only so many per attempt, so its backlog must start early).
    // The backlog is updated after every pick. Retries shuffle ties for another mix.
    // Tries 1–7 skip more and more cases; 8–23 ignore the budget instead (the singles
    // may lack a level the cases hold); from 24 on, no cases.
    const backlog = new Map<string, number>()
    for (const u of caseUnits)
      if (u.staleness === 0) backlog.set(u.group, (backlog.get(u.group) ?? 0) + 1)
    const skipCase = attempt === 0 ? 0 : attempt < 8 ? attempt / 8 : attempt < 24 ? 0.5 : 1
    if (attempt >= 8) caseBudget = blueprint.questions
    const candidates = caseUnits.map((u) => ({ u, key: attempt === 0 ? u.tieBreak : random() }))
    while (candidates.length > 0) {
      let best = 0
      for (let k = 1; k < candidates.length; k++) {
        const a = candidates[k] as (typeof candidates)[number]
        const b = candidates[best] as (typeof candidates)[number]
        const order =
          a.u.staleness - b.u.staleness ||
          (backlog.get(b.u.group) ?? 0) - (backlog.get(a.u.group) ?? 0) ||
          a.key - b.key
        if (order < 0) best = k
      }
      const unit = (candidates.splice(best, 1)[0] as (typeof candidates)[number]).u
      if (random() < skipCase) continue
      // While fresh questions last, a seen case never comes back ahead of them.
      if (unit.staleness > 0 && pool !== bank) continue
      const room = cap.get(unit.group) ?? 0
      const levelsFit = LEVELS.every(
        (l) => unit.items.filter((i) => i.level === l).length <= (need[l - 1] ?? 0),
      )
      if (unit.items.length > room || unit.items.length > caseBudget || !levelsFit) continue
      chosen.push(...unit.items)
      cap.set(unit.group, room - unit.items.length)
      caseBudget -= unit.items.length
      if (unit.staleness === 0) backlog.set(unit.group, (backlog.get(unit.group) ?? 1) - 1)
      for (const i of unit.items) need[i.level - 1] = (need[i.level - 1] ?? 0) - 1
    }

    // Singles by min-cost flow: source → group → (item) → level → sink.
    const remaining = blueprint.questions - chosen.length
    const groupNode = new Map(groups.map((g, i) => [g, 1 + i]))
    const levelNode = (l: number) => 1 + groups.length + (l - 1)
    const sink = 1 + groups.length + LEVELS.length
    const flow = new Flow(sink + 1)
    for (const g of groups) {
      const node = groupNode.get(g) as number
      const left = cap.get(g) ?? 0
      // A group may end one above or below its quota (the guide asks for "about 4–5
      // per component" and "about 10" cross-topic questions), at a cost below that of
      // repeating a question: it rescues the exact level mix when the fresh questions
      // left do not split evenly.
      flow.add(0, node, Math.max(0, left - 1), -2 * DEVIATION_COST)
      if (left > 0) flow.add(0, node, 1, -DEVIATION_COST)
      flow.add(0, node, 1, DEVIATION_COST)
    }
    for (const l of LEVELS) flow.add(levelNode(l), sink, need[l - 1] ?? 0, 0)
    const cells = new Map<string, BankItem[]>()
    for (const item of shuffled(singles, random)) {
      const key = `${item.group}\u0000${item.level}`
      cells.set(key, [...(cells.get(key) ?? []), item])
    }
    for (const items of cells.values()) {
      // Freshest first; each further pick from the same cell costs a little more.
      const sorted = [...items].sort((a, b) => staleness(a) - staleness(b))
      sorted.forEach((item, k) => {
        const s = staleness(item)
        const base = s === 0 ? UNSEEN_COST : SEEN_COST + s
        const cost = base + (k + 1) / sorted.length + random() * 1e-3
        flow.add(groupNode.get(item.group) as number, levelNode(item.level), 1, cost, item)
      })
    }
    const pushed = flow.run(0, sink, remaining)
    if (pushed < remaining) {
      lastShortfall = `filled ${chosen.length + pushed} of ${blueprint.questions} questions`
      continue
    }
    for (const g of groups) {
      for (const e of flow.adj[groupNode.get(g) as number] as Edge[]) {
        if (e.item && e.cap === 0) chosen.push(e.item)
      }
    }

    // Display order: by level, random within a level.
    return LEVELS.flatMap((l) =>
      shuffled(
        chosen.filter((i) => i.level === l),
        random,
      ).map((i) => i.id),
    )
  }
  throw new DrawError(`the bank cannot meet the blueprint (${lastShortfall})`)
}

/** Seen history from earlier attempts: each question's latest attempt start. */
export function seenFrom(
  attempts: Iterable<{ startedAt: string; questions: readonly { id: string }[] }>,
): Map<string, string> {
  const seen = new Map<string, string>()
  for (const a of attempts) {
    for (const q of a.questions) {
      const prev = seen.get(q.id)
      if (!prev || prev < a.startedAt) seen.set(q.id, a.startedAt)
    }
  }
  return seen
}

export interface BankReport {
  ok: boolean
  /** Problems a writer can act on, e.g. "de1-postgres: 9 questions, 3 attempts need 12". */
  problems: string[]
}

/**
 * Whether the bank fills `attempts` consecutive attempts without a repeated question
 * (content guide § 3.5). Tries a few seeds; one success is enough, since the app's
 * draw is the same function.
 */
export function checkBank(
  blueprint: Blueprint,
  bank: readonly BankItem[],
  attempts = 3,
  seeds = ['content-check-1', 'content-check-2', 'content-check-3'],
): BankReport {
  const problems: string[] = []
  // Plain counts first: they explain most failures.
  const groups = groupsOf(bank)
  const components = groups.filter((g) => g !== CROSS)
  for (const g of components) {
    const per = quotaOf(blueprint, g, components.length)
    const n = bank.filter((i) => i.group === g).length
    if (n < per * attempts)
      problems.push(`${g}: ${n} bank questions; ${attempts} attempts need about ${per * attempts}`)
  }
  const cross = bank.filter((i) => i.group === CROSS).length
  if (cross < blueprint.cross * attempts)
    problems.push(
      `cross-topic: ${cross} questions; ${attempts} attempts need ${blueprint.cross * attempts}`,
    )
  for (const l of LEVELS) {
    const n = bank.filter((i) => i.level === l).length
    const want = (blueprint.levels[l - 1] ?? 0) * attempts
    if (n < want) problems.push(`level ${l}: ${n} questions; ${attempts} attempts need ${want}`)
  }
  if (problems.length > 0) return { ok: false, problems }

  let lastError = ''
  for (const seed of seeds) {
    const random = seededRandom(seed)
    const seen = new Map<string, string>()
    let ok = true
    for (let a = 0; a < attempts && ok; a++) {
      try {
        const ids = drawFinal(blueprint, bank, seen, random)
        const repeat = ids.find((id) => seen.has(id))
        if (repeat) {
          ok = false
          lastError = `attempt ${a + 1} repeats ${repeat}`
        }
        const at = new Date(Date.UTC(2026, 0, 1 + a)).toISOString()
        for (const id of ids) seen.set(id, at)
      } catch (e) {
        ok = false
        lastError = `attempt ${a + 1}: ${(e as Error).message}`
      }
    }
    if (ok) return { ok: true, problems: [] }
  }
  return {
    ok: false,
    problems: [
      `the bank cannot fill ${attempts} attempts without repeats (${lastError}); add questions where levels or components are short`,
    ],
  }
}
