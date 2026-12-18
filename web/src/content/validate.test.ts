import { parse, stringify } from 'yaml'

import componentYaml from '../../../content/de/de6-spark/component.yaml?raw'
import lessonYaml from '../../../content/de/de6-spark/lessons/05-data-skew.yaml?raw'
import { visualIds as registryIds } from '../visuals/registry'
import type { Lesson, Question } from './schema'
import { validateContent, type ContentError, type ValidationResult } from './validate'

const COMPONENT = 'de/de6-spark/component.yaml'
const LESSON = 'de/de6-spark/lessons/05-data-skew.yaml'
const LESSON_FILE = `content/${LESSON}`

const visualIds = new Set<string>(registryIds)

// Loosely typed copies so tests can break them in ways the types forbid.
type Loose = Record<string, unknown> & Lesson
const lesson = (): Loose => parse(lessonYaml) as Loose
const component = (): Record<string, unknown> => parse(componentYaml) as Record<string, unknown>

function run(files: Record<string, unknown>): ValidationResult {
  const text = Object.fromEntries(
    Object.entries(files).map(([path, value]) => [
      path,
      typeof value === 'string' ? value : stringify(value),
    ]),
  )
  return validateContent({ files: text, visualIds })
}

function runLesson(mutate: (l: Loose) => void): ValidationResult {
  const l = lesson()
  mutate(l)
  return run({ [COMPONENT]: componentYaml, [LESSON]: l })
}

function expectError(result: ValidationResult, expected: Partial<ContentError>) {
  expect(result.errors).toContainEqual(expect.objectContaining(expected))
}

function question(level: number, overrides: Partial<Question> = {}): Question {
  return {
    level,
    type: 'single',
    prompt: `A level ${level} question?`,
    hint: 'A hint.',
    options: [
      { text: 'Right', correct: true, why: 'Because.' },
      { text: 'Wrong', correct: false, why: 'Because not.' },
      { text: 'Also wrong', correct: false, why: 'Because not either.' },
    ],
    ...overrides,
  }
}

const learnAt = (l: Loose, i: number) =>
  l.steps[i] as Extract<Lesson['steps'][number], { part: 'learn' }>
const checkStep = (l: Loose) =>
  l.steps.find((s) => s.part === 'check') as Extract<Lesson['steps'][number], { part: 'check' }>
const recapStep = (l: Loose) =>
  l.steps.find((s) => s.part === 'recap') as Extract<Lesson['steps'][number], { part: 'recap' }>

describe('the reference lesson', () => {
  test('passes every rule', () => {
    const result = run({ [COMPONENT]: componentYaml, [LESSON]: lessonYaml })
    expect(result.errors).toEqual([])
    expect(result.components).toHaveLength(1)
    expect(result.components[0]?.lessons.map((l) => l.id)).toEqual(['de6-spark/05-data-skew'])
  })
})

