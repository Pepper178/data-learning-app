import { VisualPlaceholder } from '../components/VisualPlaceholder'

// Placeholder: task 04 replaces this with the interactive visual.
export default function SparkShuffleSim() {
  return (
    <VisualPlaceholder
      id="spark-shuffle-sim"
      description="Orders summed by country: each partition sums its own rows first, only partial sums cross the network, then each reduce task finishes the countries it owns."
    />
  )
}
