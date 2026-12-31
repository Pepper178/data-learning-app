// Syllabus structure: titles, lesson counts and sources for all components.
// The order of this list is the order on the pages; the number in an id says nothing about it.
// Until task 12 writes each component's outline in content/<syllabus>/<id>/component.yaml,
// this fixture is the source of truth; lessons that already exist in content/ (loaded
// through virtual:content) replace their numbered placeholder.
import { contentIndex, type ContentLessonSummary } from 'virtual:content'

export type { SyllabusId } from './syllabus-ids'
import type { SyllabusId } from './syllabus-ids'

export interface Source {
  id: string
  title: string
  edition: string
  url: string
}

export interface LessonInfo {
  id: string
  number: number
  title: string
  /** Present once the lesson exists in content/. */
  minutes?: number
  available: boolean
  /** Set when the lesson belongs to another component and is shown in this one. */
  shared?: { home: string; note: string }
}

export interface ComponentInfo {
  id: string
  code: string
  syllabus: SyllabusId
  title: string
  lessonCount: number
  source: Source
  /** Official docs, when lessons are checked against them as well as the book. */
  docs?: Source
}

export interface FinalInfo {
  /** "Final test", or "Mock exam" when it imitates a real certification exam. */
  name: string
  questions: number
  /** Bank size before the test is complete (content guide § 3.5: three attempts without repeats). */
  bankTarget: number
  /** One sentence on how it is drawn. */
  about: string
}

const FINAL_TEST: FinalInfo = {
  name: 'Final test',
  questions: 50,
  bankTarget: 150,
  about: '50 real-case questions, drawn fresh for every attempt.',
}

export interface SyllabusInfo {
  id: SyllabusId
  title: string
  /** Label in the app bar tabs (fits 360 px with the others). */
  short: string
  /** The syllabus's final test as the pages describe it. */
  final: FinalInfo
  summary: string
  path: `/${SyllabusId}`
}

export const syllabi: readonly SyllabusInfo[] = [
  {
    id: 'de',
    title: 'Data Engineering',
    short: 'Data Engineering',
    final: FINAL_TEST,
    summary:
      'Storage, modeling, file and table formats, query engines, orchestration and streaming, from how each works inside to how to run it.',
    path: '/de',
  },
  {
    id: 'ops',
    title: 'DataOps',
    short: 'DataOps',
    final: FINAL_TEST,
    summary:
      'Linux, Git, containers, Kubernetes, GitOps, observability, security and data quality: the practice of running data platforms.',
    path: '/ops',
  },
  {
    id: 'dbx',
    title: 'Databricks Data Engineer Associate prep',
    short: 'Databricks',
    final: {
      name: 'Mock exam',
      questions: 45,
      bankTarget: 155,
      about:
        '45 real-case questions weighted like the exam’s seven sections, with an optional 90-minute timer.',
    },
    summary:
      'The seven sections of the Databricks Certified Data Engineer Associate exam: platform, ingestion, transformation, Lakeflow Jobs, CI/CD, troubleshooting and governance, with a 45-question mock exam.',
    path: '/dbx',
  },
]

/** Shown on the dbx syllabus page and /sources. */
export const DBX_DISCLAIMER =
  'Not affiliated with or endorsed by Databricks. Databricks and its product names are trademarks of their owners.'
/** The exam guide this section matches; update it when the guide changes (task 14 § 8). */
export const DBX_EXAM_GUIDE = {
  updated: '2026-08-06',
  url: 'https://www.databricks.com/learn/certification/data-engineer-associate',
}

const DATABRICKS_DOCS: Source = {
  id: 'databricks-docs',
  title: 'Databricks documentation',
  edition: 'current',
  url: 'https://docs.databricks.com',
}

const dbx = (id: string, code: string, title: string, lessonCount: number): ComponentInfo => ({
  id,
  code,
  syllabus: 'dbx',
  title,
  lessonCount,
  source: DATABRICKS_DOCS,
})