describe('content guide § 8 failure rules', () => {
  test('a required field is missing', () => {
    const result = runLesson((l) => {
      delete (l as Record<string, unknown>).title
    })
    expectError(result, { file: LESSON_FILE, field: 'title', message: 'required field is missing' })
  })

  test('an unknown field is rejected', () => {
    const result = runLesson((l) => {
      l.colour = 'green'
    })
    expectError(result, { field: 'colour', message: 'unknown field "colour"' })
  })

  test('an id is duplicated', () => {
    const c = component()
    c.lessons = ['de6-spark/05-data-skew', 'de6-spark/06-copy']
    const copy = lesson()
    const result = run({
      [COMPONENT]: c,
      [LESSON]: lessonYaml,
      'de/de6-spark/lessons/06-copy.yaml': copy,
    })
    expectError(result, {
      file: 'content/de/de6-spark/lessons/06-copy.yaml',
      field: 'id',
      message: `duplicate id "de6-spark/05-data-skew" (also in ${LESSON_FILE})`,
    })
  })

  test('a lesson listed twice in component.yaml is a duplicate', () => {
    const c = component()
    c.lessons = ['de6-spark/05-data-skew', 'de6-spark/05-data-skew']
    const result = run({ [COMPONENT]: c, [LESSON]: lessonYaml })
    expectError(result, { field: 'lessons[1]', message: expect.stringContaining('duplicate id') })
  })

  test('a lesson id does not match its path', () => {
    const result = runLesson((l) => {
      l.id = 'de6-spark/05-other'
    })
    expectError(result, {
      field: 'id',
      message:
        'id "de6-spark/05-other" does not match its path (expected "de6-spark/05-data-skew")',
    })
  })

  test('a component id does not match its path', () => {
    const c = component()
    c.id = 'de7-trino'
    const result = run({ [COMPONENT]: c, [LESSON]: lessonYaml })
    expectError(result, {
      file: `content/${COMPONENT}`,
      field: 'id',
      message: 'id "de7-trino" does not match its path (expected "de6-spark")',
    })
  })

  test('a single question has no correct option', () => {
    const result = runLesson((l) => {
      for (const o of learnAt(l, 0).check.options) o.correct = false
    })
    expectError(result, {
      field: 'steps[0].check.options',
      message: 'single question needs exactly 1 correct option, found 0',
    })
  })

  test('a single question has two correct options', () => {
    const result = runLesson((l) => {
      const options = learnAt(l, 0).check.options
      if (options[1]) options[1].correct = true
    })
    expectError(result, { message: 'single question needs exactly 1 correct option, found 2' })
  })

  test('a multi question has fewer than 2 correct options', () => {
    const result = runLesson((l) => {
      learnAt(l, 1).check.options.forEach((o, i) => (o.correct = i === 0))
    })
    expectError(result, {
      field: 'steps[1].check.options',
      message: 'multi question needs at least 2 correct options, found 1',
    })
  })

  test('an option lacks why', () => {
    const result = runLesson((l) => {
      delete (learnAt(l, 0).check.options[1] as Record<string, unknown>).why
    })
    expectError(result, {
      field: 'steps[0].check.options[1].why',
      message: 'required field is missing',
    })
  })

  test('a question lacks a hint', () => {
    const result = runLesson((l) => {
      delete (checkStep(l).questions[2] as Record<string, unknown>).hint
    })
    expectError(result, {
      field: 'steps[9].questions[2].hint',
      message: 'required field is missing',
    })
  })

  test('a Learn step lacks its quick check', () => {
    const result = runLesson((l) => {
      delete (l.steps[3] as Record<string, unknown>).check
    })
    expectError(result, { field: 'steps[3].check', message: 'required field is missing' })
  })

  test('the part order is wrong', () => {
    const result = runLesson((l) => {
      const recap = l.steps.pop()
      if (recap) l.steps.splice(9, 0, recap)
    })
    expectError(result, {
      field: 'steps[10].part',
      message: 'part "check" comes after "recap"; order must be learn → see → check → recap',
    })
  })

  test('an unknown part is rejected', () => {
    const result = runLesson((l) => {
      ;(l.steps[0] as Record<string, unknown>).part = 'quiz'
    })
    expectError(result, {
      field: 'steps[0].part',
      message: 'part must be one of learn, see, check, recap',
    })
  })

  test.each([3, 4, 5])('the Check part misses a level %i question', (level) => {
    const result = runLesson((l) => {
      const qs = checkStep(l).questions
      for (const q of qs) if (q.level === level) q.level = level === 5 ? 4 : level + 1
    })
    expectError(result, {
      field: 'steps[9].questions',
      message: `check part is missing a level ${level} question`,
    })
  })

  test('an exam lacks exactly 3 questions per level', () => {
    const questions = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5].map((lv) => question(lv))
    questions.splice(0, 1)
    const result = run({
      [COMPONENT]: componentYaml,
      [LESSON]: lessonYaml,
      'de/de6-spark/exam.yaml': { questions },
    })
    expectError(result, {
      file: 'content/de/de6-spark/exam.yaml',
      field: 'questions',
      message: 'exam needs exactly 3 questions at level 1, found 2',
    })
    expectError(result, { message: 'exam needs exactly 3 questions at level 5, found 4' })
  })

  test('a valid exam passes', () => {
    const questions = [1, 2, 3, 4, 5].flatMap((lv) => [question(lv), question(lv), question(lv)])
    const result = run({
      [COMPONENT]: componentYaml,
      [LESSON]: lessonYaml,
      'de/de6-spark/exam.yaml': { questions },
    })
    expect(result.errors).toEqual([])
  })

  test('a visual id is not in the registry', () => {
    const result = runLesson((l) => {
      ;(l.steps[7] as Record<string, unknown>).visual = 'no-such-visual'
    })
    expectError(result, {
      field: 'steps[7].visual',
      message: 'visual "no-such-visual" is not in web/src/visuals/registry.ts',
    })
  })

  test('a diagram id is not in the registry', () => {
    const result = runLesson((l) => {
      learnAt(l, 0).diagram = 'no-such-diagram'
    })
    expectError(result, {
      field: 'steps[0].diagram',
      message: expect.stringContaining('is not in'),
    })
  })

  test('a lab step lacks expected output', () => {
    const result = run({
      [COMPONENT]: componentYaml,
      [LESSON]: lessonYaml,
      'de/de6-spark/lab.yaml': {
        steps: [{ title: 'Start Spark', purpose: 'Get a shell.', command: 'docker run …' }],
      },
    })
    expectError(result, {
      file: 'content/de/de6-spark/lab.yaml',
      field: 'steps[0].expected',
      message: 'required field is missing',
    })
  })

  test('a lab image is not pinned, or the first step does not use it', () => {
    const step = { title: 'Start', purpose: 'Get a shell.', expected: 'ok' }
    const latest = run({
      [COMPONENT]: componentYaml,
      'de/de6-spark/lab.yaml': {
        image: 'apache/spark:latest',
        steps: [{ ...step, command: 'docker run apache/spark:latest' }],
      },
    })
    expectError(latest, { field: 'image', message: expect.stringContaining('never latest') })
    const unused = run({
      [COMPONENT]: componentYaml,
      'de/de6-spark/lab.yaml': {
        image: 'apache/spark:3.5.4',
        steps: [{ ...step, command: 'docker run apache/spark:3.5.3' }],
      },
    })
    expectError(unused, {
      field: 'steps[0].command',
      message: expect.stringContaining('apache/spark:3.5.4'),
    })
    const good = run({
      [COMPONENT]: componentYaml,
      'de/de6-spark/lab.yaml': {
        image: 'apache/spark:3.5.4',
        steps: [{ ...step, command: 'docker run apache/spark:3.5.4', fails: false }],
      },
    })
    expect(good.errors.filter((e) => e.file.endsWith('lab.yaml'))).toEqual([])
  })

  test('an outline does not match the lessons list', () => {
    const c = component()
    c.lessons = ['de6-spark/05-data-skew']
    const entry = {
      title: 'Data skew',
      goals: ['Spot skew in the Spark UI', 'Pick a fix'],
      visuals: ['spark-skew-sim'],
    }
    c.outline = [{ id: 'de6-spark/06-other', ...entry }]
    expectError(run({ [COMPONENT]: c, [LESSON]: lessonYaml }), {
      field: 'outline',
      message: expect.stringContaining("must match the component's own lessons"),
    })
    c.outline = [{ id: 'de6-spark/05-data-skew', ...entry }]
    expect(run({ [COMPONENT]: c, [LESSON]: lessonYaml }).errors).toEqual([])
  })

  describe('final-test banks', () => {
    const bankQ = (id: string, level: number, extra: Record<string, unknown> = {}) => ({
      id,
      ...question(level, { prompt: `Bank case ${id} at level ${level}?` }),
      ...extra,
    })
    const BANK = 'de/de6-spark/bank.yaml'
    const BANK_FILE = `content/${BANK}`

    test('a valid bank with a case passes', () => {
      const result = run({
        [COMPONENT]: componentYaml,
        [LESSON]: lessonYaml,
        [BANK]: {
          cases: [{ id: 'late-job', title: 'The late nightly job', body: 'A job ran 3 h.' }],
          questions: [
            bankQ('a', 1),
            bankQ('b', 3, { case: 'late-job' }),
            bankQ('c', 4, { case: 'late-job' }),
            bankQ('d', 5, { case: 'late-job' }),
          ],
        },
      })
      expect(result.errors).toEqual([])
      expect(result.components[0]?.bank?.questions).toHaveLength(4)
    })

    test('duplicate ids, unknown or short cases and falling case levels', () => {
      const result = run({
        [COMPONENT]: componentYaml,
        [BANK]: {
          cases: [{ id: 'k', title: 'K', body: 'Body.' }],
          questions: [
            bankQ('a', 1),
            bankQ('a', 2),
            bankQ('b', 4, { case: 'k' }),
            bankQ('c', 3, { case: 'k' }),
            bankQ('d', 3, { case: 'nope' }),
          ],
        },
      })
      expectError(result, {
        file: BANK_FILE,
        field: 'questions[1].id',
        message: expect.stringContaining('duplicate id "a"'),
      })
      expectError(result, { field: 'questions[4].case', message: 'case "nope" is not in cases' })
      expectError(result, { field: 'cases[0]', message: 'case "k" needs 3–4 questions, found 2' })
      expectError(result, {
        field: 'questions[3].level',
        message: expect.stringContaining('order a case'),
      })
    })

    test('a bank question that copies a lesson question', () => {
      const l = lesson()
      const copied = learnAt(l, 0).check.prompt
      const result = run({
        [COMPONENT]: componentYaml,
        [LESSON]: l,
        [BANK]: { questions: [bankQ('a', 1, { prompt: copied })] },
      })
      expectError(result, {
        field: 'questions[0].prompt',
        message: expect.stringContaining('copies'),
      })
    })

    test('final.yaml levels must add up', () => {
      const result = run({
        'de/final.yaml': { questions: 50, levels: [5, 10, 15, 12, 9], cross: 10, passPercent: 70 },
      })
      expectError(result, {
        file: 'content/de/final.yaml',
        field: 'levels',
        message: expect.stringContaining('add up to 51'),
      })
    })

    test('a growing bank runs a smaller test and passes', () => {
      const result = run({
        [COMPONENT]: componentYaml,
        [BANK]: { questions: [bankQ('a', 1), bankQ('b', 2)] },
        'de/bank-cross.yaml': { questions: [bankQ('x', 3)] },
        'de/final.yaml': { questions: 50, levels: [5, 10, 15, 12, 8], cross: 10, passPercent: 70 },
      })
      expect(result.errors).toEqual([])
    })

    test('a bank big enough for one full test must fill three attempts', () => {
      const mix = [5, 10, 15, 12, 8]
      const component = mix.flatMap((n, l) =>
        Array.from({ length: n }, (_, k) => bankQ(`c${l + 1}-${k}`, l + 1)),
      )
      const cross = Array.from({ length: 10 }, (_, k) => bankQ(`x${k}`, 3))
      const result = run({
        [COMPONENT]: componentYaml,
        [BANK]: { questions: component },
        'de/bank-cross.yaml': { questions: cross },
        'de/final.yaml': { questions: 50, levels: mix, cross: 10, passPercent: 70 },
      })
      expectError(result, {
        file: 'content/de/final.yaml',
        message: 'de6-spark: 50 bank questions; 3 attempts need about 120',
      })
      expectError(result, { message: 'cross-topic: 10 questions; 3 attempts need 30' })
    })

    test('a live final test passes with a big enough bank', () => {
      const levels = [5, 10, 15, 12, 8].flatMap((n, i) => Array<number>(n * 3).fill(i + 1))
      const comp = levels.slice(0, 120).sort()
      const cross = levels.slice(120).sort()
      // Every question needs its own prompt; levels go up within the file is not required.
      const result = run({
        [COMPONENT]: componentYaml,
        [BANK]: { questions: comp.map((l, i) => bankQ(`q${i}`, l)) },
        'de/bank-cross.yaml': { questions: cross.map((l, i) => bankQ(`x${i}`, l)) },
        'de/final.yaml': { questions: 50, levels: [5, 10, 15, 12, 8], cross: 10, passPercent: 70 },
      })
      expect(result.errors).toEqual([])
      expect(result.finals).toEqual([
        expect.objectContaining({
          syllabus: 'de',
          blueprint: expect.objectContaining({ questions: 50 }),
        }),
      ])
    })
  })

  test('any text contains a URL to a PDF', () => {
    const result = runLesson((l) => {
      learnAt(l, 2).body += '\nSee https://example.com/books/spark.pdf for more.'
    })
    expectError(result, {
      field: 'steps[2].body',
      message:
        'links to a PDF (https://example.com/books/spark.pdf); link the official page instead',
    })
  })
})

