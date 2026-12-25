import { Predict } from './kit/Predict'
import type { Sim } from './kit/useSim'
import type { Asked, PredictEvent } from './models/predict-once'

/** The Predict form for a machine made with predictOnce. */
export function PredictOnce<S, E>({ sim }: { sim: Sim<Asked<S>, E | PredictEvent> }) {
  const { question } = sim.state
  if (!question) return null
  return (
    <>
      {/* The result stays on screen while the learner goes on, so it needs its question. */}
      {question.revealed && <p className="viz__note">The question was: {question.text}</p>}
      <Predict
        key={question.text}
        question={question.text}
        options={question.options}
        answer={question.answer}
        prediction={question.prediction}
        onPredict={(value) => sim.send({ type: 'predict', value })}
        revealed={question.revealed}
        why={question.why}
      />
    </>
  )
}
