'use server'

import { auth } from '@/auth'
import { findCampaignMembership } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import type { RacePath } from '@/lib/generated/prisma'
import { calcCurrentRank } from '@/lib/utils/rank'

// ─── getUniverses — inclui baseRank nas raças ─────────────
export async function getUniverses() {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, campaign: { archived: false } },
    select: { campaignId: true, role: true },
  })
  if (!membership) return []
  const [universes, discoveries] = await Promise.all([
    prisma.universe.findMany({
      where: { campaignId: membership.campaignId },
      include: {
        worlds: {
          include: {
            races: {
              select: {
                id: true,
                name: true,
                element: true,
                baseRank: true,
                isCorrupted: true,
                description: true,
                visibility: true,
              },
            },
          },
        },
      },
    }),
    prisma.atlasDiscovery.findMany({ where: { campaignId: membership.campaignId }, select: { entityType: true, entityId: true } }),
  ])
  const discovered = new Set(discoveries.map((entry) => `${entry.entityType}:${entry.entityId}`))
  const visible = (type: string, entry: { id: string; visibility: string }) =>
    membership.role === 'MASTER' || (entry.visibility !== 'MASTER_ONLY' && (entry.visibility === 'PUBLIC' || (entry.visibility === 'DISCOVERED' && discovered.has(`${type}:${entry.id}`))))

  return universes
    .filter((universe) => visible('universe', universe))
    .map((universe) => ({
      ...universe,
      worlds: universe.worlds
        .filter((world) => visible('world', world))
        .map((world) => ({
          ...world,
          races: world.races.filter((race) => visible('race', race)),
        })),
    }))
}

export async function getMasterPageData() {
  const session = await auth()
  if (!session?.user?.id) return null

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    include: {
      campaign: {
        include: {
          members: {
            include: {
              user: {
                select: { id: true, username: true, avatar: true, avatarCrop: true, email: true },
              },
            },
          },
          characters: {
            include: {
              race: {
                include: {
                  evolutions: true,
                },
              },
              tarotDraws: { orderBy: { drawnAt: 'desc' } },
              conditions: {
                where: { removedAt: null},
                select: { id: true, type: true},
              }
            },
          },
          conditionDefinitions: { orderBy: { name: 'asc' } },
        },
      },
    },
  })

  if (!membership) return null

  const { campaign } = membership

  const characters = campaign.characters.map((char) => ({
    id:            char.id,
    name:          char.name,
    category:      char.category,
    image:         char.image,
    level:         char.level,
    rank:          calcCurrentRank(char.level, char.birthRank, char.race.isCorrupted, char.rankLosses),
    racePath:      char.racePath,
    evolvedRaceId: char.evolvedRaceId,
    playerId:      char.playerId,
    race: {
      id:         char.race.id,
      name:       char.race.name,
      canAscend:  char.race.canAscend,
      canCorrupt: char.race.canCorrupt,
      evolutions: char.race.evolutions.map((e) => ({
        id:            e.id,
        path:          e.path as RacePath,
        levelRequired: e.levelRequired,
        toRaceName:    e.toRaceName,
      })),
    },
    tarotDraws:       char.tarotDraws,
    pv:               char.pv,
    pvMax:            char.pvMax,
    currency:         char.currency ?? 100,
    xp:               char.xp,
    maxXp:            char.maxXp,
    unspentAttributePoints: char.unspentAttributePoints,
    activeConditions: char.conditions,
  }))

  const players = campaign.members
    .filter((m) => m.role === 'PLAYER')
    .map((m) => ({
      userId: m.user.id,
      username: m.user.username,
      avatar: m.user.avatar,
      avatarCrop: m.user.avatarCrop,
      email: m.user.email,
      character: characters.find((c) => c.playerId === m.user.id) ?? null,
    }))

  // personagens elegíveis para ascensão/corrupção:
  // level atingiu o levelRequired de alguma evolução e ainda não escolheu caminho
  const eligibleForEvolution = characters.filter(
    (c) =>
      c.racePath === null &&
      c.race.evolutions.some((e) => c.level >= e.levelRequired)
  )

  return {
    inviteCode: campaign.inviteCode,
    campaignName: campaign.name,
    campaignActive: campaign.isActive,
    players,
    characters,
    eligibleForEvolution,
    allTarotDraws: characters.flatMap((c) =>
      c.tarotDraws.map((draw) => ({ ...draw, characterName: c.name }))
    ),
    conditionDefinitions: campaign.conditionDefinitions,
  }
}

export async function getSpecialCards(characterId: string) {
  const session = await auth()
  if (!session?.user?.id) return []
  const character = await prisma.character.findFirst({ where: { id: characterId, campaign: { archived: false, members: { some: { userId: session.user.id, active: true } } } }, select: { playerId: true, campaignId: true } })
  if (!character) return []
  const membership = await findCampaignMembership({ where: { userId: session.user.id, campaignId: character.campaignId, active: true }, select: { role: true } })
  if (!membership || (membership.role !== 'MASTER' && character.playerId !== session.user.id)) return []

  return prisma.specialCard.findMany({
    where: { characterId },
    orderBy: { obtainedAt: 'asc' },
  })
}