test('a Markdown table is rejected, but pipes in code are fine', () => {
  const table = runLesson((l) => {
    learnAt(l, 0).body += '\n\n| a | b |\n|---|---|\n| 1 | 2 |\n'
  })
  expectError(table, {
    field: 'steps[0].body',
    message: 'has a Markdown table, which lessons do not render; use a list instead',
  })
  const code = runLesson((l) => {
    learnAt(l, 0).body += '\n\n```text\n| a | b |\n|---|---|\n```\n'
  })
  expect(code.errors).toEqual([])
})

test.each([
  ['## Heading', 'has a Markdown heading'],
  ['![orders](orders.png)', 'has a Markdown image'],
  ['> quoted', 'has a block quote'],
  ['---', 'has a horizontal rule'],
  ['**bold', 'has an unclosed ** (bold)'],
])('Markdown the renderer drops is rejected: %s', (md, start) => {
  const result = runLesson((l) => {
    learnAt(l, 0).body += `\n\n${md}\n`
  })
  expect(result.errors.map((e) => e.message).some((m) => m.startsWith(start))).toBe(true)
})

test('a blank line in an inline field is rejected, but not in a body or code', () => {
  const inline = runLesson((l) => {
    const check = learnAt(l, 0).check
    if (check) check.prompt = 'First paragraph.\n\nSecond paragraph.'
  })
  expect(inline.errors.map((e) => e.message)).toContainEqual(
    'has a blank line in an inline field, which runs the paragraphs together; keep it to one paragraph',
  )
  const code = runLesson((l) => {
    learnAt(l, 0).body += '\n\n```text\n## not a heading\n> not a quote\n```\n\nThen `**` in code.'
  })
  expect(code.errors).toEqual([])
})

