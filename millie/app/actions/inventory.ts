'use server'

import { randomUUID } from 'node:crypto'
import { auth } from '@/auth'
import { findCampaignMembership, getActiveMembership, requireActiveMembership, requireUserId } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { oneOf, validatedInteger, validatedText, validateImageUrl } from '@/lib/validation'
import { createSlug } from '@/lib/utils/slug'
import { createCampaignEvent } from '@/lib/campaign-events'
import { sanitizeChapterRecord, validateChapterList } from '@/lib/utils/chapters'
import { calcInventoryCapacity } from '@/lib/utils/inventory'
import { getEquipmentMaxDurability, getEquipmentPrice, getEquipmentPropertyLimit } from '@/lib/utils/equipment'
import { NATIVE_EQUIPMENT_EFFECTS, type EquipmentEffectRecord, type EquipmentEffectRule, type EquipmentSubtype } from '@/lib/types/inventory'
import { Prisma } from '@/lib/generated/prisma'

type Tx = Prisma.TransactionClient

async function assertRoom(tx: Tx, campaignId: string, characterId: string) {
  const c = await tx.character.findFirst({ where: { id: characterId, campaignId }, select: { level: true, forca: true, birthRank: true, rankLosses: true, race: { select: { isCorrupted: true } } } })
  if (!c) throw new Error('Personagem não encontrado nesta campanha')
  const used = await tx.inventoryItem.count({ where: { campaignId, ownerId: characterId } })
  const capacity = calcInventoryCapacity(c)
  if (used >= capacity) throw new Error(`Inventário cheio (${used}/${capacity}). Marque "forçar entrega" para ignorar o limite.`)
}
const ITEM_CATEGORIES = ['equipamento', 'consumivel', 'ingrediente', 'material', 'reliquia', 'livro', 'outro'] as const
const ITEM_RARITIES = ['comum', 'incomum', 'raro', 'epico', 'lendario', 'mitico'] as const

type InventoryItemWithCatalog = Prisma.InventoryItemGetPayload<{ include: { catalogItem: true } }>

function flattenCatalogItem<T extends InventoryItemWithCatalog>(item: T) {
  const { catalogItem, ...instance } = item
  if (!catalogItem) return { ...instance, price: 0 }
  return {
    ...instance,
    catalogItemId: catalogItem.id,
    name: catalogItem.name,
    category: catalogItem.category,
    rarity: catalogItem.rarity,
    price: catalogItem.price,
    image: catalogItem.image,
    worldSlug: catalogItem.worldSlug,
    isLocked: catalogItem.isLocked,
    isDraft: catalogItem.isDraft,
    forgedBy: catalogItem.forgedBy,
    effect: catalogItem.effect,
    equipmentType: catalogItem.equipmentType,
    equipmentSubtype: catalogItem.equipmentSubtype,
    equipmentEffects: catalogItem.equipmentEffects,
    equipmentMaxDurability: catalogItem.equipmentMaxDurability,
    origin: catalogItem.origin,
    consumableType: catalogItem.consumableType,
    author: catalogItem.author,
    coverType: catalogItem.coverType,
    coverColor: catalogItem.coverColor,
    coverImage: catalogItem.coverImage,
    pageColor: catalogItem.pageColor,
    pageTexture: catalogItem.pageTexture,
    pageHeader: catalogItem.pageHeader,
    pageFooter: catalogItem.pageFooter,
  }
}

function validateEquipmentConfiguration(typeValue: unknown, subtypeValue: unknown, rarity: (typeof ITEM_RARITIES)[number], effectsValue: unknown) {
  const equipmentType = oneOf(typeValue, 'Tipo de equipamento', ['arma', 'armadura', 'escudo', 'outro'] as const)
  const subtypeOptions = equipmentType === 'arma' ? ['corpo_a_corpo', 'leve', 'distancia', 'foco_magico'] as const
    : equipmentType === 'armadura' ? ['leve_armadura', 'media_armadura', 'pesada_armadura'] as const : [] as const
  const equipmentSubtype = subtypeOptions.length ? oneOf(subtypeValue, 'Subtipo de equipamento', subtypeOptions) : null
  const propertyLimit = equipmentType === 'outro' ? 8 : getEquipmentPropertyLimit(rarity)
  if (!Array.isArray(effectsValue) || effectsValue.length > propertyLimit) throw new Error(`Este equipamento permite até ${propertyLimit} propriedade(s)`)

  const seen = new Set<string>()
  const equipmentEffects = effectsValue.map((rawEffect): EquipmentEffectRecord => {
    if (!rawEffect || typeof rawEffect !== 'object') throw new Error('Efeito de equipamento inválido')
    const input = rawEffect as { rule?: unknown; name?: unknown; description?: unknown }
    const rule = oneOf(input.rule, 'Tipo do efeito', ['perfurante', 'contundente', 'longa', 'elemental', 'espiritual', 'rapida', 'resistencia', 'leveza', 'firmeza', 'reflexo', 'custom'] as const) as EquipmentEffectRule
    if (seen.has(rule) && rule !== 'custom') throw new Error('Este efeito nativo já foi adicionado')
    seen.add(rule)

    let name: string
    let description: string
    if (rule === 'custom') {
      name = validatedText(input.name, 'Nome do efeito', { min: 1, max: 80 })
      description = validatedText(input.description, 'Descrição do efeito', { min: 1, max: 1_000 })
    } else {
      const preset = equipmentType === 'outro' ? undefined : NATIVE_EQUIPMENT_EFFECTS[equipmentType].find(effect => effect.rule === rule)
      if (!preset) throw new Error('O efeito nativo não corresponde ao tipo do equipamento')
      name = preset.name
      description = preset.description
    }

    return {
      id: randomUUID(),
      rule,
      name,
      description,
    }
  })

  return { equipmentType, equipmentSubtype: equipmentSubtype as EquipmentSubtype | null, equipmentEffects }
}

