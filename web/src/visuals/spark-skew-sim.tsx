import { VisualPlaceholder } from '../components/VisualPlaceholder'

// Placeholder: task 04 replaces this with the interactive visual.
export default function SparkSkewSim() {
  return (
    <VisualPlaceholder
      id="spark-skew-sim"
      description="A join over 200 shuffle partitions: a slider puts more rows on one customer and one task grows until it sets the stage time; turning on AQE splits that task into several."
    />
  )
}