describe('step and question counts (content guide § 2–3)', () => {
  test('fewer than 3 Learn steps', () => {
    const result = runLesson((l) => {
      l.steps.splice(2, 5)
    })
    expectError(result, { field: 'steps', message: 'needs 3–8 learn step(s), found 2' })
  })

  test('no See step', () => {
    const result = runLesson((l) => {
      l.steps.splice(7, 2)
    })
    expectError(result, { field: 'steps', message: 'needs 1–3 see step(s), found 0' })
  })

  test('no Recap step', () => {
    const result = runLesson((l) => {
      l.steps.pop()
    })
    expectError(result, { field: 'steps', message: 'needs 1 recap step(s), found 0' })
  })

  test('a Check part with fewer than 4 questions', () => {
    const result = runLesson((l) => {
      checkStep(l).questions.splice(1, 2)
    })
    expectError(result, { field: 'steps[9].questions', message: 'needs 4–6 questions, found 3' })
  })

  test('a Recap with fewer than 3 cards', () => {
    const result = runLesson((l) => {
      recapStep(l).cards.splice(0, 2)
    })
    expectError(result, { field: 'steps[10].cards', message: 'needs 3–5 cards, found 2' })
  })

  test('a question with fewer than 3 options', () => {
    const result = runLesson((l) => {
      learnAt(l, 0).check.options.splice(2, 2)
    })
    expectError(result, { field: 'steps[0].check.options', message: 'needs 3–5 options, found 2' })
  })

  test('a quick check above level 2', () => {
    const result = runLesson((l) => {
      learnAt(l, 0).check.level = 3
    })
    expectError(result, {
      field: 'steps[0].check.level',
      message: 'quick check must be level 1–2, found 3',
    })
  })

  test('a Check question below level 3', () => {
    const result = runLesson((l) => {
      const q = checkStep(l).questions[0]
      if (q) q.level = 2
    })
    expectError(result, {
      field: 'steps[9].questions[0].level',
      message: 'check questions must be level 3–5, found 2',
    })
  })
})