export async function getItemsByActiveCampaign() {
  const session = await auth()
  if (!session?.user?.id) return []
  const membership = await getActiveMembership(session.user.id)
  if (!membership) return []
  const items = await prisma.inventoryItem.findMany({
    where: { campaignId: membership.campaignId, catalogItem: { isDraft: false } },
    include: { catalogItem: true },
  })
  const visible = membership.role === 'MASTER' ? items : items.filter((item) => !(item.catalogItem?.isLocked ?? item.isLocked))
  return visible.map((row) => {
    const item = flattenCatalogItem(row)
    return item.category === 'livro' ? { ...item, chapters: [] } : item
  })
}

export async function unlockItem(itemId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId },
    select: { id: true, catalogItemId: true },
  })
  if (!item) throw new Error('Item não encontrado nesta campanha')

  await prisma.$transaction([
    prisma.inventoryItem.update({ where: { id: item.id }, data: { isLocked: false } }),
    prisma.catalogItem.updateMany({ where: { id: item.catalogItemId ?? item.id, campaignId: membership.campaignId }, data: { isLocked: false } }),
  ])

  revalidatePath('/inventario')
}

/** Entrega a pilha inteira de um item a um personagem de jogador da campanha ativa. */
export async function assignInventoryItem(itemId: string, characterId: string | null) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId },
    select: { id: true, catalogItemId: true, name: true, ownerId: true, catalogItem: { select: { name: true } } },
  })
  if (!item) throw new Error('Item não encontrado nesta campanha')
  const itemName = item.catalogItem?.name ?? item.name

  let recipientId: string | null = null
  let recipientCharacterName = ''
  if (characterId) {
    const character = await prisma.character.findFirst({
      where: { id: characterId, campaignId: membership.campaignId, playerId: { not: null } },
      select: { playerId: true, name: true },
    })
    if (!character?.playerId) throw new Error('Personagem de jogador não encontrado nesta campanha')

    const playerMembership = await findCampaignMembership({
      where: { campaignId: membership.campaignId, userId: character.playerId, role: 'PLAYER', active: true },
      select: { id: true },
    })
    if (!playerMembership) throw new Error('O personagem não pertence a um jogador da campanha')
    recipientId = character.playerId
    recipientCharacterName = character.name
  }

  await prisma.$transaction(async tx => {
    await tx.inventoryItem.update({ where: { id: item.id }, data: { ownerId: characterId, ...(characterId ? { isLocked: false } : {}) } })
    if (characterId) await tx.catalogItem.updateMany({ where: { id: item.catalogItemId ?? item.id, campaignId: membership.campaignId }, data: { isLocked: false } })
    if (item.ownerId !== characterId) {
      const previousOwner = item.ownerId ? await tx.character.findFirst({ where: { id: item.ownerId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true } }) : null
      const notices = []
      if (recipientId) notices.push({ userId: recipientId, preference: 'itensAdicionados' as const, type: 'item_added', title: 'Novo item no inventário', message: `${itemName} foi entregue a ${recipientCharacterName}.`, href: '/inventario' })
      if (previousOwner?.playerId && previousOwner.playerId !== recipientId) notices.push({ userId: previousOwner.playerId, preference: 'itensAdicionados' as const, type: 'item_removed', title: 'Item retirado do inventário', message: `${itemName} foi retirado de ${previousOwner.name} pelo Mestre.`, href: '/inventario' })
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId, actorUserId: session.user.id, targetCharacterId: characterId ?? previousOwner?.id,
        type: 'ITEM_TRANSFERRED', summary: `Mestre transferiu ${itemName}${previousOwner ? ` de ${previousOwner.name}` : ''}${characterId ? ` para ${recipientCharacterName}` : ' de volta ao estoque'}.`, notices,
      })
    }
  })

  revalidatePath('/inventario')
  revalidatePath('/perfil')
  revalidatePath('/personagens')
  revalidatePath('/mestre')
}

