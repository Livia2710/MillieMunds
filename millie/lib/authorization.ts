import { auth } from '@/auth'
import { cache } from 'react'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@/lib/generated/prisma'

export async function findCampaignMembership<T extends Prisma.CampaignMemberFindFirstArgs>(args: T): Promise<Prisma.Result<typeof prisma.campaignMember, T, 'findFirst'>> {
  const query = {
    ...(args as object),
    where: { AND: [args.where ?? {}, { campaign: { archived: false } }] },
  } as Prisma.SelectSubset<T, Prisma.CampaignMemberFindFirstArgs>
  return prisma.campaignMember.findFirst<T>(query)
}

export async function findUniqueCampaignMembership<T extends Prisma.CampaignMemberFindUniqueArgs>(args: T): Promise<Prisma.Result<typeof prisma.campaignMember, T, 'findUnique'>> {
  const query = {
    ...(args as object),
    where: { AND: [args.where, { campaign: { archived: false } }] },
  } as Prisma.SelectSubset<T, Prisma.CampaignMemberFindUniqueArgs>
  return prisma.campaignMember.findUnique<T>(query)
}

export const getRequestSession = cache(async () => auth())

export async function requireUserId() {
  const session = await getRequestSession()
  if (!session?.user?.id) throw new Error('Não autenticado')
  return session.user.id
}

export function isAdminEmail(email: string | null | undefined) {
  if (!email) return false
  const adminEmails = new Set(
    (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((value) => value.trim().toLocaleLowerCase('en-US'))
      .filter(Boolean),
  )
  return adminEmails.has(email.trim().toLocaleLowerCase('en-US'))
}

export async function requireAdmin() {
  const session = await getRequestSession()
  if (!session?.user?.id || !isAdminEmail(session.user.email)) throw new Error('Apenas administradores podem alterar os dados globais.')
  return session.user.id
}

export const getActiveMembership = cache(async (userId: string, role?: 'MASTER' | 'PLAYER') => {
  return findCampaignMembership({
    where: { userId, active: true, campaign: { archived: false }, ...(role ? { role } : {}) },
    select: { id: true, userId: true, campaignId: true, role: true },
  })
})

export async function requireActiveMembership(userId: string, role?: 'MASTER' | 'PLAYER') {
  const membership = await getActiveMembership(userId, role)
  if (!membership) throw new Error(role === 'MASTER' ? 'Apenas o Mestre pode executar esta ação' : 'Sem campanha ativa')
  return membership
}

export async function requireCharacterInActiveCampaign(characterId: string, userId: string, role?: 'MASTER' | 'PLAYER') {
  const membership = await requireActiveMembership(userId, role)
  const character = await prisma.character.findFirst({
    where: { id: characterId, campaignId: membership.campaignId },
    select: { id: true, campaignId: true, playerId: true },
  })
  if (!character) throw new Error('Personagem não encontrado na campanha ativa')
  return { membership, character }
}