describe('files and components', () => {
  test('a lesson file not listed in component.yaml', () => {
    const c = component()
    c.lessons = []
    const result = run({ [COMPONENT]: c, [LESSON]: lessonYaml })
    expectError(result, {
      file: LESSON_FILE,
      message: 'lesson "de6-spark/05-data-skew" is not listed in component.yaml lessons',
    })
  })

  test('a component directory without component.yaml', () => {
    const result = run({ [LESSON]: lessonYaml })
    expectError(result, {
      file: `content/${COMPONENT}`,
      message: 'required file is missing',
    })
  })

  test('a file in an unexpected place', () => {
    const result = run({ [COMPONENT]: componentYaml, 'de/de6-spark/notes.yaml': 'a: 1' })
    expectError(result, {
      file: 'content/de/de6-spark/notes.yaml',
      message: expect.stringContaining('unexpected file'),
    })
  })

  test('invalid YAML reports a syntax error', () => {
    const result = run({ [COMPONENT]: componentYaml, [LESSON]: 'id: [unclosed' })
    expectError(result, { file: LESSON_FILE, message: expect.stringContaining('YAML:') })
  })

  test('a lesson id in component.yaml with the wrong shape', () => {
    const c = component()
    c.lessons = ['de6-spark/05-data-skew', 'spark/5']
    const result = run({ [COMPONENT]: c, [LESSON]: lessonYaml })
    expectError(result, {
      field: 'lessons[1]',
      message: 'lesson id "spark/5" must look like de6-spark/<nn>-<slug>, or be listed in shared',
    })
  })
})