export const components: readonly ComponentInfo[] = (
  [
    {
      id: 'de1-postgres',
      code: 'DE1',
      syllabus: 'de',
      title: 'SQL and PostgreSQL internals',
      lessonCount: 6,
      source: {
        id: 'postgres-14-internals',
        title: 'PostgreSQL 14 Internals, E. Rogov',
        edition: '2023',
        url: 'https://postgrespro.com/community/books/internals',
      },
    },
    {
      id: 'de2-modeling',
      code: 'DE2',
      syllabus: 'de',
      title: 'Data modeling',
      lessonCount: 6,
      source: {
        id: 'kimball-techniques',
        title: 'Kimball Dimensional Modeling Techniques',
        edition: 'DW Toolkit 3rd ed.',
        url: 'https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling/',
      },
    },
    {
      id: 'de12-python',
      code: 'DE3',
      syllabus: 'de',
      title: 'Python for data engineering',
      lessonCount: 12,
      source: {
        id: 'python-docs',
        title: 'Python documentation',
        edition: '3.14',
        url: 'https://docs.python.org/3.14/',
      },
    },
    {
      id: 'de13-dbt',
      code: 'DE4',
      syllabus: 'de',
      title: 'dbt',
      lessonCount: 9,
      source: {
        id: 'dbt-docs',
        title: 'dbt documentation',
        edition: '1.12',
        url: 'https://docs.getdbt.com/docs/introduction',
      },
    },
    {
      id: 'de3-mongodb',
      code: 'DE5',
      syllabus: 'de',
      title: 'MongoDB and NoSQL',
      lessonCount: 6,
      source: {
        id: 'mongodb-manual',
        title: 'MongoDB Manual',
        edition: 'current',
        url: 'https://www.mongodb.com/docs/manual/',
      },
    },
    {
      id: 'de4-file-formats',
      code: 'DE6',
      syllabus: 'de',
      title: 'File formats',
      lessonCount: 7,
      source: {
        id: 'zeng-vldb-2024',
        title: 'An Empirical Evaluation of Columnar Storage Formats',
        edition: 'VLDB 2024',
        url: 'https://www.vldb.org/pvldb/vol17/p148-zeng.pdf',
      },
    },
    {
      id: 'de5-duckdb',
      code: 'DE7',
      syllabus: 'de',
      title: 'DuckDB',
      lessonCount: 4,
      source: {
        id: 'duckdb-in-action',
        title: 'DuckDB in Action',
        edition: '2024',
        url: 'https://motherduck.com/duckdb-book-brief/',
      },
    },
    {
      id: 'de6-spark',
      code: 'DE8',
      syllabus: 'de',
      title: 'Spark',
      lessonCount: 14,
      source: {
        id: 'learning-spark-2e',
        title: 'Learning Spark, 2nd ed.',
        edition: '2020, Spark 3.0',
        url: 'https://pages.databricks.com/202003-US-EB-Learning-Spark-2nd-Edition_01_Downloadpage.html',
      },
    },
    {
      id: 'de7-trino',
      code: 'DE9',
      syllabus: 'de',
      title: 'Trino',
      lessonCount: 6,
      source: {
        id: 'trino-tdg-2e',
        title: 'Trino: The Definitive Guide, 2nd ed.',
        edition: '2022',
        url: 'https://www.starburst.io/info/oreilly-trino-guide/',
      },
    },
    {
      id: 'de8-table-formats',
      code: 'DE10',
      syllabus: 'de',
      title: 'Iceberg table format and lakehouse',
      lessonCount: 6,
      source: {
        id: 'iceberg-tdg',
        title: 'Apache Iceberg: The Definitive Guide',
        edition: '2024',
        url: 'https://www.dremio.com/guides/apache-iceberg-the-definitive-guide/',
      },
    },
    {
      id: 'de9-airflow',
      code: 'DE11',
      syllabus: 'de',
      title: 'Orchestration with Airflow',
      lessonCount: 7,
      source: {
        id: 'airflow-pipelines-2e',
        title: 'Data Pipelines with Apache Airflow, 2nd ed.',
        edition: '2026, Airflow 3',
        url: 'https://www.astronomer.io/ebooks/data-pipelines-airflow/',
      },
    },
    {
      id: 'de10-streaming',
      code: 'DE12',
      syllabus: 'de',
      title: 'Streaming and CDC',
      lessonCount: 6,
      source: {
        id: 'kafka-tdg-2e',
        title: 'Kafka: The Definitive Guide, 2nd ed.',
        edition: '2021',
        url: 'https://www.confluent.io/resources/kafka-the-definitive-guide-v2/',
      },
    },
    {
      id: 'de11-distributed',
      code: 'DE13',
      syllabus: 'de',
      title: 'Distributed data and system design',
      lessonCount: 7,
      source: {
        id: 'distributed-systems-4e',
        title: 'Distributed Systems, 4th ed., van Steen and Tanenbaum',
        edition: 'v4.03, 2025',
        url: 'https://www.distributed-systems.net/index.php/books/ds4/',
      },
    },
    {
      id: 'op1-linux',
      code: 'OP1',
      syllabus: 'ops',
      title: 'Linux',
      lessonCount: 6,
      source: {
        id: 'tlcl',
        title: 'The Linux Command Line, W. Shotts',
        edition: 'internet ed.',
        url: 'https://www.linuxcommand.org/tlcl.php',
      },
    },
    {
      id: 'op2-git',
      code: 'OP2',
      syllabus: 'ops',
      title: 'Git',
      lessonCount: 5,
      source: {
        id: 'pro-git-2e',
        title: 'Pro Git, 2nd ed.',
        edition: 'online ed.',
        url: 'https://git-scm.com/book/en/v2',
      },
    },
    {
      id: 'op3-containers',
      code: 'OP3',
      syllabus: 'ops',
      title: 'Containers',
      lessonCount: 6,
      source: {
        id: 'intro-docker',
        title: 'Introduction to Docker eBook, B. Iliev',
        edition: 'current',
        url: 'https://github.com/bobbyiliev/introduction-to-docker-ebook',
      },
    },
    {
      id: 'op4-kubernetes',
      code: 'OP4',
      syllabus: 'ops',
      title: 'Kubernetes',
      lessonCount: 18,
      source: {
        id: 'k8s-patterns-2e',
        title: 'Kubernetes Patterns, 2nd ed.',
        edition: '2023',
        url: 'https://developers.redhat.com/e-books/kubernetes-patterns-second-edition',
      },
      docs: {
        id: 'k8s-docs',
        title: 'Kubernetes documentation',
        edition: '1.37',
        url: 'https://v1-37.docs.kubernetes.io/docs/home/',
      },
    },
    {
      id: 'op5-gitops',
      code: 'OP5',
      syllabus: 'ops',
      title: 'CI/CD and GitOps',
      lessonCount: 6,
      source: {
        id: 'gitops-cookbook',
        title: 'GitOps Cookbook',
        edition: '2023',
        url: 'https://developers.redhat.com/e-books/gitops-cookbook',
      },
    },
    {
      id: 'op6-observability',
      code: 'OP6',
      syllabus: 'ops',
      title: 'Observability and SRE',
      lessonCount: 6,
      source: {
        id: 'sre-workbook',
        title: 'The Site Reliability Workbook',
        edition: '2018',
        url: 'https://sre.google/books/',
      },
    },
    {
      id: 'op7-security',
      code: 'OP7',
      syllabus: 'ops',
      title: 'Security and governance',
      lessonCount: 6,
      source: {
        id: 'bsrs',
        title: 'Building Secure and Reliable Systems',
        edition: '2020',
        url: 'https://sre.google/books/',
      },
    },
    {
      id: 'op8-dataops',
      code: 'OP8',
      syllabus: 'ops',
      title: 'DataOps practice and data quality',
      lessonCount: 5,
      source: {
        id: 'dataops-cookbook-3e',
        title: 'The DataOps Cookbook, 3rd ed.',
        edition: '2023',
        url: 'https://datakitchen.io/the-dataops-cookbook/',
      },
    },
    dbx('dbx1-platform', 'DBX1', 'Databricks platform and compute', 6),
    dbx('dbx2-ingestion', 'DBX2', 'Data ingestion and loading', 7),
    dbx('dbx3-transform', 'DBX3', 'Data transformation and modeling', 9),
    dbx('dbx4-jobs', 'DBX4', 'Lakeflow Jobs', 7),
    dbx('dbx5-cicd', 'DBX5', 'CI/CD with Git folders and bundles', 5),
    dbx('dbx6-troubleshoot', 'DBX6', 'Troubleshooting, monitoring and optimization', 7),
    dbx('dbx7-governance', 'DBX7', 'Governance and security with Unity Catalog', 6),
  ] satisfies ComponentInfo[]
).map((c): ComponentInfo => {
  // Once a component.yaml exists, its lesson list is the truth for the count.
  const listed = contentIndex.find((x) => x.id === c.id)?.lessonIds.length
  return listed ? { ...c, lessonCount: listed } : c
})

