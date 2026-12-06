import type { Cheatsheet, Exam, Lab, Question } from '../content/schema'

export function question(level: number, n: number, type: 'single' | 'multi' = 'single'): Question {
  return {
    level,
    type,
    prompt: `Level ${level} question ${n}?`,
    hint: `Hint for ${level}.${n}.`,
    options: [
      { text: `Right ${level}.${n}`, correct: true, why: `Why right ${level}.${n}.` },
      {
        text: `Also right ${level}.${n}`,
        correct: type === 'multi',
        why: `Why second ${level}.${n}.`,
      },
      { text: `Wrong ${level}.${n}`, correct: false, why: `Why wrong ${level}.${n}.` },
    ],
  }
}

export const exam: Exam = {
  questions: [1, 2, 3, 4, 5].flatMap((level) => [1, 2, 3].map((n) => question(level, n))),
}

export const lab: Lab = {
  image: 'apache/spark:3.5.4',
  steps: [
    {
      title: 'Start a Spark shell',
      purpose: 'Get an interactive session with a pinned version.',
      command: 'docker run --rm -it apache/spark:3.5.4 /opt/spark/bin/pyspark',
      expected: 'Welcome to Spark version 3.5.4',
    },
    {
      title: 'Count rows',
      purpose: 'Check the data loaded.',
      command: 'spark.range(10).count()',
      expected: '10',
    },
  ],
}

export const cheatsheet: Cheatsheet = {
  cards: [
    { title: 'Spot it', items: ['Max task time far above the median'] },
    { title: 'Fix it', items: ['Broadcast the small side', 'Salt hot keys'] },
  ],
}
