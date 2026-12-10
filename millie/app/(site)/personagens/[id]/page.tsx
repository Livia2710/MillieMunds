import PageCorners from '@/componentes/ui/PageCorners'
import { notFound } from "next/navigation"
import { auth } from "@/auth"
import { findCampaignMembership } from "@/lib/authorization"
import { prisma } from "@/lib/prisma"
import { getCharacterById } from "@/app/actions/character/profile"
import CharacterDetails from "@/componentes/personagens/CharacterDetails"
import type { Character, CharacterRank, CharacterElement } from "@/lib/types/character"

type Props = { params: Promise<{ id: string }> }

export default async function CharacterDetailsPage({ params }: Props) {
  const { id } = await params
  const raw = await getCharacterById(id)
  if (!raw) notFound()

  const session = await auth()

  let canEditStory = false
  if (session?.user?.id) {
    if (raw.playerId === session.user.id) {
      canEditStory = true
    } else {
      const membership = await findCampaignMembership({
        where: { userId: session.user.id, active: true, role: "MASTER" },
      })
      canEditStory = !!membership
    }
  }

  const base = {
    id: raw.id,
    name: raw.name,
    image: raw.image ?? undefined,
    portraitImage: raw.portraitImage ?? undefined,
    rank: raw.rank as CharacterRank,
    element: raw.element as CharacterElement,
    race: raw.race as string,
    worldSlug: raw.worldSlug,
    isLocked: raw.isLocked,
    story: raw.story ?? undefined,
  }

  let character: Character
  if (raw.category === 'aluno') {
    character = { ...base, category: 'aluno', year: (raw.year ?? 1) as 1|2|3|4|5 }
  } else if (raw.category === 'professor') {
    character = { ...base, category: 'professor', subject: raw.subject ?? '' }
  } else if (raw.category === 'npc') {
    character = { ...base, category: 'npc', occupation: raw.occupation ?? '' }
  } else {
    character = { ...base, category: 'monstro', dangerLevel: (raw.dangerLevel ?? 'Iniciante') as 'Iniciante'|'Intermediário'|'Avançado'|'Calamidade' }
  }

  return (
    <div className="relative min-h-screen w-full bg-roxo-escuro p-6 shadow-header md:p-10">
      <PageCorners />
      <CharacterDetails character={character} canEditStory={canEditStory} />
    </div>
  )
}
