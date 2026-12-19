import { Readout } from './kit/controls'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import AirflowTaskLifecycle from './airflow-task-lifecycle'
import AirflowDataIntervals from './airflow-data-intervals'
import AirflowIdempotentRerun from './airflow-idempotent-rerun'
import AirflowTriggerRules from './airflow-trigger-rules'
import AirflowXcomSize from './airflow-xcom-size'
import AirflowSensorSlots from './airflow-sensor-slots'
import AirflowPoolSlots from './airflow-pool-slots'
import IcebergCommit from './iceberg-commit'
import IcebergPruning from './iceberg-pruning'
import IcebergSnapshotExpiry from './iceberg-snapshot-expiry'
import IcebergCowMor from './iceberg-cow-mor'
import IcebergConcurrentCommit from './iceberg-concurrent-commit'
import LakehouseMaintenance from './lakehouse-maintenance'
import K8sReconcile from './k8s-reconcile'
import K8sRequestsLimits from './k8s-requests-limits'
import K8sStatefulsetVolumes from './k8s-statefulset-volumes'
import K8sCronjobConcurrency from './k8s-cronjob-concurrency'
import K8sRollingUpdate from './k8s-rolling-update'
import K8sNetworkPolicy from './k8s-network-policy'
import K8sPodDebug from './k8s-pod-debug'
import ParquetExplorer from './parquet-explorer'
import PgBtreeLookup from './pg-btree-lookup'
import PgMvccSnapshots from './pg-mvcc-snapshots'
import PgPageLayout from './pg-page-layout'
import PgPlanEstimates from './pg-plan-estimates'
import PgVacuumHorizon from './pg-vacuum-horizon'
import PgWalCheckpoint from './pg-wal-checkpoint'
import { registry } from './registry'
import SparkShuffle from './spark-shuffle'
import SparkJobDag from './spark-job-dag'
import SparkCatalystPushdown from './spark-catalyst-pushdown'
import SparkPartitionSizing from './spark-partition-sizing'
import SparkJoinStrategy from './spark-join-strategy'
import SparkMemorySpill from './spark-memory-spill'
import SparkSmallFiles from './spark-small-files'
import SparkWatermark from './spark-watermark'
import SparkSkewSim from './spark-skew-sim'
import DsRequestPath from './ds-request-path'
import DsNameResolution from './ds-name-resolution'
import DsCacheWarmup from './ds-cache-warmup'
import DsReplicationLag from './ds-replication-lag'
import DsStartupOrder from './ds-startup-order'
import DsRpoTimeline from './ds-rpo-timeline'
import DsAccessPath from './ds-access-path'
import DockerLayerCache from './docker-layer-cache'
import DockerMultistage from './docker-multistage'
import DockerStopSignals from './docker-stop-signals'
import DockerNetworkReach from './docker-network-reach'
import DockerStorageLifecycle from './docker-storage-lifecycle'
import DockerHardening from './docker-hardening'
import CicdPipelineGates from './cicd-pipeline-gates'
import DbxComputeChooser from './dbx-compute-chooser'
import DbxIngestionPatterns from './dbx-ingestion-patterns'
import CopyIntoLedger from './copy-into-ledger'
import AutoLoaderSchema from './auto-loader-schema'
import DbxConnectorChooser from './dbx-connector-chooser'
import JdbcParallelRead from './jdbc-parallel-read'
import MedallionCleaning from './medallion-cleaning'
import JoinResultExplorer from './join-result-explorer'
import ExplodeArrays from './explode-arrays'
import DedupeWindow from './dedupe-window'
import SparkTuningKnobs from './spark-tuning-knobs'
import GoldObjectChooser from './gold-object-chooser'
import ExpectationsFlow from './expectations-flow'
import { code as medallionCode } from './models/medallion-cleaning'
import { code as joinCode } from './models/join-result-explorer'
import { code as explodeCode } from './models/explode-arrays'
import { code as dedupeCode } from './models/dedupe-window'
import { code as tuningCode } from './models/spark-tuning-knobs'
import { code as goldCode } from './models/gold-object-chooser'
import { code as expectationsCode } from './models/expectations-flow'
import LakeflowJobDag from './lakeflow-job-dag'
import JobTriggerTimeline from './job-trigger-timeline'
import { code as jobDagCode } from './models/lakeflow-job-dag'
import { code as triggerCode } from './models/job-trigger-timeline'
import GitFolderFlow from './git-folder-flow'
import BundleTargets from './bundle-targets'
import BundleCiPipeline from './bundle-ci-pipeline'
import { CODE as gitFlowCode } from './models/git-folder-flow'
import { CODE as bundleCode } from './models/bundle-targets'
import { code as ciCode } from './models/bundle-ci-pipeline'
import JobRunHistory from './job-run-history'
import LiquidClustering from './liquid-clustering'
import DbxFailureTriage from './dbx-failure-triage'
import UcHierarchy from './uc-hierarchy'
import ManagedVsExternal from './managed-vs-external'
import UcGrantInheritance from './uc-grant-inheritance'
import RowFilterMask from './row-filter-mask'
import { CODE as runHistoryCode } from './models/job-run-history'
import { code as clusterCode } from './models/liquid-clustering'
import { TRIAGE } from './models/dbx-failure-triage'
import { LEVELS as UC_LEVELS } from './models/uc-hierarchy'
import { outcome as tableOutcome } from './models/managed-vs-external'
import { access as grantAccess } from './models/uc-grant-inheritance'
import { code as policyCode } from './models/row-filter-mask'
import DbxPlatformPlanes from './dbx-platform-planes'
import DeltaLogVersions from './delta-log-versions'
import GitopsReconcileLoop from './gitops-reconcile-loop'
import HelmValuesLayers from './helm-values-layers'
import KustomizeOverlays from './kustomize-overlays'
import ArgocdSyncWaves from './argocd-sync-waves'
import GitopsRollback from './gitops-rollback'

