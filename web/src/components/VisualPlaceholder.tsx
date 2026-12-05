interface VisualPlaceholderProps {
  id: string
  description: string
}

/** Stand-in until task 04 builds the real visual. The description is the text alternative. */
export function VisualPlaceholder({ id, description }: VisualPlaceholderProps) {
  return (
    <figure className="visual-placeholder" data-visual={id}>
      <figcaption>
        <span className="tag">Visual coming soon</span>
        <p>{description}</p>
      </figcaption>
    </figure>
  )
}
