interface PlaceholderPageProps {
  title: string
  message: string
}

export function PlaceholderPage({ title, message }: PlaceholderPageProps) {
  return (
    <>
      <h1 className="page__title">{title}</h1>
      <p className="page__lead">{message}</p>
    </>
  )
}