const real = [
  ['spark-shuffle', SparkShuffle],
  ['spark-skew-sim', SparkSkewSim],
  ['parquet-explorer', ParquetExplorer],
  ['pg-page-layout', PgPageLayout],
  ['pg-wal-checkpoint', PgWalCheckpoint],
  ['pg-mvcc-snapshots', PgMvccSnapshots],
  ['pg-vacuum-horizon', PgVacuumHorizon],
  ['pg-btree-lookup', PgBtreeLookup],
  ['pg-plan-estimates', PgPlanEstimates],
  ['spark-job-dag', SparkJobDag],
  ['spark-catalyst-pushdown', SparkCatalystPushdown],
  ['spark-partition-sizing', SparkPartitionSizing],
  ['spark-join-strategy', SparkJoinStrategy],
  ['spark-memory-spill', SparkMemorySpill],
  ['spark-small-files', SparkSmallFiles],
  ['spark-watermark', SparkWatermark],
  ['airflow-task-lifecycle', AirflowTaskLifecycle],
  ['airflow-data-intervals', AirflowDataIntervals],
  ['airflow-idempotent-rerun', AirflowIdempotentRerun],
  ['airflow-trigger-rules', AirflowTriggerRules],
  ['airflow-xcom-size', AirflowXcomSize],
  ['airflow-sensor-slots', AirflowSensorSlots],
  ['airflow-pool-slots', AirflowPoolSlots],
  ['iceberg-commit', IcebergCommit],
  ['iceberg-pruning', IcebergPruning],
  ['iceberg-snapshot-expiry', IcebergSnapshotExpiry],
  ['iceberg-cow-mor', IcebergCowMor],
  ['iceberg-concurrent-commit', IcebergConcurrentCommit],
  ['lakehouse-maintenance', LakehouseMaintenance],
  ['k8s-reconcile', K8sReconcile],
  ['k8s-requests-limits', K8sRequestsLimits],
  ['k8s-statefulset-volumes', K8sStatefulsetVolumes],
  ['k8s-cronjob-concurrency', K8sCronjobConcurrency],
  ['k8s-rolling-update', K8sRollingUpdate],
  ['k8s-network-policy', K8sNetworkPolicy],
  ['k8s-pod-debug', K8sPodDebug],
  ['ds-request-path', DsRequestPath],
  ['ds-name-resolution', DsNameResolution],
  ['ds-cache-warmup', DsCacheWarmup],
  ['ds-replication-lag', DsReplicationLag],
  ['ds-startup-order', DsStartupOrder],
  ['ds-rpo-timeline', DsRpoTimeline],
  ['ds-access-path', DsAccessPath],
  ['docker-layer-cache', DockerLayerCache],
  ['docker-multistage', DockerMultistage],
  ['docker-stop-signals', DockerStopSignals],
  ['docker-network-reach', DockerNetworkReach],
  ['docker-storage-lifecycle', DockerStorageLifecycle],
  ['docker-hardening', DockerHardening],
  ['cicd-pipeline-gates', CicdPipelineGates],
  ['gitops-reconcile-loop', GitopsReconcileLoop],
  ['helm-values-layers', HelmValuesLayers],
  ['kustomize-overlays', KustomizeOverlays],
  ['argocd-sync-waves', ArgocdSyncWaves],
  ['gitops-rollback', GitopsRollback],
  ['dbx-platform-planes', DbxPlatformPlanes],
  ['delta-log-versions', DeltaLogVersions],
  ['dbx-compute-chooser', DbxComputeChooser],
  ['dbx-ingestion-patterns', DbxIngestionPatterns],
  ['copy-into-ledger', CopyIntoLedger],
  ['auto-loader-schema', AutoLoaderSchema],
  ['dbx-connector-chooser', DbxConnectorChooser],
  ['jdbc-parallel-read', JdbcParallelRead],
  ['medallion-cleaning', MedallionCleaning],
  ['join-result-explorer', JoinResultExplorer],
  ['explode-arrays', ExplodeArrays],
  ['dedupe-window', DedupeWindow],
  ['spark-tuning-knobs', SparkTuningKnobs],
  ['gold-object-chooser', GoldObjectChooser],
  ['expectations-flow', ExpectationsFlow],
  ['lakeflow-job-dag', LakeflowJobDag],
  ['job-trigger-timeline', JobTriggerTimeline],
  ['git-folder-flow', GitFolderFlow],
  ['bundle-targets', BundleTargets],
  ['bundle-ci-pipeline', BundleCiPipeline],
  ['job-run-history', JobRunHistory],
  ['liquid-clustering', LiquidClustering],
  ['dbx-failure-triage', DbxFailureTriage],
  ['uc-hierarchy', UcHierarchy],
  ['managed-vs-external', ManagedVsExternal],
  ['uc-grant-inheritance', UcGrantInheritance],
  ['row-filter-mask', RowFilterMask],
] as const

describe.each(real)('%s', (id, Component) => {
  test('is a named figure with its text alternative and no serious axe issues', async () => {
    const { container } = render(<Component />)
    const figure = screen.getByRole('figure', { name: registry[id].title })
    expect(figure).toHaveAccessibleDescription(registry[id].description)
    expect(await seriousViolations(container)).toEqual([])
  })
})

test('spark-shuffle steps from rows to totals', async () => {
  const user = userEvent.setup()
  render(<SparkShuffle />)
  expect(screen.getByText('rows in stage 1')).toBeInTheDocument()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  const reduce0 = screen.getByRole('region', { name: 'Reduce task 0' })
  expect(within(reduce0).getByText('VN = 8')).toBeInTheDocument()
  expect(screen.getByText('final totals')).toBeInTheDocument()
})

test('spark-skew-sim: the AQE toggle splits task 0', async () => {
  const user = userEvent.setup()
  render(<SparkSkewSim />)
  expect(screen.getByText('12 min 0 s', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'AQE skew join' }))
  expect(screen.getByText('Task 0d')).toBeInTheDocument()
  expect(screen.getByText('3 min 0 s', { selector: '.readout__value' })).toBeInTheDocument()
})

test('parquet-explorer: random order reads far more than sorted', async () => {
  const user = userEvent.setup()
  render(<ParquetExplorer />)
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  const before = screen.getAllByText(/ (KB|MB)$/, { selector: '.readout__value' })[0]?.textContent
  await user.click(screen.getByRole('radio', { name: /random/i }))
  const after = screen.getAllByText(/ (KB|MB)$/, { selector: '.readout__value' })[0]?.textContent
  expect(after).not.toBe(before)
})

