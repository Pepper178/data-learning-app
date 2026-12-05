import { VisualPlaceholder } from '../components/VisualPlaceholder'

// Placeholder: task 04 replaces this with the interactive visual.
export default function SparkStageShuffle() {
  return (
    <VisualPlaceholder
      id="spark-stage-shuffle"
      description="Stage 1 scans, filters and adds columns with no data movement; a shuffle then feeds stage 2, which has 200 partitions by default."
    />
  )
}
