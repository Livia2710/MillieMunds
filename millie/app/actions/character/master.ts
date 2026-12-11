'use server'

import { auth } from '@/auth'
import { findCampaignMembership } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { validatedInteger, validatedText, validateImageUrl } from '@/lib/validation'
import { createCampaignEvent } from '@/lib/campaign-events'

export async function unlockCharacter(characterId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({ where: { userId: session.user.id, active: true, role: 'MASTER' }, select: { campaignId: true } })
  if (!membership) throw new Error('Apenas o Mestre pode liberar personagens')
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: membership.campaignId }, select: { id: true } })
  if (!character) throw new Error('Personagem não encontrado nesta campanha')

  await prisma.character.update({
    where: { id: character.id },
    data: { isLocked: false },
  })

  revalidatePath('/perfil')
  revalidatePath('/personagens')
}

/** Ajuste de saldo em Estilhaços feito pelo Mestre da campanha. */
export async function adjustCharacterCurrency(characterId: string, delta: number) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({ where: { userId: session.user.id, active: true, role: 'MASTER' }, select: { campaignId: true } })
  if (!membership) throw new Error('Apenas o Mestre pode ajustar moedas')
  validatedInteger(delta, 'Variação em Estilhaços', -1_000_000, 1_000_000)
  if (!delta) throw new Error('Informe uma variação diferente de zero')
  const balance = await prisma.$transaction(async tx => {
    const character = await tx.character.findFirst({ where: { id: characterId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true, currency: true } })
    if (!character) throw new Error('Personagem não encontrado nesta campanha')
    const rows = await tx.$queryRaw<Array<{currency:number}>>`UPDATE "Character" SET "currency" = GREATEST(0, "currency" + ${delta}) WHERE "id" = ${characterId} AND "campaignId" = ${membership.campaignId} RETURNING "currency"`
    if (!rows[0]) throw new Error('Personagem não encontrado nesta campanha')
    const actualDelta = rows[0].currency - character.currency
    if (actualDelta) await createCampaignEvent(tx, {
      campaignId: membership.campaignId, actorUserId: session.user.id, targetCharacterId: character.id,
      type: 'CURRENCY_CHANGED', summary: `Mestre ${actualDelta > 0 ? 'adicionou' : 'removeu'} ${Math.abs(actualDelta)} Estilhaços ${actualDelta > 0 ? 'para' : 'de'} ${character.name}.`,
      notices: character.playerId ? [{ userId: character.playerId, preference: 'moedasAlteradas', type: 'currency_changed', title: actualDelta > 0 ? 'Estilhaços recebidos' : 'Estilhaços removidos', message: `${Math.abs(actualDelta)} Estilhaços ${actualDelta > 0 ? 'foram adicionados ao' : 'foram removidos do'} saldo de ${character.name}.`, href: '/perfil' }] : [],
    })
    return rows[0].currency
  })
  revalidatePath('/perfil')
  revalidatePath('/mestre')
  return balance
}

/** O Mestre encerra a cena atual e libera uma carta especial para cada personagem. */
export async function resetSpecialCardsForNewScene() {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({ where: { userId: session.user.id, active: true, role: 'MASTER' }, select: { campaignId: true } })
  if (!membership) throw new Error('Apenas o Mestre pode iniciar uma nova cena')
  await prisma.character.updateMany({ where: { campaignId: membership.campaignId }, data: { specialCardUsedThisScene: false } })
  revalidatePath('/mestre')
  revalidatePath('/perfil')
}

// ─── deleteCharacter ───────────────────────────────────────
// Apenas o Mestre pode excluir. Skill não tem onDelete: Cascade
// no schema, então precisa ser removida manualmente antes.
export async function deleteCharacter(characterId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Apenas o Mestre pode excluir personagens')

  const char = await prisma.character.findFirst({
    where: { id: characterId, campaignId: membership.campaignId },
    select: { id: true },
  })
  if (!char) throw new Error('Personagem não encontrado nesta campanha')

  await prisma.skill.deleteMany({ where: { characterId } })
  await prisma.character.delete({ where: { id: characterId } })

  revalidatePath('/personagens')
  revalidatePath('/mestre')
}

// ─── updateCharacter ────────────────────────────────────────
// Edição de superfície: nome, imagem e o campo específico da
// categoria. Raça/elemento/atributos ficam fixos após a criação.
export async function updateCharacter(
  characterId: string,
  data: {
    name: string
    image?: string
    portraitImage?: string
    year?: number
    subject?: string
    occupation?: string
  }
) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const name = validatedText(data.name, 'Nome do personagem', { min: 2, max: 80 })
  const year = data.year === undefined ? undefined : validatedInteger(data.year, 'Ano', 1, 5)
  const subject = data.subject === undefined ? undefined : validatedText(data.subject, 'Matéria', { max: 100 })
  const occupation = data.occupation === undefined ? undefined : validatedText(data.occupation, 'Ocupação', { max: 100 })
  const image = data.image === undefined ? undefined : validateImageUrl(data.image, 'Imagem') ?? null
  const portraitImage = data.portraitImage === undefined ? undefined : validateImageUrl(data.portraitImage, 'Recorte do retrato') ?? null

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Apenas o Mestre pode editar personagens')

  const char = await prisma.character.findFirst({
    where: { id: characterId, campaignId: membership.campaignId },
    select: { id: true },
  })
  if (!char) throw new Error('Personagem não encontrado nesta campanha')

  await prisma.character.update({
    where: { id: characterId },
    data: {
      name,
      image,
      portraitImage,
      year,
      subject,
      occupation,
    },
  })

  revalidatePath('/personagens')
  revalidatePath(`/personagens/${characterId}`)
  revalidatePath('/mestre')
}
