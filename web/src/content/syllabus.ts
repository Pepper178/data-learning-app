// Syllabus structure: titles, lesson counts and sources for all 19 components.
// Until task 12 writes each component's outline in content/<syllabus>/<id>/component.yaml,
// this fixture is the source of truth; lessons that already exist in content/ (loaded
// through virtual:content) replace their numbered placeholder.
import { contentIndex, type ContentLessonSummary } from 'virtual:content'

export type SyllabusId = 'de' | 'ops'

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
}

export interface ComponentInfo {
  id: string
  code: string
  syllabus: SyllabusId
  title: string
  lessonCount: number
  source: Source
}

export interface SyllabusInfo {
  id: SyllabusId
  title: string
  summary: string
  path: `/${SyllabusId}`
}

export const syllabi: readonly SyllabusInfo[] = [
  {
    id: 'de',
    title: 'Data Engineering',
    summary:
      'Storage, modeling, file and table formats, query engines, orchestration and streaming, from how each works inside to how to run it.',
    path: '/de',
  },
  {
    id: 'ops',
    title: 'DataOps',
    summary:
      'Linux, Git, containers, Kubernetes, GitOps, observability, security and data quality: the practice of running data platforms.',
    path: '/ops',
  },
]

export const components: readonly ComponentInfo[] = [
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
    id: 'de3-mongodb',
    code: 'DE3',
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
    code: 'DE4',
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
    code: 'DE5',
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
    code: 'DE6',
    syllabus: 'de',
    title: 'Spark',
    lessonCount: 8,
    source: {
      id: 'learning-spark-2e',
      title: 'Learning Spark, 2nd ed.',
      edition: '2020, Spark 3.0',
      url: 'https://pages.databricks.com/202003-US-EB-Learning-Spark-2nd-Edition_01_Downloadpage.html',
    },
  },
  {
    id: 'de7-trino',
    code: 'DE7',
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
    code: 'DE8',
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
    code: 'DE9',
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
    code: 'DE10',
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
    code: 'DE11',
    syllabus: 'de',
    title: 'Distributed data and system design',
    lessonCount: 6,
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
    lessonCount: 7,
    source: {
      id: 'k8s-patterns-2e',
      title: 'Kubernetes Patterns, 2nd ed.',
      edition: '2023',
      url: 'https://developers.redhat.com/e-books/kubernetes-patterns-second-edition',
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
]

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

/** Lessons of a component in order: real ones from content/, placeholders for the rest. */
export function lessonsOf(component: ComponentInfo): LessonInfo[] {
  const written = new Map<number, ContentLessonSummary>()
  for (const l of contentIndex.find((c) => c.id === component.id)?.lessons ?? []) {
    written.set(lessonNumber(l.id), l)
  }
  return Array.from({ length: component.lessonCount }, (_, i) => {
    const number = i + 1
    const real = written.get(number)
    if (real)
      return { id: real.id, number, title: real.title, minutes: real.minutes, available: true }
    const nn = String(number).padStart(2, '0')
    return {
      id: `${component.id}/${nn}-lesson`,
      number,
      title: `Lesson ${number}`,
      available: false,
    }
  })
}

export function findSource(id: string): Source | undefined {
  return components.find((c) => c.source.id === id)?.source
}

export function findLesson(
  lessonId: string | undefined,
): { component: ComponentInfo; lesson: LessonInfo } | undefined {
  if (!lessonId) return undefined
  const [componentId] = lessonId.split('/')
  const component = findComponent(componentId)
  if (!component) return undefined
  const lesson = lessonsOf(component).find((l) => l.id === lessonId)
  return lesson ? { component, lesson } : undefined
}