async function forward(user: ReturnType<typeof userEvent.setup>, times: number) {
  for (let i = 0; i < times; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
}

function readout(label: string): string | null | undefined {
  return screen.getByText(label, { selector: '.readout__label' }).previousElementSibling
    ?.textContent
}

test('pg-page-layout: an update leaves a dead tuple that vacuum turns into a redirect', async () => {
  const user = userEvent.setup()
  render(<PgPageLayout />)
  expect(readout('free on the page')).toBe('8,168 B')
  await forward(user, 2)
  expect(readout('dead tuples')).toBe('1')
  expect(readout('free on the page')).toBe('7,672 B')
  await forward(user, 2)
  expect(readout('dead tuples')).toBe('0')
  expect(screen.getByText('2 → 4')).toBeInTheDocument()
})

test('pg-wal-checkpoint: with synchronous_commit off the crash loses a commit', async () => {
  const user = userEvent.setup()
  render(<PgWalCheckpoint />)
  await forward(user, 6)
  expect(readout('committed changes lost')).toBe('0')
  await user.click(screen.getByRole('button', { name: 'synchronous_commit = off' }))
  expect(readout('committed changes lost')).toBe('1')
})

test('pg-mvcc-snapshots: Repeatable Read keeps the first snapshot and fails the update', async () => {
  const user = userEvent.setup()
  render(<PgMvccSnapshots />)
  await forward(user, 2)
  expect(readout("T1's last statement")).toBe('qty = 9')
  await user.click(screen.getByRole('radio', { name: 'Repeatable Read' }))
  expect(readout("T1's last statement")).toBe('qty = 10')
  await forward(user, 1)
  expect(readout("T1's last statement")).toBe('serialization error')
})

test('pg-vacuum-horizon: an idle transaction stops vacuum from removing anything', async () => {
  const user = userEvent.setup()
  render(<PgVacuumHorizon />)
  expect(readout('dead tuples vacuum must keep')).toBe('0')
  expect(readout('table size')).toBe('450 MB')
  await user.click(screen.getByRole('button', { name: 'Idle transaction open' }))
  expect(readout('dead tuples vacuum must keep')).toBe('3 M')
  expect(readout('table size')).toBe('750 MB')
})

test('pg-btree-lookup: INCLUDE turns 5 page reads into 4', async () => {
  const user = userEvent.setup()
  render(<PgBtreeLookup />)
  await forward(user, 5)
  expect(readout('heap pages read')).toBe('1')
  await user.click(screen.getByRole('button', { name: 'Index includes total' }))
  expect(readout('heap pages read')).toBe('0')
  expect(readout('plan node')).toBe('Index Only Scan')
})

test('pg-plan-estimates: fresh statistics switch the nested loop to a hash join', async () => {
  const user = userEvent.setup()
  render(<PgPlanEstimates />)
  expect(readout('join chosen')).toBe('Nested Loop')
  await user.click(screen.getByRole('radio', { name: 'After ANALYZE' }))
  expect(readout('join chosen')).toBe('Hash Join')
  expect(readout('runtime')).toBe('11 s')
})

test('spark-job-dag: nothing runs until the action', async () => {
  const user = userEvent.setup()
  render(<SparkJobDag />)
  await forward(user, 3)
  expect(readout('stages run')).toBe('0')
  await forward(user, 1)
  expect(readout('stages run')).toBe('2')
  expect(readout('tasks run')).toBe('16,001')
})

test('spark-catalyst-pushdown: a Python UDF filter reads every folder', async () => {
  const user = userEvent.setup()
  render(<SparkCatalystPushdown />)
  expect(readout('date folders read')).toBe('1 of 730')
  await user.click(screen.getByRole('radio', { name: 'Python UDF' }))
  expect(readout('date folders read')).toBe('730 of 730')
  expect(screen.getByText(/ArrowEvalPython/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Select 2 columns' }))
  expect(readout('bytes read, at most')).toBe('300 GB')
})

test('spark-partition-sizing: AQE cannot split the backfill tasks', async () => {
  const user = userEvent.setup()
  render(<SparkPartitionSizing />)
  await user.click(screen.getByRole('radio', { name: 'Backfill, 600 GB' }))
  await user.click(screen.getByRole('button', { name: 'AQE coalescing' }))
  expect(readout('data per task')).toBe('3.0 GB')
  expect(readout('task size')).toBe('spill risk')
})

test('spark-join-strategy: a broadcast hint on 40 GB fails the job', async () => {
  const user = userEvent.setup()
  render(<SparkJoinStrategy />)
  expect(readout('join strategy')).toBe('BroadcastHashJoin')
  const slider = screen.getByRole('slider', { name: 'Smaller side' })
  fireEvent.change(slider, { target: { value: '3' } })
  expect(readout('join strategy')).toBe('SortMergeJoin')
  await user.click(screen.getByRole('button', { name: 'broadcast() hint' }))
  expect(readout('join strategy')).toBe('job fails')
})

test('spark-memory-spill: caching takes memory from the sorts', async () => {
  const user = userEvent.setup()
  render(<SparkMemorySpill />)
  expect(readout('execution memory per task')).toBe('1.2 GB')
  await user.click(screen.getByRole('button', { name: 'Cache customers' }))
  expect(readout('execution memory per task')).toBe('0.6 GB')
})

test('spark-small-files: repartition by date turns 12,000 files into 30', async () => {
  const user = userEvent.setup()
  render(<SparkSmallFiles />)
  expect(readout('files written')).toBe('12,000')
  await user.click(screen.getByRole('radio', { name: 'Repartition by date' }))
  expect(readout('files written')).toBe('30')
})

test('spark-watermark: a late event is dropped only with a watermark', async () => {
  const user = userEvent.setup()
  render(<SparkWatermark />)
  await forward(user, 2)
  expect(readout('late events dropped')).toBe('1')
  expect(readout('watermark')).toBe('12:03')
  await user.click(screen.getByRole('button', { name: 'Watermark 10 minutes' }))
  expect(readout('late events dropped')).toBe('0')
  expect(readout('windows in state')).toBe('4')
})

test('airflow-task-lifecycle: a failing load leaves report upstream_failed', async () => {
  const user = userEvent.setup()
  render(<AirflowTaskLifecycle />)
  await user.click(screen.getByRole('button', { name: 'Make load fail' }))
  await forward(user, 8)
  expect(readout('load state')).toBe('failed')
  expect(readout('report state')).toBe('upstream_failed')
})

test('airflow-idempotent-rerun: append doubles the day, a transaction does not', async () => {
  const user = userEvent.setup()
  render(<AirflowIdempotentRerun />)
  await forward(user, 3)
  expect(readout('rows readers see')).toBe('2,400')
  await user.click(screen.getByRole('radio', { name: 'One transaction' }))
  expect(readout('rows readers see')).toBe('1,200')
})

test('airflow-trigger-rules: a skipped branch skips all_success but not the join rule', async () => {
  const user = userEvent.setup()
  render(<AirflowTriggerRules />)
  expect(readout('downstream task')).toBe('skipped')
  await user.click(screen.getByRole('radio', { name: 'none_failed_min_one_success' }))
  expect(readout('downstream task')).toBe('runs')
})

test('airflow-sensor-slots: deferrable frees every slot', async () => {
  const user = userEvent.setup()
  render(<AirflowSensorSlots />)
  expect(readout('slots free for other DAGs')).toBe('4')
  await user.click(screen.getByRole('radio', { name: 'Deferrable' }))
  expect(readout('slots free for other DAGs')).toBe('24')
})

test('airflow-pool-slots: the pool of 10 holds 26 tasks', () => {
  render(<AirflowPoolSlots />)
  expect(readout('running')).toBe('10')
  expect(readout('limit that holds them')).toBe('the pool')
  fireEvent.change(screen.getByRole('slider', { name: 'Pool slots' }), { target: { value: '40' } })
  expect(readout('running')).toBe('32')
  expect(readout('limit that holds them')).toBe('parallelism')
})

test('airflow-data-intervals and airflow-xcom-size explain their choices', async () => {
  const user = userEvent.setup()
  render(<AirflowXcomSize />)
  await user.click(screen.getByRole('radio', { name: 'The rows' }))
  expect(readout('metadata DB per day')).toBe('28.8 GB')
  render(<AirflowDataIntervals />)
  expect(screen.getAllByText(/\(empty\)/)).toHaveLength(4)
})

test('iceberg-commit: new files appear only at the pointer swap', async () => {
  const user = userEvent.setup()
  render(<IcebergCommit />)
  await forward(user, 4)
  expect(readout('files readers see')).toBe('2,400')
  await forward(user, 1)
  expect(readout('files readers see')).toBe('2,440')
  expect(readout('catalog pointer')).toBe('v4.metadata.json')
})

test('iceberg-pruning: a sort order takes the day from 300 files to 1', async () => {
  const user = userEvent.setup()
  render(<IcebergPruning />)
  expect(readout('files opened')).toBe('300')
  await user.click(screen.getByRole('button', { name: 'Write ordered by user_id' }))
  expect(readout('files opened')).toBe('1')
})

test('iceberg-snapshot-expiry: expiry bounds storage', async () => {
  const user = userEvent.setup()
  render(<IcebergSnapshotExpiry />)
  expect(readout('storage for a 200 GB table')).toBe('6.0 TB')
  await user.click(screen.getByRole('button', { name: 'Expire snapshots daily' }))
  expect(readout('storage for a 200 GB table')).toBe('1.0 TB')
})

test('iceberg-cow-mor: merge-on-read writes little but piles up delete files', async () => {
  const user = userEvent.setup()
  render(<IcebergCowMor />)
  expect(readout('written per update')).toBe('60 GB')
  await user.click(screen.getByRole('radio', { name: 'Merge-on-read' }))
  expect(readout('written per update')).toBe('6 MB')
  expect(readout('delete files')).toBe('840')
})

test('iceberg-concurrent-commit: a delete on the same files fails the compaction', async () => {
  const user = userEvent.setup()
  render(<IcebergConcurrentCommit />)
  await user.click(screen.getByRole('radio', { name: 'B deletes rows in 5 Dec files' }))
  await forward(user, 3)
  expect(readout('outcome')).toBe('A fails')
})

test('lakehouse-maintenance: compaction cuts the file count', async () => {
  const user = userEvent.setup()
  render(<LakehouseMaintenance />)
  expect(readout('data files')).toBe('80,640')
  await user.click(screen.getByRole('button', { name: 'Daily compaction' }))
  expect(readout('data files')).toBe('336')
})

test('k8s-reconcile: a deleted pod is replaced', async () => {
  const user = userEvent.setup()
  render(<K8sReconcile />)
  await forward(user, 1)
  expect(readout('running replicas')).toBe('2')
  await forward(user, 3)
  expect(readout('running replicas')).toBe('3')
})

test('k8s-requests-limits: BestEffort is evicted first, executors OOMKilled above the limit', () => {
  render(<K8sRequestsLimits />)
  expect(readout('notebook (BestEffort)')).toBe('Running')
  const slider = screen.getByRole('slider', { name: 'Memory each executor uses' })
  fireEvent.change(slider, { target: { value: '11' } })
  expect(readout('notebook (BestEffort)')).toBe('Evicted')
  expect(readout('postgres (Guaranteed)')).toBe('Running')
  fireEvent.change(slider, { target: { value: '13' } })
  expect(readout('2 executors (Burstable)')).toBe('OOMKilled')
})

test('k8s-statefulset-volumes: a StatefulSet member comes back with its data', async () => {
  const user = userEvent.setup()
  render(<K8sStatefulsetVolumes />)
  await forward(user, 2)
  expect(readout('its data')).toBe('lost')
  await user.click(screen.getByRole('radio', { name: 'StatefulSet' }))
  expect(readout('replacement name')).toBe('minio-1')
  expect(readout('its data')).toBe('kept')
})

test('k8s-cronjob-concurrency: Forbid skips, Allow overlaps', async () => {
  const user = userEvent.setup()
  render(<K8sCronjobConcurrency />)
  expect(readout('most runs at once')).toBe('2')
  await user.click(screen.getByRole('radio', { name: 'Forbid' }))
  expect(readout('runs skipped')).toBe('2')
})

test('k8s-rolling-update: a failing version stalls with old pods serving', async () => {
  const user = userEvent.setup()
  render(<K8sRollingUpdate />)
  await forward(user, 3)
  expect(readout('pods serving')).toBe('4 of 4')
  await user.click(screen.getByRole('button', { name: 'New version fails readiness' }))
  await forward(user, 3)
  expect(readout('pods serving')).toBe('3 of 4')
})

test('k8s-pod-debug: each symptom names its cause', async () => {
  const user = userEvent.setup()
  render(<K8sPodDebug />)
  await user.click(screen.getByRole('radio', { name: 'Restarts' }))
  expect(readout('cause')).toMatch(/limit/)
})

test('k8s-network-policy: deny all, allow one, and DNS', async () => {
  const user = userEvent.setup()
  render(<K8sNetworkPolicy />)
  expect(readout('connections allowed')).toBe('4 of 4')
  await user.click(screen.getByRole('button', { name: 'Deny all ingress' }))
  expect(readout('postgres accepts')).toBe('nobody')
  await user.click(screen.getByRole('button', { name: 'Allow airflow-worker → postgres' }))
  expect(readout('postgres accepts')).toBe('airflow only')
  expect(readout('connections allowed')).toBe('3 of 4')
  await user.click(screen.getByRole('radio', { name: 'Deny all' }))
  expect(readout('connections allowed')).toBe('0 of 4')
  await user.click(screen.getByRole('radio', { name: 'Cluster + DNS' }))
  expect(readout('connections allowed')).toBe('2 of 4')
  await user.click(screen.getByRole('button', { name: 'CNI enforces policies' }))
  expect(readout('connections allowed')).toBe('4 of 4')
})

test('ds-request-path: stopping silo breaks dashboards and dbt but not the Airflow UI', async () => {
  const user = userEvent.setup()
  render(<DsRequestPath />)
  expect(screen.getByText('3 of 3')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'silo' }))
  expect(screen.getByText('1 of 3')).toBeInTheDocument()
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('fails at hop 6')).toBeInTheDocument()
  expect(screen.getByText(/current line/).closest('.is-current')).toHaveTextContent('silo:9000')
  await user.click(screen.getByRole('radio', { name: 'Airflow UI' }))
  expect(screen.getByText('works')).toBeInTheDocument()
  // Metabase keeps its dashboards in Postgres, so stopping Postgres breaks all three.
  await user.click(screen.getByRole('radio', { name: 'postgres' }))
  expect(screen.getByText('0 of 3')).toBeInTheDocument()
})

