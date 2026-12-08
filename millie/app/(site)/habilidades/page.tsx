import { getActiveCampaign } from '@/app/actions/campaign'
import { getMyCharacter }    from '@/app/actions/character/profile'
import { getSkillsByCharacter } from '@/app/actions/skill'
import { getCharactersByActiveCampaign } from '@/app/actions/character/profile'
import HabilidadesPageClient from '@/componentes/habilidades/HabilidadesPageClient'
import { auth } from '@/auth'
import { isAdminEmail } from '@/lib/authorization'
import type { ProfileCharacter } from '@/lib/types/profile'

export default async function HabilidadesPage() {
  const session = await auth()
  const isAdmin = isAdminEmail(session?.user?.email)
  const activeCampaign = await getActiveCampaign()
  const isMaster       = activeCampaign?.role === 'MASTER'
  const hasCampaign    = !!activeCampaign

  if (!hasCampaign) {
    return <HabilidadesPageClient isMaster={false} isAdmin={isAdmin} hasCampaign={false} />
  }

  if (isMaster) {
    const characters = await getCharactersByActiveCampaign() as ProfileCharacter[]
    return (
      <HabilidadesPageClient
        isMaster={true}
        isAdmin={isAdmin}
        hasCampaign={true}
        characters={characters}
      />
    )
  }

  // jogador — busca o personagem e as skills
  const myChar  = await getMyCharacter()
  const skillData = myChar ? await getSkillsByCharacter(myChar.id) : null

  return (
    <HabilidadesPageClient
      isMaster={false}
      isAdmin={isAdmin}
      hasCampaign={true}
      skillData={skillData}
    />
  )
}
