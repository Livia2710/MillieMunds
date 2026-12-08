'use client'

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto flex min-h-[40vh] max-w-6xl flex-col items-center justify-center gap-4 px-6 text-center text-bege-escuro">
      <p>Não foi possível carregar esta página.</p>
      <button type="button" onClick={() => reset()} className="underline underline-offset-4">Tentar novamente</button>
    </div>
  )
}
