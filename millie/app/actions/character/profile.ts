'use server'

import { auth } from '@/auth'
import { findCampaignMembership } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import type { BaseRank } from '@/lib/generated/prisma'
import type { CharacterElement, CharacterCategory } from '@/lib/types/character'
import type { ProfileCharacter } from '@/lib/types/profile'
import { calcCurrentRank } from '@/lib/utils/rank'
import { getFavorCategory } from '@/lib/utils/favor'

// ─── helper: shape de retorno compartilhado ───────────────
function formatCharacter<T extends {
  id: string; name: string; race: { name: string; isCorrupted: boolean }; element: string; level: number; birthRank: BaseRank; rankLosses: number;
  category: string; agilidade: number; inteligencia: number; forca: number; vigor: number; sorte: number;
  pv: number; pvMax: number; pm: number; pmMax: number;
}, I extends { id: string; ownerId: string | null }>(char: T, campaignItems: I[], currency = 100): ProfileCharacter {
  const inventory = campaignItems
    .filter((item) => item.ownerId === char.id)
    .map((item) => {
      const catalogItem = (item as I & { catalogItem?: Record<string, unknown> | null }).catalogItem
      if (!catalogItem) return item
      return { ...item, ...catalogItem, id: item.id, ownerId: item.ownerId, quantity: (item as I & { quantity?: number }).quantity, equipmentDurability: (item as I & { equipmentDurability?: number | null }).equipmentDurability }
    })
  return {
    ...char,
    race: char.race.name,
    element: char.element as CharacterElement,
    rank: calcCurrentRank(char.level, char.birthRank, char.race.isCorrupted, char.rankLosses),
    category: char.category as CharacterCategory,
    stats: {
      agilidade:    char.agilidade,
      inteligencia: char.inteligencia,
      forca:        char.forca,
      vigor:        char.vigor,
      sorte:        char.sorte,
    },
    pv:    char.pv,
    pvMax: char.pvMax,
    pm:    char.pm,
    pmMax: char.pmMax,
    currency,
    inventory,
  } as unknown as ProfileCharacter
}

export async function getCharactersByActiveCampaign() {
  const session = await auth()
  if (!session?.user?.id) return []

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, campaign: { archived: false } },
    select: { campaignId: true, role: true },
  })
  if (!membership) return []

  const isMaster = membership.role === 'MASTER'
  const visibleWhere = isMaster
    ? { campaignId: membership.campaignId }
    : { campaignId: membership.campaignId, OR: [{ isLocked: false }, { playerId: session.user.id }] }
  const [visibleCharacters, ownCharacters] = await Promise.all([
    prisma.character.findMany({
      where: visibleWhere,
      select: { id: true, playerId: true, name: true, image: true, portraitImage: true, rankLosses: true, level: true, birthRank: true, element: true, worldSlug: true, category: true, isLocked: true, race: { select: { name: true, isCorrupted: true } } },
    }),
    isMaster ? Promise.resolve([]) : prisma.character.findMany({
      where: { campaignId: membership.campaignId, playerId: session.user.id },
      include: { race: true, skills: true },
    }),
  ])

  const ownIds = ownCharacters.map((character) => character.id)
  const items = await prisma.inventoryItem.findMany({
    where: { campaignId: membership.campaignId, ...(isMaster ? {} : { ownerId: { in: ownIds }, catalogItem: { isLocked: false } }) },
    include: { catalogItem: true },
  })
  const fullCharacters = isMaster
    ? await prisma.character.findMany({ where: { campaignId: membership.campaignId }, include: { race: true, skills: true } })
    : ownCharacters
  const profileItems = items
  const [favors] = await Promise.all([
    ownIds.length ? prisma.characterAffinity.findMany({
      where: { campaignId: membership.campaignId, targetCharacterId: { in: ownIds } },
      select: { sourceCharacterId: true, targetCharacterId: true, value: true },
    }) : Promise.resolve([]),
  ])
  const currencyById = new Map(fullCharacters.map((character) => [character.id, character.currency]))
  const favorByPair = new Map(favors.map(row => [`${row.sourceCharacterId}:${row.targetCharacterId}`, row.value]))
  const ownById = new Map(fullCharacters.map((character) => [character.id, character]))

  return visibleCharacters.map((visible) => {
    const complete = ownById.get(visible.id)
    if (!isMaster && complete) {
      const formatted = formatCharacter(complete, profileItems, currencyById.get(complete.id) ?? 100)
      return {
        ...formatted,
        favorByCharacter: ownCharacters.map(own => ({
          characterName: own.name,
          category: getFavorCategory(complete.category as CharacterCategory, favorByPair.get(`${complete.id}:${own.id}`) ?? 0),
        })),
      }
    }
    if (isMaster && complete) return formatCharacter(complete, profileItems, currencyById.get(complete.id) ?? 100)
    return {
      id: visible.id,
      name: visible.name,
      image: visible.image,
      portraitImage: visible.portraitImage,
      rank: calcCurrentRank(visible.level, visible.birthRank, visible.race.isCorrupted, visible.rankLosses),
      element: visible.element as CharacterElement,
      race: visible.race.name,
      worldSlug: visible.worldSlug,
      category: visible.category as CharacterCategory,
    }
  })
}

export async function getCharacterById(id: string) {
  const session = await auth()
  if (!session?.user?.id) return null

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true },
    select: { campaignId: true, role: true },
  })
  if (!membership) return null

  const char = await prisma.character.findFirst({
    where: { id, campaignId: membership.campaignId },
    include: {
      race: true,
      skills: true,
      campaign: { include: { items: { include: { catalogItem: true } } } },
    },
  })

  if (!char || membership.role !== 'MASTER') return null
  const items = char.campaign.items
  return formatCharacter(char, items, char.currency ?? 100)
}

export async function getMyCharacter() {
  const session = await auth()
  if (!session?.user?.id) return null

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true },
  })
  if (!membership) return null

  const char = await prisma.character.findFirst({
    where: {
      campaignId: membership.campaignId,
      playerId: session.user.id,
    },
    include: {
      race: true,
      skills: true,
      campaign: { include: { items: { include: { catalogItem: true } } } },
    },
  })

  if (!char) return null
  return formatCharacter(char, char.campaign.items.filter((item) => !item.catalogItem?.isLocked), char.currency ?? 100)
}