test('ds-name-resolution: the short name fails from a pod in another namespace', async () => {
  const user = userEvent.setup()
  render(<DsNameResolution />)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('not found')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'silo.storage' }))
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('10.43.18.7 (ClusterIP)')).toBeInTheDocument()
  expect(screen.getByText(/current line/).closest('.is-current')).toHaveTextContent('10.43.18.7')
  await user.click(screen.getByRole('radio', { name: 'Compose container' }))
  await user.click(screen.getByRole('radio', { name: 'silo' }))
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('the silo container’s IP')).toBeInTheDocument()
})

test('ds-cache-warmup: a share bigger than the cache never warms, more nodes fix it', async () => {
  const user = userEvent.setup()
  render(<DsCacheWarmup />)
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('warm')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '6 GB' }))
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('cold')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '3 CNs' }))
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('warm')).toBeInTheDocument()
  expect(screen.getByText('2 s')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Replace CNs' }))
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('cold')).toBeInTheDocument()
})

test('ds-replication-lag: async reads stale, remote_apply does not, sync blocks without a replica', async () => {
  const user = userEvent.setup()
  render(<DsReplicationLag />)
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('pending')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Sync (remote_apply)' }))
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('paid')).toBeInTheDocument()
  expect(screen.getByText(/remote_apply;/)).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Replica down' }))
  expect(screen.getByText('waits')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Async' }))
  await user.click(screen.getByRole('radio', { name: 'Primary crashes' }))
  expect(screen.getByText('yes')).toBeInTheDocument()
})

test('ds-startup-order: started races the health check; a second run needs idempotent init', async () => {
  const user = userEvent.setup()
  render(<DsStartupOrder />)
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('stuck at polaris-init')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'service_healthy' }))
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('ready')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Second make up' }))
  await user.click(screen.getByRole('button', { name: 'Idempotent init' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('stuck at polaris-init')).toBeInTheDocument()
  expect(screen.getByText(/fails if it exists/)).toBeInTheDocument()
})