export function getSyllabus(id: SyllabusId): SyllabusInfo {
  const found = syllabi.find((s) => s.id === id)
  if (!found) throw new Error(`Unknown syllabus ${id}`)
  return found
}

export function componentsOf(syllabus: SyllabusId): ComponentInfo[] {
  return components.filter((c) => c.syllabus === syllabus)
}

export function findComponent(id: string | undefined): ComponentInfo | undefined {
  return components.find((c) => c.id === id)
}

function lessonNumber(lessonId: string): number {
  return Number(/\/(\d{2})-/.exec(lessonId)?.[1] ?? 0)
}

/**
 * Lessons of a component in order. With a component.yaml, its `lessons` list decides the
 * order (shared lessons of other components included); placeholders fill the rest of
 * the planned count.
 */
export function lessonsOf(component: ComponentInfo): LessonInfo[] {
  const entry = contentIndex.find((c) => c.id === component.id)
  const written = new Map<string, ContentLessonSummary>()
  for (const c of contentIndex) for (const l of c.lessons) written.set(l.id, l)
  const listed = entry?.lessonIds ?? []
  const out: LessonInfo[] = listed.map((id, i) => {
    const real = written.get(id)
    const note = entry?.shared[id]
    const shared = note !== undefined ? { home: id.split('/')[0] ?? '', note } : undefined
    return {
      id,
      number: i + 1,
      title: real?.title ?? entry?.planned[id] ?? `Lesson ${i + 1}`,
      ...(real && { minutes: real.minutes }),
      available: !!real,
      ...(shared && { shared }),
    }
  })
  const taken = new Set(out.filter((l) => !l.shared).map((l) => lessonNumber(l.id)))
  for (let number = out.length + 1; number <= component.lessonCount; number++) {
    let n = number
    while (taken.has(n)) n++
    taken.add(n)
    const nn = String(n).padStart(2, '0')
    out.push({
      id: `${component.id}/${nn}-lesson`,
      number,
      title: `Lesson ${number}`,
      available: false,
    })
  }
  return out
}