describe('question design rules (content guide § 3)', () => {
  test('a quick check prompt over 35 words fails; code blocks do not count', () => {
    const long = Array.from({ length: 36 }, (_, i) => `word${i}`).join(' ')
    expectError(
      runLesson((l) => {
        learnAt(l, 0).check.prompt = long
      }),
      { field: 'steps[0].check.prompt' },
    )
    const withCode = `${Array.from({ length: 30 }, () => 'word').join(' ')}\n\n\`\`\`\n${long}\n\`\`\``
    const result = runLesson((l) => {
      learnAt(l, 0).check.prompt = withCode
    })
    expect(result.errors.filter((e) => e.field === 'steps[0].check.prompt')).toEqual([])
  })

  test('a check prompt over 60 words fails', () => {
    expectError(
      runLesson((l) => {
        const q = checkStep(l).questions[0]
        if (q) q.prompt = Array.from({ length: 61 }, () => 'word').join(' ')
      }),
      { field: 'steps[9].questions[0].prompt' },
    )
  })

  test('options that differ too much in length fail; Markdown marks are not counted', () => {
    expectError(
      runLesson((l) => {
        const o = learnAt(l, 0).check.options[0]
        if (o) o.text = 'Eight tasks, which run in two waves of four on the four cores'
      }),
      { field: 'steps[0].check.options', message: expect.stringMatching(/differ too much/) },
    )
    const result = runLesson((l) => {
      const o = learnAt(l, 0).check.options[0]
      if (o) o.text = '**8 tasks**, in two `waves` of 4'
    })
    expect(result.errors.filter((e) => e.field === 'steps[0].check.options')).toEqual([])
  })

  test('short options may differ by a few characters', () => {
    const result = runLesson((l) => {
      learnAt(l, 0).check.options = [
        { text: 'Yes', correct: true, why: 'a' },
        { text: 'No', correct: false, why: 'b' },
        { text: 'Not yet', correct: false, why: 'c' },
      ]
    })
    expect(result.errors.filter((e) => e.field === 'steps[0].check.options')).toEqual([])
  })

  test('"all of the above" style options fail', () => {
    expectError(
      runLesson((l) => {
        const o = learnAt(l, 0).check.options[3]
        if (o) o.text = 'All of the above apply here'
      }),
      { field: 'steps[0].check.options[3].text' },
    )
  })

  test('check questions must go from easy to challenging', () => {
    expectError(
      runLesson((l) => {
        const qs = checkStep(l).questions
        checkStep(l).questions = [qs[3], qs[0], qs[1], qs[2], qs[4]].filter(
          (q): q is Question => !!q,
        )
      }),
      {
        field: 'steps[9].questions[1].level',
        message: expect.stringMatching(/easy to challenging/),
      },
    )
  })
})

