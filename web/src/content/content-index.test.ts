import { contentIndex, loadComponentContent } from 'virtual:content'

import { components, findLesson, lessonsOf } from './syllabus'

test('every content component matches the syllabus fixture', () => {
  for (const c of contentIndex) {
    const fixture = components.find((f) => f.id === c.id)
    expect(fixture, c.id).toBeDefined()
    expect(c.title).toBe(fixture?.title)
    expect(c.source).toBe(fixture?.source.id)
    expect(c.syllabus).toBe(fixture?.syllabus)
    expect(c.lessonIds.length).toBeLessThanOrEqual(fixture?.lessonCount ?? 0)
  }
})

test('written DE6 lessons replace their placeholders, in outline order', () => {
  const spark = components.find((c) => c.id === 'de6-spark')
  if (!spark) throw new Error('missing de6-spark')
  const lessons = lessonsOf(spark)
  expect(lessons).toHaveLength(14)
  expect(lessons[4]).toMatchObject({
    id: 'de6-spark/05-data-skew',
    title: 'Data skew',
    minutes: 20,
    available: true,
  })
  expect(lessons[3]).toMatchObject({ id: 'de6-spark/04-joins', available: true })
  expect(findLesson('de6-spark/05-data-skew')?.lesson.title).toBe('Data skew')
})

test('full lessons load per component, on demand', async () => {
  const load = loadComponentContent['de6-spark']
  if (!load) throw new Error('no loader for de6-spark')
  const { default: bundle } = await load()
  const lesson = bundle.lessons.find((l) => l.id === 'de6-spark/05-data-skew')
  expect(lesson?.id).toBe('de6-spark/05-data-skew')
  expect(lesson?.steps.map((s) => s.part)).toEqual([
    ...Array<string>(7).fill('learn'),
    'see',
    'see',
    'check',
    'recap',
  ])
})
