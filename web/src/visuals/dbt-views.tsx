// The small views of the dbt topic.
import { Worked } from './model-parts'
import * as V from './models/dbt-views'

const same = <T extends string>(value: T) => ({ value, label: value })

export const DbtModelCompile = () => (
  <Worked
    id="dbt-model-compile"
    label="Build it as a"
    options={[same('view'), same('table')]}
    view={V.modelCompile}
  />
)

export const DbtCustomSchema = () => (
  <Worked
    id="dbt-custom-schema"
    label="Setting"
    options={[
      { value: 'dev', label: 'dev' },
      { value: 'dev-marts', label: 'dev, +schema' },
      { value: 'prod-marts', label: 'prod, +schema' },
    ]}
    view={V.customSchema}
    codeLabel="YAML, shortened"
  />
)

export const DbtSelectNodes = () => (
  <Worked
    id="dbt-select-nodes"
    label="--select"
    options={[
      { value: 'one', label: V.selectText('one') },
      { value: 'after', label: V.selectText('after') },
      { value: 'before', label: V.selectText('before') },
      { value: 'path', label: V.selectText('path') },
    ]}
    view={V.selectNodes}
    codeLabel="Command"
  />
)

export const DbtMaterializations = () => (
  <Worked
    id="dbt-materializations"
    label="materialized"
    options={[same('view'), same('table'), same('incremental'), same('ephemeral')]}
    view={V.materializations}
    codeLabel="Model"
  />
)

export const DbtTestQuery = () => (
  <Worked
    id="dbt-test-query"
    label="Test"
    options={[same('unique'), same('not_null'), { value: 'accepted', label: 'accepted_values' }]}
    view={V.testQuery}
    codeLabel="SQL, shortened"
  />
)

export const DbtSnapshotDelete = () => (
  <Worked
    id="dbt-snapshot-delete"
    label="hard_deletes"
    options={[same('ignore'), same('invalidate'), same('new_record')]}
    view={V.snapshotDelete}
    codeLabel="YAML"
  />
)

export const DbtJinjaLoop = () => (
  <Worked
    id="dbt-jinja-loop"
    label="Statuses in the list"
    options={[same('1'), same('2'), same('3')]}
    view={V.jinjaLoop}
  />
)

export const DbtLayerRules = () => (
  <Worked
    id="dbt-layer-rules"
    label="Who reads what"
    options={[
      { value: 'stg-source', label: 'staging: raw' },
      { value: 'mart-stg', label: 'mart: staging' },
      { value: 'mart-source', label: 'mart: raw' },
      { value: 'stg-mart', label: 'staging: mart' },
    ]}
    view={V.layerRules}
    codeLabel="Model"
  />
)

export const DbtCosmosTasks = () => (
  <Worked
    id="dbt-cosmos-tasks"
    label="TestBehavior"
    options={[same('AFTER_EACH'), same('BUILD'), same('AFTER_ALL'), same('NONE')]}
    view={V.cosmosTasks}
    codeLabel="Python, shortened"
  />
)