test('ds-rpo-timeline: replicas copy mistakes, and on-VM backups die with the VM', async () => {
  const user = userEvent.setup()
  render(<DsRpoTimeline />)
  expect(screen.getByText('16 h')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'WAL + sync replica' }))
  expect(screen.getByText('30 s')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Bad migration' }))
  expect(screen.getByText(/applied the drop too/)).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'VM lost' }))
  expect(screen.getByText('everything')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Copy backups off the VM' }))
  expect(screen.getByText('90 min')).toBeInTheDocument()
  expect(screen.getAllByText(/current line/)).toHaveLength(2)
})

test('ds-access-path: analysts cannot read marts, leavers cannot log in, dbt can write', async () => {
  const user = userEvent.setup()
  render(<DsAccessPath />)
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('denied')).toBeInTheDocument()
  expect(screen.getByText(/current line/).closest('.is-current')).toHaveTextContent('= denied')
  await user.click(screen.getByRole('radio', { name: 'Leaver' }))
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('denied')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'dbt (Airflow)' }))
  await user.click(screen.getByRole('radio', { name: 'Write marts' }))
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('allowed')).toBeInTheDocument()
})

test('docker-layer-cache: a code change reinstalls packages only when everything is copied first', async () => {
  const user = userEvent.setup()
  render(<DockerLayerCache />)
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('47.3 s')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Dependencies first' }))
  for (let i = 0; i < 8; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('2.2 s')).toBeInTheDocument()
  // The package metadata reads README.md, so a README edit misses late, at its own COPY.
  await user.click(screen.getByRole('radio', { name: 'README.md' }))
  for (let i = 0; i < 8; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText(/^COPY README\.md/, { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Base image tag' }))
  expect(screen.getByText(/python:3\.12\.17-slim/)).toBeInTheDocument()
})

test('docker-multistage: a slim runtime stage drops the build tools and a USER drops root', async () => {
  const user = userEvent.setup()
  render(<DockerMultistage />)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('about 1155 MB')).toBeInTheDocument()
  expect(screen.getByText('gcc, make, git, curl, apt, pip, a shell, uv')).toBeInTheDocument()
  expect(screen.getByText('root (uid 0)')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Build + runtime stages' }))
  await user.click(screen.getByRole('radio', { name: 'python:3.12.16-slim' }))
  await user.click(screen.getByRole('button', { name: 'Run as a non-root user' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('about 220 MB')).toBeInTheDocument()
  expect(screen.getByText('uid 10001 (api)')).toBeInTheDocument()
  expect(screen.getByText(/COPY --from=build/)).toBeInTheDocument()
})

test('docker-stop-signals: shell form waits for SIGKILL; exec form stops cleanly', async () => {
  const user = userEvent.setup()
  render(<DockerStopSignals />)
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('10 s')).toBeInTheDocument()
  expect(screen.getByText('137')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'init: true (tini)' }))
  for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('143')).toBeInTheDocument()
  expect(screen.getByText('no')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Exec form' }))
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('0')).toBeInTheDocument()
  expect(screen.getByText('yes')).toBeInTheDocument()
})

test('docker-network-reach: the default bridge has no names; an internal network closes everything else', async () => {
  const user = userEvent.setup()
  render(<DockerNetworkReach />)
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('3 of 5')).toBeInTheDocument()
  expect(screen.getByText('yes')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'User-defined network' }))
  await user.click(screen.getByRole('radio', { name: '127.0.0.1:5432:5432' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('3 of 5')).toBeInTheDocument()
  expect(screen.getByText('no')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Internal network' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('1 of 5')).toBeInTheDocument()
  expect(screen.getByText(/internal: true/)).toBeInTheDocument()
})

test('docker-storage-lifecycle: the writable layer dies with the container; down -v takes named volumes', async () => {
  const user = userEvent.setup()
  render(<DockerStorageLifecycle />)
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('2 of 5')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Named volume' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('4 of 5')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Bind mount' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('5 of 5')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'tmpfs' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('0 of 5')).toBeInTheDocument()
})

test('docker-hardening: a root container with the socket loses the host; hardening blocks every move', async () => {
  const user = userEvent.setup()
  render(<DockerHardening />)
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('5 of 5')).toBeInTheDocument()
  expect(screen.getByText('yes')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Non-root user' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  // setuid still works without no-new-privileges, so root is back.
  expect(screen.getByText('yes')).toBeInTheDocument()
  for (const name of [
    'Read-only root',
    'Drop all capabilities',
    'No new privileges',
    'Docker socket mounted',
  ])
    await user.click(screen.getByRole('button', { name }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('0 of 5')).toBeInTheDocument()
  expect(screen.getByText('no')).toBeInTheDocument()
})

test('cicd-pipeline-gates: a red test merges without required checks; build once keeps prod on the tested image', async () => {
  const user = userEvent.setup()
  render(<CicdPipelineGates />)
  for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('merged')).toBeInTheDocument()
  expect(screen.getByText('no')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Required checks' }))
  for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('blocked')).toBeInTheDocument()
  expect(screen.getByText('no deploy')).toBeInTheDocument()
  // Build once with a failed test: nothing was built, so there is no image to deploy.
  await user.click(screen.getByRole('button', { name: 'Required checks' }))
  await user.click(screen.getByRole('button', { name: 'Build once' }))
  for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('old release')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Nothing' }))
  for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('yes')).toBeInTheDocument()
  expect(screen.getByText('prod: deployed')).toBeInTheDocument()
})

test('gitops-reconcile-loop: auto sync alone leaves drift; selfHeal and prune clear it', async () => {
  const user = userEvent.setup()
  render(<GitopsReconcileLoop />)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  // The flags ConfigMap is left and the deleted Deployment is missing.
  expect(screen.getByText('2', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'selfHeal' }))
  await user.click(screen.getByRole('button', { name: 'prune' }))
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('0', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Manual sync' }))
  expect(screen.queryByRole('button', { name: 'selfHeal' })).not.toBeInTheDocument()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('4', { selector: '.readout__value' })).toBeInTheDocument()
})

test('helm-values-layers: later files win, typos change nothing, lists are replaced', async () => {
  const user = userEvent.setup()
  render(<HelmValuesLayers />)
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('9f3c2e1', { selector: '.readout__value' })).toBeInTheDocument()
  expect(screen.getByText('1Gi', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'image.tags (typo)' }))
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('1.0.0', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'env list' }))
  await user.click(screen.getByRole('button', { name: 'dev file listed first' }))
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('512Mi', { selector: '.readout__value' })).toBeInTheDocument()
  expect(screen.getByText('1', { selector: '.readout__value' })).toBeInTheDocument()
})

test('kustomize-overlays: a generated ConfigMap rolls the pods; a plain one does not', async () => {
  const user = userEvent.setup()
  render(<KustomizeOverlays />)
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('replicas: 3')).toBeInTheDocument()
  expect(screen.getByText('config: orders-config-68d5cgcdf4 (LOG_LEVEL=error)')).toBeInTheDocument()
  expect(screen.getByText('yes', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'configMapGenerator' }))
  await user.click(screen.getByRole('radio', { name: 'overlays/dev' }))
  for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('replicas: 1')).toBeInTheDocument()
  expect(screen.getByText('no', { selector: '.readout__value' })).toBeInTheDocument()
})

test('argocd-sync-waves: a sealed Vault stops later waves; no child health check lets Airflow start early', async () => {
  const user = userEvent.setup()
  render(<ArgocdSyncWaves />)
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('6 of 6')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Vault unsealed' }))
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('2 of 6')).toBeInTheDocument()
  expect(screen.getByText('60 airflow: not started')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Vault unsealed' }))
  await user.click(screen.getByRole('button', { name: 'Health check for child apps' }))
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(screen.getByText('60 airflow: retrying')).toBeInTheDocument()
  expect(screen.getByText('yes')).toBeInTheDocument()
})

