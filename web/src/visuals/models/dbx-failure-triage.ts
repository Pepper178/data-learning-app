// Five symptoms on Databricks compute and where each points. From the Databricks docs: the
// compute event log shows lifecycle events (creation, termination); notebook-scoped %pip
// libraries take precedence over compute-scoped and built-in ones; the Spark UI stage page
// shows spill and task-time spread; AQE splits skewed partitions only in joins. Driver
// out-of-memory from collect() or toPandas() is general Spark behaviour: those calls bring
// every row to the driver.
export type Symptom = 'start' | 'library' | 'driver' | 'executor' | 'spill'

export interface Triage {
  lookIn: string
  cause: string
  fix: string
  why: string
  code: string[]
}

export const TRIAGE: Record<Symptom, Triage> = {
  start: {
    lookIn: 'compute event log',
    cause: 'network, quota or init script',
    fix: 'read the termination reason',
    why: 'The cluster never reached Running, so there are no Spark logs yet. The event log records each lifecycle step and the reason the compute was terminated',
    code: [
      '# Compute > your cluster',
      '#   > Event log tab',
      '# open the TERMINATING row,',
      '#   JSON tab: termination reason',
    ],
  },
  library: {
    lookIn: 'notebook output',
    cause: 'version conflict',
    fix: 'pin a compatible version',
    why: 'A notebook-scoped %pip install overrides the version built into the runtime for this notebook only. If another package needs the old version, imports break. Pin a version that works with both, then restart Python',
    code: [
      '%pip install pandas==2.2.3',
      '',
      '# reload Python so the new',
      '# version is the one imported',
      'dbutils.library.restartPython()',
    ],
  },
  driver: {
    lookIn: 'driver logs',
    cause: 'collect() of a big result',
    fix: 'keep the data distributed',
    why: 'collect() and toPandas() copy every row to the driver. With millions of rows the driver runs out of memory and restarts. Write the result to a table, or bring back only an aggregate or a sample',
    code: [
      '# all rows to the driver:',
      '# rows = big_df.collect()',
      '',
      '(big_df.write.mode("overwrite")',
      '  .saveAsTable("main.tmp.out"))',
      'big_df.limit(20).toPandas()',
    ],
  },
  executor: {
    lookIn: 'Spark UI stage page',
    cause: 'one huge partition',
    fix: 'spread the hot key',
    why: 'Most tasks finish but one fails with out of memory: its partition holds far more data, often a skewed key. AQE splits skewed partitions in joins, not in a groupBy, so salt the key or filter the hot value',
    code: [
      'salted = df.withColumn("salt",',
      '  (F.rand() * 8).cast("int"))',
      'part = (salted',
      '  .groupBy("customer_id", "salt")',
      '  .agg(F.sum("amount")',
      '       .alias("s")))',
      'total = (part',
      '  .groupBy("customer_id")',
      '  .agg(F.sum("s")))',
    ],
  },
  spill: {
    lookIn: 'Spark UI stage page',
    cause: 'partitions too big',
    fix: 'more, smaller partitions',
    why: 'Spill (Disk) means tasks ran out of execution memory and wrote to disk, which is slow. Smaller partitions fit in memory: let Databricks size them, or raise the count',
    code: ['spark.conf.set(', '  "spark.sql.shuffle.partitions",', '  "auto")'],
  },
}

export const SYMPTOMS: { value: Symptom; label: string }[] = [
  { value: 'start', label: 'Cluster never starts' },
  { value: 'library', label: 'ImportError after %pip' },
  { value: 'driver', label: 'Driver restarts' },
  { value: 'executor', label: 'One task OOM' },
  { value: 'spill', label: 'Large disk spill' },
]