export async function transferInventoryItem(itemId: string, characterId: string | null, quantity: number, force = false) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId },
    include: { chapters: true, catalogItem: true },
  })
  if (!item) throw new Error('Item não encontrado nesta campanha')
  const itemCategory = item.catalogItem?.category ?? item.category
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) {
    throw new Error('Quantidade inválida para transferência')
  }
  if (itemCategory === 'livro' && quantity !== item.quantity) {
    throw new Error('Livros só podem ser transferidos por inteiro')
  }

  let recipientId: string | null = null
  let recipientCharacterName = ''
  if (characterId) {
    const character = await prisma.character.findFirst({
      where: { id: characterId, campaignId: membership.campaignId, playerId: { not: null } },
      select: { playerId: true, name: true },
    })
    if (!character?.playerId) throw new Error('Personagem de jogador não encontrado nesta campanha')
    const playerMembership = await findCampaignMembership({
      where: { campaignId: membership.campaignId, userId: character.playerId, role: 'PLAYER', active: true },
      select: { id: true },
    })
    if (!playerMembership) throw new Error('O personagem não pertence a um jogador da campanha')
    recipientId = character.playerId
    recipientCharacterName = character.name
  }

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "InventoryItem" WHERE "id" = ${item.id} FOR UPDATE`
    const lockedItem = await tx.inventoryItem.findFirst({ where: { id: item.id, campaignId: membership.campaignId }, include: { catalogItem: true } })
    if (!lockedItem) throw new Error('Item não encontrado nesta campanha')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > lockedItem.quantity) {
      throw new Error('Quantidade inválida para transferência')
    }
    const lockedName = lockedItem.catalogItem?.name ?? lockedItem.name
    const lockedCategory = lockedItem.catalogItem?.category ?? lockedItem.category
    if (lockedCategory === 'livro' && quantity !== lockedItem.quantity) {
      throw new Error('Livros só podem ser transferidos por inteiro')
    }

    if (characterId && lockedItem.ownerId !== characterId && !force) await assertRoom(tx, membership.campaignId, characterId)

    if (quantity === lockedItem.quantity) {
      await tx.inventoryItem.update({
        where: { id: lockedItem.id },
        data: { ownerId: characterId, ...(characterId ? { isLocked: false } : {}) },
      })
      if (characterId) await tx.catalogItem.updateMany({ where: { id: lockedItem.catalogItemId ?? lockedItem.id, campaignId: membership.campaignId }, data: { isLocked: false } })
    } else {
      await tx.inventoryItem.update({ where: { id: lockedItem.id }, data: { quantity: lockedItem.quantity - quantity } })
      await tx.inventoryItem.create({
      data: {
        catalogItemId: lockedItem.catalogItemId ?? lockedItem.id,
        name: lockedName,
        slug: `${lockedItem.slug}-${crypto.randomUUID().slice(0, 8)}`,
        category: lockedCategory,
        rarity: lockedItem.catalogItem?.rarity ?? lockedItem.rarity,
        quantity,
        image: lockedItem.catalogItem?.image ?? lockedItem.image,
        worldSlug: lockedItem.catalogItem?.worldSlug ?? lockedItem.worldSlug,
        isLocked: characterId ? false : lockedItem.isLocked,
        campaignId: lockedItem.campaignId,
        ownerId: characterId,
        forgedBy: lockedItem.catalogItem?.forgedBy ?? lockedItem.forgedBy,
        effect: lockedItem.catalogItem?.effect ?? lockedItem.effect,
        equipmentType: lockedItem.catalogItem?.equipmentType ?? lockedItem.equipmentType,
        equipmentSubtype: lockedItem.catalogItem?.equipmentSubtype ?? lockedItem.equipmentSubtype,
        equipmentEffects: (lockedItem.catalogItem?.equipmentEffects ?? lockedItem.equipmentEffects) as Prisma.InputJsonValue | undefined,
        equipmentDurability: lockedItem.equipmentDurability,
        equipmentMaxDurability: lockedItem.catalogItem?.equipmentMaxDurability ?? lockedItem.equipmentMaxDurability,
        origin: lockedItem.catalogItem?.origin ?? lockedItem.origin,
        consumableType: lockedItem.catalogItem?.consumableType ?? lockedItem.consumableType,
        author: lockedItem.catalogItem?.author ?? lockedItem.author,
        coverType: lockedItem.catalogItem?.coverType ?? lockedItem.coverType,
        coverColor: lockedItem.catalogItem?.coverColor ?? lockedItem.coverColor,
        coverImage: lockedItem.catalogItem?.coverImage ?? lockedItem.coverImage,
        pageColor: lockedItem.pageColor,
        pageTexture: lockedItem.pageTexture,
        pageHeader: lockedItem.pageHeader,
        pageFooter: lockedItem.pageFooter,
      },
      })
    }
    if (lockedItem.ownerId !== characterId) {
      const previousOwner = lockedItem.ownerId ? await tx.character.findFirst({ where: { id: lockedItem.ownerId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true } }) : null
      const quantityLabel = `${quantity} ${quantity === 1 ? 'unidade' : 'unidades'} de ${lockedName}`
      const notices = []
      if (recipientId) notices.push({ userId: recipientId, preference: 'itensAdicionados' as const, type: 'item_added', title: 'Novo item no inventário', message: `${quantityLabel} ${quantity === 1 ? 'foi entregue' : 'foram entregues'} a ${recipientCharacterName}.`, href: '/inventario' })
      if (previousOwner?.playerId && previousOwner.playerId !== recipientId) notices.push({ userId: previousOwner.playerId, preference: 'itensAdicionados' as const, type: 'item_removed', title: 'Item retirado do inventário', message: `${quantityLabel} foram retiradas de ${previousOwner.name} pelo Mestre.`, href: '/inventario' })
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId, actorUserId: session.user.id, targetCharacterId: characterId ?? previousOwner?.id,
        type: 'ITEM_TRANSFERRED', summary: `Mestre transferiu ${quantityLabel}${previousOwner ? ` de ${previousOwner.name}` : ''}${characterId ? ` para ${recipientCharacterName}` : ' de volta ao estoque'}.`, notices,
      })
    }
  })

  revalidatePath('/inventario')
  revalidatePath('/perfil')
  revalidatePath('/personagens')
}

/** Personagem de outro jogador que pode receber uma troca nesta campanha. */
export async function getPlayerInventoryTransferTargets() {
  const session = await auth()
  if (!session?.user?.id) return []
  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'PLAYER', campaign: { archived: false } },
    select: { campaignId: true },
  })
  if (!membership) return []
  const peers = await prisma.campaignMember.findMany({
    where: { campaignId: membership.campaignId, role: 'PLAYER', active: true, userId: { not: session.user.id } },
    select: { userId: true, user: { select: { username: true } } },
  })
  if (!peers.length) return []
  const ownerNames = new Map(peers.map(peer => [peer.userId, peer.user.username || 'Jogador']))
  const characters = await prisma.character.findMany({
    where: { campaignId: membership.campaignId, playerId: { in: peers.map(peer => peer.userId) }, isLocked: false },
    select: { id: true, name: true, playerId: true },
    orderBy: { name: 'asc' },
  })
  return characters.map(character => ({
    id: character.id,
    name: character.name,
    playerName: ownerNames.get(character.playerId!) ?? 'Jogador',
  }))
}

/** Transfere uma pilha do personagem do jogador atual para outro jogador da mesma campanha. */
export async function transferPlayerInventoryItem(itemId: string, targetCharacterId: string, quantity: number) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const userId = session.user.id
  const membership = await findCampaignMembership({
    where: { userId, active: true, role: 'PLAYER', campaign: { archived: false } },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Entre em uma campanha ativa como jogador')
  if (!targetCharacterId) throw new Error('Escolha quem receberá o item')

  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "InventoryItem" WHERE "id" = ${itemId} AND "campaignId" = ${membership.campaignId} FOR UPDATE`
    const item = await tx.inventoryItem.findFirst({ where: { id: itemId, campaignId: membership.campaignId }, include: { catalogItem: true } })
    const itemName = item?.catalogItem?.name ?? item?.name
    const itemCategory = item?.catalogItem?.category ?? item?.category
    const itemIsDraft = item?.catalogItem?.isDraft ?? item?.isDraft
    const itemIsLocked = item?.catalogItem?.isLocked ?? item?.isLocked
    if (!item || itemIsDraft || itemIsLocked) throw new Error('Este item não pode ser transferido')
    if (!item.ownerId) throw new Error('Este item ainda pertence ao estoque do Mestre')
    const sender = await tx.character.findFirst({ where: { id: item.ownerId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true } })
    if (!sender || sender.playerId !== userId) throw new Error('Você só pode transferir itens dos seus personagens')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) throw new Error('Quantidade inválida para transferência')
    if (itemCategory === 'livro' && quantity !== item.quantity) throw new Error('Livros só podem ser transferidos por inteiro')

    const target = await tx.character.findFirst({
      where: { id: targetCharacterId, campaignId: membership.campaignId, playerId: { not: userId }, isLocked: false },
      select: { id: true, name: true, playerId: true, level: true, forca: true, birthRank: true, rankLosses: true, race: { select: { isCorrupted: true } } },
    })
    if (!target?.playerId) throw new Error('O personagem escolhido não pertence a outro jogador ativo desta campanha')
    const targetMembership = await tx.campaignMember.findFirst({
      where: { campaignId: membership.campaignId, userId: target.playerId, role: 'PLAYER', active: true },
      select: { id: true },
    })
    if (!targetMembership) throw new Error('O jogador escolhido não está ativo nesta campanha')

    // A exploração usa uma posição compartilhada; se houver sala ativa, todos os personagens
    // selecionáveis são considerados no mesmo local. Sem mapa ativo, a troca continua disponível.
    const [state] = await tx.$queryRaw<Array<{ currentMapId: string | null; currentRoomId: string | null }>>`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId" = ${membership.campaignId} FOR UPDATE`
    if (state?.currentMapId && state.currentRoomId) {
      const activeMap = await tx.explorationMap.findFirst({ where: { id: state.currentMapId, campaignId: membership.campaignId, isPublished: true, isEditing: false }, select: { id: true } })
      if (!activeMap) throw new Error('A localização compartilhada da campanha está indisponível')
    }

    await tx.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${target.id} FOR UPDATE`
    const used = await tx.inventoryItem.count({ where: { campaignId: membership.campaignId, ownerId: target.id } })
    const capacity = calcInventoryCapacity(target)
    if (used >= capacity) throw new Error(`O inventário de ${target.name} está cheio (${used}/${capacity}); a transferência foi cancelada`)

    if (quantity === item.quantity) {
      await tx.$executeRaw`UPDATE "InventoryItem" SET "ownerId" = ${target.id} WHERE "id" = ${item.id} AND "campaignId" = ${membership.campaignId}`
    } else {
      const splitId = randomUUID()
      const splitSlug = `${item.slug}-${splitId.slice(0, 8)}`
      await tx.$executeRaw`UPDATE "InventoryItem" SET "quantity" = ${item.quantity - quantity} WHERE "id" = ${item.id}`
      await tx.$executeRaw`INSERT INTO "InventoryItem" (
        "id","catalogItemId","name","slug","category","rarity","quantity","image","worldSlug","isLocked","isDraft","campaignId","ownerId",
        "forgedBy","effect","equipmentType","equipmentSubtype","equipmentEffects","equipmentDurability","equipmentMaxDurability",
        "origin","consumableType","author","coverType","coverColor","coverImage","pageColor","pageTexture","pageHeader","pageFooter"
      ) SELECT ${splitId},COALESCE("catalogItemId","id"),"name",${splitSlug},"category","rarity",${quantity},"image","worldSlug","isLocked","isDraft","campaignId",${target.id},
        "forgedBy","effect","equipmentType","equipmentSubtype","equipmentEffects","equipmentDurability","equipmentMaxDurability",
        "origin","consumableType","author","coverType","coverColor","coverImage","pageColor","pageTexture","pageHeader","pageFooter"
        FROM "InventoryItem" WHERE "id" = ${item.id} AND "campaignId" = ${membership.campaignId}`
    }
    await createCampaignEvent(tx, {
      campaignId: membership.campaignId, actorUserId: userId, targetCharacterId: target.id,
      type: 'PLAYER_ITEM_TRANSFERRED', summary: `${sender.name} transferiu ${quantity} ${quantity === 1 ? 'unidade' : 'unidades'} de ${itemName} para ${target.name}.`,
      notices: [{ userId, preference: 'itensAdicionados', type: 'item_transferred', title: 'Item transferido', message: `${quantity} ${quantity === 1 ? 'unidade' : 'unidades'} de ${itemName} foi transferida para ${target.name}.`, href: '/perfil' }, { userId: target.playerId, preference: 'itensAdicionados', type: 'item_received', title: 'Item recebido de outro jogador', message: `${quantity} ${quantity === 1 ? 'unidade' : 'unidades'} de ${itemName} foi transferida para ${target.name}.`, href: '/perfil' }],
    })
    return { itemName, targetName: target.name }
  })
  revalidatePath('/inventario')
  revalidatePath('/perfil')
  revalidatePath('/personagens')
  revalidatePath('/mapas')
  return { itemName: result.itemName, targetName: result.targetName, quantity }
}

export async function getPlayerCharactersForActiveCampaign() {
  const session = await auth()
  if (!session?.user?.id) return []

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) return []

  const playerMembers = await prisma.campaignMember.findMany({
    where: { campaignId: membership.campaignId, role: 'PLAYER', active: true },
    select: { userId: true },
  })
  const playerIds = playerMembers.map((member) => member.userId)
  if (!playerIds.length) return []

  return prisma.character.findMany({
    where: { campaignId: membership.campaignId, playerId: { in: playerIds } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
}

export async function createInventoryItem(data: {
  name: string
  category: string
  rarity: string
  quantity: number
  price?: number
  worldSlug?: string
  origin?: string
  effect?: string
  forgedBy?: string
  author?: string
  coverType?: string
  coverColor?: string
  image?: string
  coverImage?: string
  chapters?: { title: string; content: string }[]
  isDraft?: boolean
  equipmentType?: unknown
  equipmentSubtype?: unknown
  equipmentEffects?: unknown
  consumableType?: unknown
}) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const name = validatedText(data.name, 'Nome do item', { min: 1, max: 120 })
  const category = oneOf(data.category, 'Categoria do item', ITEM_CATEGORIES)
  const rarity = oneOf(data.rarity, 'Raridade do item', ITEM_RARITIES)
  const quantity = validatedInteger(data.quantity, 'Quantidade', 1, 1_000_000)
  const price = validatedInteger(data.price ?? 0, 'Preço', 0, 1_000_000_000)
  const equipment = category === 'equipamento'
    ? validateEquipmentConfiguration(data.equipmentType, data.equipmentSubtype, rarity, data.equipmentEffects)
    : null
  const consumableType = category === 'consumivel' && data.consumableType !== undefined
    ? oneOf(data.consumableType, 'Tipo de consumível', ['cura_pv', 'cura_pm', 'outro'] as const)
    : null
  const effectText = equipment
    ? equipment.equipmentEffects.map(item => `${item.name}: ${item.description}`).join('\n').slice(0, 2_000)
    : data.effect === undefined ? undefined : validatedText(data.effect, 'Efeito', { max: 2_000 })
  const worldSlug = data.worldSlug === undefined ? undefined : validatedText(data.worldSlug, 'Mundo', { max: 120 })
  const chapters = validateChapterList(data.chapters, true)
  const slug = createSlug(name)
  if (!slug) throw new Error('O nome precisa conter letras ou números')

  const itemId = await prisma.$transaction(async (tx) => {
    const catalog = await tx.catalogItem.create({
      data: {
      name,
      slug,
      category,
      rarity,
      price,
      worldSlug,
      origin: data.origin === undefined ? undefined : validatedText(data.origin, 'Origem', { max: 500 }),
      effect: effectText,
      forgedBy: data.forgedBy === undefined ? undefined : validatedText(data.forgedBy, 'Fabricante', { max: 120 }),
      author: data.author === undefined ? undefined : validatedText(data.author, 'Autor', { max: 120 }),
      coverType: data.coverType === undefined ? undefined : oneOf(data.coverType, 'Tipo de capa', ['color', 'image'] as const),
      coverColor: data.coverColor === undefined ? undefined : validatedText(data.coverColor, 'Cor da capa', { max: 40 }),
      image: data.image === undefined ? undefined : validateImageUrl(data.image, 'Imagem'),
      coverImage: data.coverImage === undefined ? undefined : validateImageUrl(data.coverImage, 'Imagem da capa'),
      campaignId: membership.campaignId,
      equipmentType: equipment?.equipmentType,
      equipmentSubtype: equipment?.equipmentSubtype,
      equipmentEffects: equipment?.equipmentEffects as Prisma.InputJsonValue | undefined,
      equipmentMaxDurability: equipment ? getEquipmentMaxDurability(rarity) : undefined,
      consumableType,
      isDraft: data.isDraft ?? false,
    },
    })
    const instanceSlug = `${slug}-${randomUUID().slice(0, 8)}`
    const item = await tx.inventoryItem.create({
      data: {
        catalogItemId: catalog.id,
        name,
        slug: instanceSlug,
        category,
        rarity,
        quantity,
        image: data.image === undefined ? undefined : validateImageUrl(data.image, 'Imagem'),
        worldSlug,
        isDraft: data.isDraft ?? false,
        campaignId: membership.campaignId,
        forgedBy: data.forgedBy === undefined ? undefined : validatedText(data.forgedBy, 'Fabricante', { max: 120 }),
        effect: effectText,
        equipmentType: equipment?.equipmentType,
        equipmentSubtype: equipment?.equipmentSubtype,
        equipmentEffects: equipment?.equipmentEffects as Prisma.InputJsonValue | undefined,
        equipmentDurability: equipment ? getEquipmentMaxDurability(rarity) : undefined,
        equipmentMaxDurability: equipment ? getEquipmentMaxDurability(rarity) : undefined,
        origin: data.origin === undefined ? undefined : validatedText(data.origin, 'Origem', { max: 500 }),
        consumableType,
        author: data.author === undefined ? undefined : validatedText(data.author, 'Autor', { max: 120 }),
        coverType: data.coverType === undefined ? undefined : oneOf(data.coverType, 'Tipo de capa', ['color', 'image'] as const),
        coverColor: data.coverColor === undefined ? undefined : validatedText(data.coverColor, 'Cor da capa', { max: 40 }),
        coverImage: data.coverImage === undefined ? undefined : validateImageUrl(data.coverImage, 'Imagem da capa'),
      },
      select: { id: true },
    })
    if (chapters?.length) await tx.itemChapter.createMany({
      data: chapters.map((chapter, order) => ({ ...chapter, order, itemId: item.id, catalogItemId: catalog.id })),
    })
    return item.id
  })
  revalidatePath('/inventario')
  revalidatePath('/mestre')
  return itemId
}

export async function getItemBySlug(slug: string) {
  const session = await auth()
  if (!session?.user?.id) return null

  const membership = await getActiveMembership(session.user.id)
  if (!membership) return null

  const row = await prisma.inventoryItem.findFirst({
    where: {
      campaignId: membership.campaignId,
      OR: [
        { slug, catalogItem: { isDraft: false } },
        { catalogItem: { slug, isDraft: false } },
      ],
    },
    include: {
      chapters: { orderBy: { order: 'asc' } },
      catalogItem: { include: { chapters: { orderBy: { order: 'asc' } } } },
    },
  })
  const item = row ? { ...flattenCatalogItem(row), chapters: row.catalogItem?.chapters ?? row.chapters } : null
  if (!item || (membership.role !== 'MASTER' && item.isLocked)) return null
  if (item.category === 'equipamento') {
    return { ...item, viewerRole: membership.role }
  }
  if (item.category === 'consumivel') {
    const canUseConsumable = membership.role === 'MASTER' || (!!item.ownerId && !!(await prisma.character.findFirst({ where: { id: item.ownerId, campaignId: membership.campaignId, playerId: session.user.id }, select: { id: true } })))
    return { ...item, viewerRole: membership.role, canUseConsumable }
  }
  if (item.category !== 'livro') return item
  return sanitizeChapterRecord(item)
}

export async function changeEquipmentDurability(itemId: string, action: 'wear' | 'repair' | 'replace') {
  const userId = await requireUserId()
  const membership = await requireActiveMembership(userId, 'MASTER')
  if (action !== 'wear' && action !== 'repair' && action !== 'replace') throw new Error('Ação de durabilidade inválida')
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "InventoryItem" WHERE "id" = ${itemId} AND "campaignId" = ${membership.campaignId} FOR UPDATE`
    const rows = await tx.$queryRaw<Array<{id:string;rarity:string;equipmentSubtype:string|null;equipmentDurability:number|null;equipmentMaxDurability:number|null;ownerId:string|null;name:string}>>`SELECT "id", "rarity", "equipmentSubtype", "equipmentDurability", "equipmentMaxDurability", "ownerId", "name" FROM "InventoryItem" WHERE "id" = ${itemId} AND "campaignId" = ${membership.campaignId} AND "category" = 'equipamento'`
    const item = rows[0]
    if (!item) throw new Error('Equipamento não encontrado nesta campanha')
    if (item.equipmentDurability === null || item.equipmentMaxDurability === null) throw new Error('Equipamentos Míticos não perdem durabilidade')
    if (action === 'wear') {
      if (item.equipmentDurability <= 0) throw new Error('Este equipamento já está Quebrado')
      const durability = item.equipmentDurability - 1
      await tx.$executeRaw`UPDATE "InventoryItem" SET "equipmentDurability" = ${durability} WHERE "id" = ${item.id}`
      return { name: item.name, durability, maxDurability: item.equipmentMaxDurability, repaired: false }
    }
    if (item.equipmentDurability > 0) throw new Error('Conserto e troca só estão disponíveis quando o equipamento está Quebrado')
    if (!item.ownerId) throw new Error('Entregue o item a um personagem antes de cobrar o conserto')
    const owner = await tx.character.findFirst({ where: { id: item.ownerId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true } })
    if (!owner) throw new Error('Personagem dono do equipamento não encontrado')
    const repairCost = Math.ceil(getEquipmentPrice(item.rarity, item.equipmentSubtype) * (action === 'repair' ? 0.3 : 0.5))
    const charged = await tx.$executeRaw`UPDATE "Character" SET "currency" = "currency" - ${repairCost} WHERE "id" = ${item.ownerId} AND "campaignId" = ${membership.campaignId} AND "currency" >= ${repairCost}`
    if (!charged) throw new Error(`O personagem precisa de ${repairCost} Estilhaços para consertar o item`)
    await tx.$executeRaw`UPDATE "InventoryItem" SET "equipmentDurability" = ${item.equipmentMaxDurability} WHERE "id" = ${item.id}`
    await createCampaignEvent(tx, {
      campaignId: membership.campaignId, actorUserId: userId, targetCharacterId: owner.id,
      type: 'CURRENCY_CHANGED', summary: `Mestre cobrou ${repairCost} Estilhaços de ${owner.name} pelo conserto de ${item.name}.`,
      notices: owner.playerId ? [{ userId: owner.playerId, preference: 'moedasAlteradas', type: 'currency_changed', title: 'Estilhaços gastos', message: `${repairCost} Estilhaços foram descontados do saldo de ${owner.name} pelo conserto de um equipamento.`, href: '/perfil' }] : [],
    })
    return { name: item.name, durability: item.equipmentMaxDurability, maxDurability: item.equipmentMaxDurability, repaired: action === 'repair', repairCost, replaced: action === 'replace' }
  })
  revalidatePath('/inventario')
  revalidatePath('/mestre')
  revalidatePath('/perfil')
  return result
}