describe('shared lessons, practice and weighted finals (dbx)', () => {
  const DBX = 'dbx/dbx6-troubleshoot/component.yaml'
  const dbxComponent = (overrides: Record<string, unknown> = {}) => ({
    id: 'dbx6-troubleshoot',
    title: 'Troubleshooting',
    order: 6,
    source: 'databricks-docs',
    summary: 'Spark UI, job runs and fixes.',
    lessons: ['de6-spark/05-data-skew'],
    shared: [
      {
        lesson: 'de6-spark/05-data-skew',
        note: 'On Databricks the same stage metrics are in the Spark UI.',
      },
    ],
    practice: {
      body: 'Try it in a free workspace.',
      links: [
        { title: 'Databricks Free Edition', url: 'https://www.databricks.com/learn/free-edition' },
      ],
    },
    ...overrides,
  })

  test('a component can show another component’s lesson, with its note', () => {
    const result = run({ [COMPONENT]: componentYaml, [LESSON]: lessonYaml, [DBX]: dbxComponent() })
    expect(result.errors).toEqual([])
    const dbx = result.components.find((c) => c.component.id === 'dbx6-troubleshoot')
    expect(dbx?.lessons.map((l) => l.id)).toEqual(['de6-spark/05-data-skew'])
    expect(dbx?.syllabus).toBe('dbx')
  })

  test('a lesson of another component must be listed in shared', () => {
    const result = run({
      [COMPONENT]: componentYaml,
      [LESSON]: lessonYaml,
      [DBX]: dbxComponent({ shared: [] }),
    })
    expectError(result, {
      field: 'lessons[0]',
      message: expect.stringContaining('or be listed in shared'),
    })
  })

  test('a shared lesson must exist and be listed', () => {
    const result = run({
      [COMPONENT]: componentYaml,
      [LESSON]: lessonYaml,
      [DBX]: dbxComponent({
        lessons: ['de6-spark/05-data-skew', 'de6-spark/99-missing'],
        shared: [
          { lesson: 'de6-spark/05-data-skew', note: 'A note.' },
          { lesson: 'de6-spark/99-missing', note: 'A note.' },
          { lesson: 'de6-spark/04-joins', note: 'A note.' },
        ],
      }),
    })
    expectError(result, {
      field: 'shared[1].lesson',
      message: 'shared lesson "de6-spark/99-missing" does not exist',
    })
    expectError(result, {
      field: 'shared[2].lesson',
      message: '"de6-spark/04-joins" is shared but not listed in lessons',
    })
  })

  test('practice links must be https', () => {
    const result = run({
      [DBX]: dbxComponent({
        lessons: [],
        shared: [],
        practice: { body: 'Try it.', links: [{ title: 'Bad', url: 'javascript:alert(1)' }] },
      }),
    })
    expectError(result, { field: 'practice.links[0].url', message: 'must be an https:// URL' })
  })

  test('a dbx component id must start with dbx', () => {
    const result = run({
      'dbx/de6-spark/component.yaml': {
        ...dbxComponent(),
        id: 'de6-spark',
        lessons: [],
        shared: [],
      },
    })
    expectError(result, { field: 'id', message: 'id "de6-spark" is not a dbx component id' })
  })

  test('quotas must add up and name the syllabus’s components', () => {
    const result = run({
      [DBX]: dbxComponent({ lessons: [], shared: [] }),
      'dbx/final.yaml': {
        questions: 45,
        levels: [5, 9, 14, 11, 6],
        cross: 0,
        passPercent: 70,
        quotas: { 'dbx6-troubleshoot': 40, 'dbx9-nothing': 4 },
      },
    })
    expectError(result, {
      field: 'quotas',
      message: expect.stringContaining('quotas add up to 44'),
    })
    expectError(result, {
      field: 'quotas.dbx9-nothing',
      message: '"dbx9-nothing" is not a component of dbx',
    })
  })
})