test('gitops-rollback: self-heal undoes kubectl; git revert sticks; argocd rollback needs auto-sync off', async () => {
  const user = userEvent.setup()
  render(<GitopsRollback />)
  const forward = async () => {
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  }
  await forward()
  expect(screen.getByText('A minute later: running 9f3c2e1')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'git revert' }))
  await forward()
  expect(screen.getAllByText('yes')).toHaveLength(2)
  await user.click(screen.getByRole('radio', { name: 'argocd app rollback' }))
  await forward()
  expect(screen.getByText('Undo: running 9f3c2e1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Auto-sync with self-heal' }))
  await forward()
  expect(screen.getByText('Undo: running 8a1b0c2')).toBeInTheDocument()
})

test('dbx-platform-planes: classic compute runs in your account, serverless in Databricks; data stays put', async () => {
  const user = userEvent.setup()
  render(<DbxPlatformPlanes />)
  expect(
    screen.getByText('your cloud account', { selector: '.readout__value' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('your cloud storage', { selector: '.readout__value' }),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Serverless' }))
  expect(
    screen.getByText('Databricks account', { selector: '.readout__value' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('your cloud storage', { selector: '.readout__value' }),
  ).toBeInTheDocument()
})

test('delta-log-versions: time travel and RESTORE work until VACUUM removes the old files', async () => {
  const user = userEvent.setup()
  render(<DeltaLogVersions />)
  const toEnd = async () => {
    for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  }
  await toEnd()
  expect(screen.getByText('4,000', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'RESTORE to 1' }))
  await toEnd()
  expect(screen.getByText('4', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'VACUUM after 8 days' }))
  await toEnd()
  expect(screen.getByText('fails', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Read latest' }))
  await toEnd()
  expect(screen.getByText('2,000', { selector: '.readout__value' })).toBeInTheDocument()
})

test('dbx-compute-chooser: jobs compute fits the nightly job; RDD code fails on serverless', async () => {
  const user = userEvent.setup()
  render(<DbxComputeChooser />)
  const toEnd = async () => {
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  }
  await toEnd()
  expect(screen.getByText('works, not ideal', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Jobs compute (classic)' }))
  await toEnd()
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Nightly job with RDD code' }))
  await user.click(screen.getByRole('radio', { name: 'Serverless notebooks and jobs' }))
  await toEnd()
  expect(screen.getByText('does not fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Analysts’ ad hoc SQL' }))
  await user.click(screen.getByRole('radio', { name: 'Serverless SQL warehouse' }))
  await toEnd()
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
})

const fwd = (user: ReturnType<typeof userEvent.setup>, times: number) => async () => {
  for (let i = 0; i < times; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
}

test('dbx-ingestion-patterns: a full reload rereads files; incremental reads each once', async () => {
  const user = userEvent.setup()
  render(<DbxIngestionPatterns />)
  await fwd(user, 2)()
  expect(screen.getByText('14', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Incremental batch' }))
  await fwd(user, 2)()
  expect(screen.getByText('6', { selector: '.readout__value' })).toBeInTheDocument()
  expect(screen.getByText('once a day', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Continuous stream' }))
  await fwd(user, 2)()
  expect(screen.getByText('runs all day', { selector: '.readout__value' })).toBeInTheDocument()
})

test('copy-into-ledger: reruns skip loaded files, even changed ones, unless force is set', async () => {
  const user = userEvent.setup()
  render(<CopyIntoLedger />)
  await fwd(user, 1)()
  expect(screen.getByText('200', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'c.csv lands, then the job runs' }))
  await fwd(user, 1)()
  expect(screen.getByText('300', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'a.csv is fixed and re-uploaded' }))
  await fwd(user, 1)()
  expect(screen.getByText('200', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'force = true on run 2' }))
  await fwd(user, 1)()
  expect(screen.getByText('400', { selector: '.readout__value' })).toBeInTheDocument()
})

test('auto-loader-schema: each mode handles the new coupon column its own way', async () => {
  const user = userEvent.setup()
  render(<AutoLoaderSchema />)
  const cases = [
    ['addNewColumns', 'a new column'],
    ['rescue', '_rescued_data'],
    ['failOnNewColumns', 'not loaded'],
    ['none (schema given)', 'dropped'],
  ] as const
  for (const [mode, where] of cases) {
    await user.click(screen.getByRole('radio', { name: mode }))
    await fwd(user, 2)()
    expect(screen.getByText(where, { selector: '.readout__value' })).toBeInTheDocument()
  }
})

test('dbx-connector-chooser: managed connector for SQL Server, Auto Loader for many files', async () => {
  const user = userEvent.setup()
  render(<DbxConnectorChooser />)
  await fwd(user, 2)()
  expect(screen.getByText('works, not ideal', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Managed connector' }))
  await fwd(user, 2)()
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Files in cloud storage' }))
  await fwd(user, 2)()
  expect(screen.getByText('does not fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Auto Loader' }))
  await fwd(user, 2)()
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
})

test('jdbc-parallel-read: bounds set the ranges but never drop rows', async () => {
  const user = userEvent.setup()
  render(<JdbcParallelRead />)
  expect(screen.getByText('1', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Partition on order_id' }))
  expect(screen.getByText('4', { selector: '.readout__value' })).toBeInTheDocument()
  expect(screen.getByText('25%', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'upperBound 100,000' }))
  expect(screen.getByText('100%', { selector: '.readout__value' })).toBeInTheDocument()
  expect(screen.getByText('93%', { selector: '.readout__value' })).toBeInTheDocument()
})

test('medallion-cleaning: drop leaves 3 clean rows; keep leaves 5 with 2 NULL amounts', async () => {
  const user = userEvent.setup()
  render(<MedallionCleaning />)
  await fwd(user, 4)()
  expect(screen.getByText('3', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Keep with NULL' }))
  await fwd(user, 4)()
  expect(screen.getByText('5', { selector: '.readout__value' })).toBeInTheDocument()
})

test('join-result-explorer: inner 3, left 4, two keys 2, cross 12', async () => {
  const user = userEvent.setup()
  render(<JoinResultExplorer />)
  const rows = () => screen.getAllByText(/./, { selector: '.readout__value' })[0]
  expect(rows()).toHaveTextContent('3')
  await user.click(screen.getByRole('button', { name: 'Also match on country' }))
  expect(rows()).toHaveTextContent('2')
  await user.click(screen.getByRole('radio', { name: 'left' }))
  expect(rows()).toHaveTextContent('4')
  await user.click(screen.getByRole('radio', { name: 'cross' }))
  expect(rows()).toHaveTextContent('12')
  await user.click(screen.getByRole('button', { name: 'Broadcast customers' }))
  expect(rows()).toHaveTextContent('12')
})

test('explode-arrays: explode loses the order with no tags; explode_outer keeps it', async () => {
  const user = userEvent.setup()
  render(<ExplodeArrays />)
  await fwd(user, 3)()
  expect(screen.getByText('2 of 3', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'explode_outer' }))
  await fwd(user, 3)()
  expect(screen.getByText('3 of 3', { selector: '.readout__value' })).toBeInTheDocument()
})

test('dedupe-window: only the window keeps the latest row on purpose', async () => {
  const user = userEvent.setup()
  render(<DedupeWindow />)
  expect(screen.getByText('new and paid', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'dropDuplicates(["order_id"])' }))
  expect(screen.getByText('any one row', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'row_number() window' }))
  expect(screen.getByText('paid (latest)', { selector: '.readout__value' })).toBeInTheDocument()
})

test('spark-tuning-knobs: a higher threshold broadcasts; 8 partitions spill', async () => {
  const user = userEvent.setup()
  render(<SparkTuningKnobs />)
  expect(screen.getByText('sort-merge join', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '32 MB' }))
  expect(
    screen.getByText('broadcast hash join', { selector: '.readout__value' }),
  ).toBeInTheDocument()
  expect(screen.getByText('4 GB', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '-1 (off)' }))
  await user.click(screen.getByRole('radio', { name: '8' }))
  expect(screen.getByText('5632 MB', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '8000' }))
  expect(screen.getByText('64 MB', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Adaptive Query Execution' }))
  expect(screen.getByText('6 MB', { selector: '.readout__value' })).toBeInTheDocument()
})

test('gold-object-chooser: MV for the dashboard, view for live, streaming table for the feed', async () => {
  const user = userEvent.setup()
  render(<GoldObjectChooser />)
  expect(screen.getByText('works, not ideal', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Materialized view' }))
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Live slice for analysts' }))
  await user.click(screen.getByRole('radio', { name: 'View' }))
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Hourly event feed' }))
  await user.click(screen.getByRole('radio', { name: 'Streaming table' }))
  expect(screen.getByText('good fit', { selector: '.readout__value' })).toBeInTheDocument()
})

test('expectations-flow: warn writes 6, drop writes 4, fail writes nothing', async () => {
  const user = userEvent.setup()
  render(<ExpectationsFlow />)
  expect(screen.getByText('6', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'DROP ROW' }))
  expect(screen.getByText('4', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'FAIL UPDATE' }))
  expect(screen.getByText('failed', { selector: '.readout__value' })).toBeInTheDocument()
})

// At 360 px a code panel shows about 34 monospace columns after its marker and padding.
test('DBX3 code samples fit a 360 px code panel (34 columns)', () => {
  const samples: string[][] = [
    medallionCode('drop'),
    medallionCode('keep'),
    joinCode({ type: 'inner', twoKeys: true, broadcast: true }),
    joinCode({ type: 'left', twoKeys: false, broadcast: false }),
    joinCode({ type: 'cross', twoKeys: false, broadcast: true }),
    explodeCode('explode'),
    explodeCode('explode_outer'),
    dedupeCode('window'),
    dedupeCode('dropDuplicates'),
    dedupeCode('distinct'),
    tuningCode({ threshold: '-1', partitions: 200, aqe: false }),
    tuningCode({ threshold: '10MB', partitions: 8000, aqe: true }),
    ...(['view', 'mv', 'st', 'table'] as const).map((o) => goldCode(o)),
    ...(['warn', 'drop', 'fail'] as const).map((a) => expectationsCode(a)),
  ]
  expect(samples.flat().filter((line) => line.length > 34)).toEqual([])
})

test('readouts size numbers and words differently', () => {
  render(
    <>
      <Readout value="225 MB" label="a" />
      <Readout value="12 min 0 s" label="b" />
      <Readout value="2 of 3" label="c" />
      <Readout value="succeeded" label="d" />
      <Readout value="2 rows failed, kept" label="e" />
    </>,
  )
  for (const v of ['225 MB', '12 min 0 s', '2 of 3'])
    expect(screen.getByText(v)).toHaveClass('readout__value--num')
  for (const v of ['succeeded', '2 rows failed, kept'])
    expect(screen.getByText(v)).toHaveClass('readout__value--text')
})

test('lakeflow-job-dag: retries, branches and repair', async () => {
  const user = userEvent.setup()
  render(<LakeflowJobDag />)
  const value = (label: string) =>
    screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent
  expect(value('tasks a repair re-runs')).toBe('none')
  expect(value('tasks not run')).toBe('1')
  await user.click(screen.getByRole('radio', { name: 'ingest fails once' }))
  expect(value('tasks a repair re-runs')).toBe('6 of 6')
  expect(
    screen.getByText(/^A repair re-runs: ingest, count, has_rows, per_region, refresh_dash/),
  ).toBeInTheDocument()
  expect(value('tasks not run')).toBe('4')
  await user.click(screen.getByRole('button', { name: 'Retry ingest once' }))
  expect(value('tasks a repair re-runs')).toBe('none')
  await user.click(screen.getByRole('radio', { name: 'No new rows' }))
  expect(value('tasks not run')).toBe('3')
  expect(value('tasks a repair re-runs')).toBe('none')
  await user.click(screen.getByRole('radio', { name: 'Dashboard fails' }))
  expect(value('tasks a repair re-runs')).toBe('2 of 6')
  expect(screen.getByText('A repair re-runs: refresh_dash, alert_on_fail.')).toBeInTheDocument()
})

test('job-trigger-timeline: schedules guess, data-driven triggers follow the data', async () => {
  const user = userEvent.setup()
  render(<JobTriggerTimeline />)
  const value = (label: string) =>
    screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent
  expect(value('batch waits')).toBe('40 min')
  await user.click(screen.getByRole('button', { name: 'Batch is late today' }))
  expect(value('batch waits')).toBe('22 h 20 min')
  expect(value('runs with nothing new')).toBe('1')
  await user.click(screen.getByRole('radio', { name: 'Hourly' }))
  expect(value('runs in the day')).toBe('24')
  expect(value('batch waits')).toBe('20 min')
  await user.click(screen.getByRole('radio', { name: 'File arrival' }))
  expect(value('batch waits')).toBe('a few min')
  await user.click(screen.getByRole('radio', { name: 'A table commit' }))
  expect(value('batch waits')).toBe('never runs')
  await user.click(screen.getByRole('radio', { name: 'Table update' }))
  expect(value('batch waits')).toBe('a few min')
})

test('DBX4 code samples fit a 360 px code panel (34 columns)', () => {
  const samples: string[][] = [
    jobDagCode(true),
    jobDagCode(false),
    ...(['daily', 'hourly', 'file', 'table', 'continuous'] as const).map((t) => triggerCode(t)),
  ]
  expect(samples.flat().filter((line) => line.length > 34)).toEqual([])
})

test('git-folder-flow: branch, push, merge in the provider, pull', async () => {
  const user = userEvent.setup()
  render(<GitFolderFlow />)
  const value = (label: string) =>
    screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent
  const fwd = () => user.click(screen.getByRole('button', { name: 'Forward' }))
  expect(value('branch in the Git folder')).toBe('main')
  await fwd()
  await fwd()
  expect(value('uncommitted changes')).toBe('1 file')
  await fwd()
  expect(value('uncommitted changes')).toBe('none')
  await fwd()
  expect(value('pull request')).toBe('open')
  await fwd()
  await fwd()
  expect(value('pull request')).toBe('merged')
  expect(value('branch in the Git folder')).toBe('main')
})

test('bundle-targets: modes, target variables and --var precedence', async () => {
  const user = userEvent.setup()
  render(<BundleTargets />)
  const value = (label: string) =>
    screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent
  expect(value('job name')).toBe('[dev ana] orders_daily')
  expect(value('schedule')).toBe('paused')
  expect(value('catalog variable')).toBe('dev')
  await user.click(screen.getByRole('radio', { name: 'prod' }))
  expect(value('job name')).toBe('orders_daily')
  expect(value('catalog variable')).toBe('prod')
  expect(value('job runs as')).toBe('sp1')
  await user.click(screen.getByRole('button', { name: 'Add --var catalog=sandbox' }))
  expect(value('catalog variable')).toBe('sandbox')
})

test('bundle-ci-pipeline: validate gates deploy; OIDC stores no secret', async () => {
  const user = userEvent.setup()
  render(<BundleCiPipeline />)
  const value = (label: string) =>
    screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent
  expect(value('bundle target')).toBe('dev')
  expect(value('result')).toBe('deployed and tested')
  expect(value('Databricks secret in CI')).toBe('none')
  await user.click(screen.getByRole('button', { name: 'databricks.yml has an error' }))
  expect(value('result')).toBe('stopped at validate')
  expect(screen.getByText('bundle deploy → skipped')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'databricks.yml has an error' }))
  await user.click(screen.getByRole('radio', { name: 'Merge to main' }))
  expect(value('bundle target')).toBe('prod')
  expect(value('result')).toBe('deployed')
  await user.click(screen.getByRole('radio', { name: 'Personal token' }))
  expect(value('Databricks secret in CI')).toBe("a person's token")
})

test('DBX5 code samples fit a 360 px code panel (34 columns)', () => {
  const samples: string[][] = [
    gitFlowCode,
    bundleCode,
    ciCode('pr', 'oidc'),
    ciCode('main', 'oidc'),
    ciCode('pr', 'pat'),
  ]
  expect(samples.flat().filter((line) => line.length > 34)).toEqual([])
})

const readoutOf = (label: string) =>
  screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent

test('job-run-history: baseline is the median; outlier, trend and step', async () => {
  const user = userEvent.setup()
  render(<JobRunHistory />)
  expect(readoutOf('baseline: median of runs 1–11')).toBe('20 min')
  expect(readoutOf('latest run')).toBe('47 min')
  expect(readoutOf('against the baseline')).toBe('+135%')
  expect(readoutOf('pattern')).toBe('one-off outlier')
  await user.click(screen.getByRole('radio', { name: 'A sudden jump' }))
  expect(readoutOf('baseline: median of runs 1–11')).toBe('21 min')
  expect(readoutOf('pattern')).toBe('step change')
})

test('liquid-clustering: files read follow the layout and the filter', async () => {
  const user = userEvent.setup()
  render(<LiquidClustering />)
  expect(readoutOf('files read')).toBe('16 of 16')
  await user.click(screen.getByRole('radio', { name: 'Clustered by customer' }))
  expect(readoutOf('files read')).toBe('1 of 16')
  await user.click(screen.getByRole('radio', { name: 'Partitioned by date' }))
  expect(readoutOf('files read')).toBe('16 of 16')
  expect(readoutOf('to change the key later')).toBe('rewrite the table')
  await user.click(screen.getByRole('radio', { name: 'Clustered by both' }))
  expect(readoutOf('files read')).toBe('4 of 16')
  expect(readoutOf('to change the key later')).toBe('ALTER, no rewrite')
})

test('dbx-failure-triage: each symptom points somewhere else', async () => {
  const user = userEvent.setup()
  render(<DbxFailureTriage />)
  expect(readoutOf('look in')).toBe('compute event log')
  await user.click(screen.getByRole('radio', { name: 'One task OOM' }))
  expect(readoutOf('look in')).toBe('Spark UI stage page')
  expect(readoutOf('first fix')).toBe('spread the hot key')
  await user.click(screen.getByRole('radio', { name: 'Driver restarts' }))
  expect(readoutOf('likely cause')).toBe('collect() of a big result')
})

test('uc-hierarchy: full names and principals', async () => {
  const user = userEvent.setup()
  render(<UcHierarchy />)
  expect(readoutOf('full name')).toBe('main.sales.orders')
  await user.click(screen.getByRole('radio', { name: 'Volume' }))
  expect(readoutOf('full name')).toBe('main.sales.landing')
  expect(readoutOf('holds')).toBe('files')
  await user.click(screen.getByRole('radio', { name: 'Service principal' }))
  expect(readoutOf('use it for')).toBe('jobs and CI, not a person')
})

test('managed-vs-external: DROP deletes managed files, keeps external ones', async () => {
  const user = userEvent.setup()
  render(<ManagedVsExternal />)
  expect(readoutOf('data files')).toBe('deleted after 7 days')
  await user.click(screen.getByRole('radio', { name: 'External' }))
  expect(readoutOf('data files')).toBe('kept in your bucket')
  await user.click(screen.getByRole('radio', { name: 'SET MANAGED' }))
  expect(readoutOf('table in Unity Catalog')).toBe('now managed')
  expect(readoutOf('data files')).toBe('moved to managed storage')
})

test('uc-grant-inheritance: USE privileges, inheritance and REVOKE', async () => {
  const user = userEvent.setup()
  render(<UcGrantInheritance />)
  expect(readoutOf('orders')).toBe('no access')
  await user.click(screen.getByRole('radio', { name: 'USE + SELECT on the table' }))
  expect(readoutOf('orders')).toBe('can read')
  expect(readoutOf('a table created later')).toBe('no access')
  await user.click(screen.getByRole('radio', { name: 'USE + SELECT on the schema' }))
  expect(readoutOf('a table created later')).toBe('can read')
  await user.click(screen.getByRole('button', { name: 'Then REVOKE that SELECT' }))
  expect(readoutOf('orders')).toBe('no access')
  expect(screen.getByText('ON SCHEMA main.sales', { exact: false })).toBeInTheDocument()
})

test('row-filter-mask: rows by group, masked emails, ABAC covers new tables', async () => {
  const user = userEvent.setup()
  render(<RowFilterMask />)
  expect(readoutOf('rows returned')).toBe('3 of 6')
  expect(readoutOf('email column')).toBe('masked')
  expect(readoutOf('a new tagged table')).toBe('not protected')
  await user.click(screen.getByRole('radio', { name: 'Admin' }))
  expect(readoutOf('rows returned')).toBe('6 of 6')
  expect(readoutOf('email column')).toBe('shown')
  await user.click(screen.getByRole('radio', { name: 'ABAC policies' }))
  expect(readoutOf('a new tagged table')).toBe('protected')
})

test('DBX6 and DBX7 code samples fit a 360 px code panel (34 columns)', () => {
  const layouts = ['none', 'partition', 'cluster1', 'cluster2'] as const
  const grants = ['select', 'table', 'schema', 'catalog'] as const
  const samples: string[][] = [
    runHistoryCode,
    ...layouts.map((l) => clusterCode(l)),
    ...Object.values(TRIAGE).map((t) => t.code),
    ...Object.values(UC_LEVELS).map((l) => l.sql),
    ...(['managed', 'external'] as const).flatMap((k) =>
      (['drop', 'undrop', 'convert'] as const).map((a) => tableOutcome(k, a).code),
    ),
    ...grants.flatMap((g) => [grantAccess(g, false).code, grantAccess(g, true).code]),
    policyCode('table'),
    policyCode('abac'),
  ]
  expect(samples.flat().filter((line) => line.length > 34)).toEqual([])
})
