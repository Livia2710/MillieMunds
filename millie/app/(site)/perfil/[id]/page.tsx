import PageCorners from '@/componentes/ui/PageCorners'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { getCharacterById } from '@/app/actions/character/profile'
import ProfileGrid from '@/componentes/perfil/ProfileGrid'

interface Props {
  params: Promise<{ id: string }>
}

export default async function CharacterDetailPage({ params }: Props) {
  const { id } = await params
  const character = await getCharacterById(id)

  if (!character) notFound()

  return (
    <div className="relative min-h-screen w-full p-8 block bg-roxo-escuro shadow-header">
      <PageCorners />
      <div className="max-w-5xl mx-auto pt-16 px-4 md:px-12 relative z-10 space-y-6">
        <div className="flex justify-between items-center bg-roxo-escuro/60 p-4 border border-bege-escuro/45 shadow-card">
          <Link
            href="/perfil"
            className="text-xs text-bege-escuro hover:text-bege-medio transition flex items-center gap-2 font-title tracking-widest uppercase"
          >
            &larr; Voltar para Painel do Mestre
          </Link>
          <span className="text-[10px] font-title bg-bege-medio/10 text-bege-medio border border-bege-escuro/30 px-3 py-1 rounded-full uppercase tracking-widest">
            Modo Inspeção (Mestre)
          </span>
        </div>
        <ProfileGrid character={character as any} username="" />
      </div>
    </div>
  )
}