export function findSource(id: string): Source | undefined {
  return components.flatMap((c) => [c.source, ...(c.docs ? [c.docs] : [])]).find((s) => s.id === id)
}

/**
 * A lesson and the component it is shown in. `inComponent` picks a component that shares
 * the lesson (e.g. /l/de6-spark/04-joins?in=dbx3-transform); otherwise its own component.
 */
export function findLesson(
  lessonId: string | undefined,
  inComponent?: string | null,
): { component: ComponentInfo; lesson: LessonInfo } | undefined {
  if (!lessonId) return undefined
  const host = inComponent ? findComponent(inComponent) : undefined
  if (host) {
    const lesson = lessonsOf(host).find((l) => l.id === lessonId)
    if (lesson) return { component: host, lesson }
  }
  const [componentId] = lessonId.split('/')
  const component = findComponent(componentId)
  if (!component) return undefined
  const lesson = lessonsOf(component).find((l) => l.id === lessonId)
  return lesson ? { component, lesson } : undefined
}

/** Link to a lesson as shown in a component: shared lessons carry ?in=<component>. */
export function lessonHref(lesson: LessonInfo, component: ComponentInfo): string {
  return lesson.shared ? `/l/${lesson.id}?in=${component.id}` : `/l/${lesson.id}`
}

/** Whether a component offers a practice panel instead of a self-lab. */
export function hasPracticeOnly(componentId: string): boolean {
  const entry = contentIndex.find((c) => c.id === componentId)
  if (entry) return entry.hasPractice && !entry.hasLab
  return findComponent(componentId)?.syllabus === 'dbx'
}