/** Consome uma poção de cura e aplica a recuperação definida pela raridade. */
export async function useHealingPotion(itemId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({ where: { userId: session.user.id, active: true }, select: { campaignId: true, role: true } })
  if (!membership) throw new Error('Sem campanha ativa')

  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "InventoryItem" WHERE "id" = ${itemId} AND "campaignId" = ${membership.campaignId} FOR UPDATE`
    const item = await tx.inventoryItem.findFirst({
      where: { id: itemId, campaignId: membership.campaignId },
      include: { catalogItem: true },
    })
    const itemCategory = item?.catalogItem?.category ?? item?.category
    const itemName = item?.catalogItem?.name ?? item?.name
    const itemRarity = item?.catalogItem?.rarity ?? item?.rarity
    const consumableType = item?.catalogItem?.consumableType ?? item?.consumableType
    if (!item || !item.ownerId) throw new Error('A poção precisa estar no inventário de um personagem')
    if (itemCategory !== 'consumivel' || !['cura_pv', 'cura_pm'].includes(consumableType ?? '')) throw new Error('Este item não está configurado como poção de cura')

    const character = await tx.character.findFirst({ where: { id: item.ownerId, campaignId: membership.campaignId }, select: { id: true, name: true, playerId: true, pv: true, pvMax: true, pm: true, pmMax: true } })
    if (!character) throw new Error('Personagem dono da poção não encontrado')
    if (membership.role === 'PLAYER' && character.playerId !== session.user.id) throw new Error('Você não pode usar a poção de outro personagem')

    const percentage: Record<string, number> = { comum: 0.15, incomum: 0.25, raro: 0.4, epico: 0.4, lendario: 0.6, mitico: 0.6 }
    if (!itemRarity) throw new Error('Raridade de poção inválida')
    const amount = percentage[itemRarity]
    if (!amount) throw new Error('Raridade de poção inválida')
    const healsPv = consumableType === 'cura_pv'
    const current = healsPv ? character.pv : character.pm
    const maximum = healsPv ? character.pvMax : character.pmMax
    if (current >= maximum) throw new Error(healsPv ? 'Os PV já estão cheios' : 'Os PM já estão cheios')
    const recovered = Math.min(maximum - current, Math.max(1, Math.ceil(maximum * amount)))
    const conditions = itemRarity === 'epico'
      ? await tx.characterCondition.findMany({ where: { characterId: character.id, removedAt: null }, orderBy: { appliedAt: 'asc' }, take: 1, select: { id: true, type: true } })
      : itemRarity === 'mitico'
        ? await tx.characterCondition.findMany({ where: { characterId: character.id, removedAt: null }, select: { id: true, type: true } })
        : []

    await tx.character.update({ where: { id: character.id }, data: healsPv ? { pv: current + recovered } : { pm: current + recovered } })
    if (conditions.length) await tx.characterCondition.updateMany({ where: { id: { in: conditions.map(condition => condition.id) }, removedAt: null }, data: { removedAt: new Date() } })
    if (item.quantity > 1) await tx.$executeRaw`UPDATE "InventoryItem" SET "quantity" = "quantity" - 1 WHERE "id" = ${item.id}`
    else await tx.$executeRaw`DELETE FROM "InventoryItem" WHERE "id" = ${item.id}`

    await createCampaignEvent(tx, {
      campaignId: membership.campaignId, actorUserId: session.user.id, targetCharacterId: character.id,
      type: 'POTION_USED', summary: `${character.name} usou ${itemName} e recuperou ${recovered} ${healsPv ? 'PV' : 'PM'}.`,
    })
    for (const condition of conditions) {
      const label = condition.type.startsWith('custom:')
        ? (await tx.campaignConditionDefinition.findFirst({ where: { id: condition.type.slice(7), campaignId: membership.campaignId }, select: { name: true } }))?.name ?? 'condição personalizada'
        : condition.type
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId, actorUserId: session.user.id, targetCharacterId: character.id,
        type: 'CONDITION_REMOVED', summary: `${label} foi removida de ${character.name} pelo uso de uma poção.`,
      })
    }
    return { characterName: character.name, resource: healsPv ? 'PV' : 'PM', recovered, current: current + recovered, maximum, conditionsRemoved: conditions.length, potionName: itemName }
  })
  revalidatePath('/inventario')
  revalidatePath('/perfil')
  revalidatePath('/mestre')
  return result
}

// ─── deleteInventoryItem ────────────────────────────────────
export async function deleteInventoryItem(itemId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId },
    select: { id: true, catalogItemId: true },
  })
  if (!item) throw new Error('Item não encontrado nesta campanha')

  const catalogItemId = item.catalogItemId ?? item.id
  await prisma.$transaction(async tx => {
    await tx.itemChapter.deleteMany({ where: { itemId } })
    await tx.inventoryItem.delete({ where: { id: item.id } })
    const remainingInstances = await tx.inventoryItem.count({ where: { catalogItemId, campaignId: membership.campaignId } })
    if (!remainingInstances) {
      await tx.itemChapter.deleteMany({ where: { catalogItemId } })
      await tx.catalogItem.deleteMany({ where: { id: catalogItemId, campaignId: membership.campaignId } })
    }
  })

  revalidatePath('/inventario')
  revalidatePath('/mestre')
}

// ─── updateInventoryItem ────────────────────────────────────
// Edição de superfície: nome, quantidade e imagem.
export async function updateInventoryItem(
  itemId: string,
  data: {
    name: string; quantity: number; image?: string; category?: string; rarity?: string; price?: number
    worldSlug?: string; origin?: string; effect?: string; forgedBy?: string; consumableType?: string
    equipmentType?: unknown; equipmentSubtype?: unknown; equipmentEffects?: unknown
  }
) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId },
    select: { id: true, catalogItemId: true, category: true, rarity: true, equipmentDurability: true },
  })
  if (!item) throw new Error('Item não encontrado nesta campanha')
  const name = validatedText(data.name, 'Nome do item', { min: 1, max: 120 })
  const quantity = validatedInteger(data.quantity, 'Quantidade', 1, 1_000_000)
  const category = oneOf(data.category ?? item.category, 'Categoria do item', ITEM_CATEGORIES)
  if ((item.category === 'livro') !== (category === 'livro')) throw new Error('A categoria de livro é gerenciada pelo editor de livros')
  const rarity = oneOf(data.rarity ?? item.rarity, 'Raridade do item', ITEM_RARITIES)
  const price = data.price === undefined ? undefined : validatedInteger(data.price, 'Preço', 0, 1_000_000_000)
  const equipment = category === 'equipamento'
    ? validateEquipmentConfiguration(data.equipmentType, data.equipmentSubtype, rarity, data.equipmentEffects)
    : null
  const consumableType = category === 'consumivel'
    ? oneOf(data.consumableType ?? 'outro', 'Tipo de consumível', ['cura_pv', 'cura_pm', 'outro'] as const)
    : null
  const image = data.image === undefined ? undefined : validateImageUrl(data.image, 'Imagem') ?? null
  const worldSlug = data.worldSlug === undefined ? undefined : validatedText(data.worldSlug, 'Mundo', { max: 120 }) || null
  const origin = data.origin === undefined ? undefined : validatedText(data.origin, 'Origem', { max: 500 }) || null
  const forgedBy = data.forgedBy === undefined ? undefined : validatedText(data.forgedBy, 'Fabricante', { max: 120 }) || null
  const effect = equipment
    ? equipment.equipmentEffects.map(effect => `${effect.name}: ${effect.description}`).join('\n').slice(0, 2_000)
    : data.effect === undefined ? undefined : validatedText(data.effect, 'Descrição', { max: 2_000 }) || null
  const catalogItemId = item.catalogItemId ?? item.id

  await prisma.$transaction(async tx => {
    const existingCatalog = await tx.catalogItem.findFirst({ where: { id: catalogItemId, campaignId: membership.campaignId }, select: { id: true, price: true } })
    if (!existingCatalog) throw new Error('Definição do catálogo não encontrada nesta campanha')
    const maxDurability = equipment ? getEquipmentMaxDurability(rarity) : null
    const currentDurability = maxDurability === null
      ? null
      : Math.min(item.equipmentDurability ?? maxDurability, maxDurability)
    const sharedData = {
      name,
      category,
      rarity,
      price: price ?? existingCatalog.price,
      image,
      worldSlug,
      origin,
      effect,
      forgedBy,
      equipmentType: equipment?.equipmentType ?? null,
      equipmentSubtype: equipment?.equipmentSubtype ?? null,
      equipmentEffects: equipment ? equipment.equipmentEffects as Prisma.InputJsonValue : Prisma.DbNull,
      equipmentMaxDurability: maxDurability,
      consumableType,
    }
    await tx.catalogItem.update({
      where: { id: existingCatalog.id },
      data: sharedData,
    })
    await tx.inventoryItem.update({
      where: { id: item.id },
      data: {
        catalogItemId: existingCatalog.id,
        name,
        category,
        rarity,
        quantity,
        image,
        worldSlug,
        origin,
        effect,
        forgedBy,
        equipmentType: equipment?.equipmentType ?? null,
        equipmentSubtype: equipment?.equipmentSubtype ?? null,
        equipmentEffects: equipment ? equipment.equipmentEffects as Prisma.InputJsonValue : Prisma.DbNull,
        equipmentDurability: currentDurability,
        equipmentMaxDurability: maxDurability,
        consumableType,
      },
    })
  })

  revalidatePath('/inventario')
  revalidatePath(`/inventario/${itemId}`)
}
