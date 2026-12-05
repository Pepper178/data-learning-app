import { useId } from 'react'

import { Markdown } from '../components/Markdown'
import type { Card } from '../content/schema'

export function Cards({ cards }: { cards: Card[] }) {
  const uid = useId()
  return (
    <div className="sheet">
      {cards.map((card, i) => (
        <section key={card.title} className="sheet__card" aria-labelledby={`${uid}-${i}`}>
          <h3 id={`${uid}-${i}`}>{card.title}</h3>
          <ul>
            {card.items.map((item) => (
              <li key={item}>
                <Markdown inline>{item}</Markdown>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
