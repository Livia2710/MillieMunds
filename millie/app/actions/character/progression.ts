'use server'

import { auth } from '@/auth'
import { findCampaignMembership } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { calcCurrentRank, calcXpToNextLevel, calcFirstSkillUnlock, getRankMax } from '@/lib/utils/rank'
import { validatedInteger, validatedText } from '@/lib/validation'
import { createCampaignEvent } from '@/lib/campaign-events'

export async function consumeSpecialCard(cardId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const card = await prisma.specialCard.findFirst({ where: { id: cardId, isAvailable: true, character: { playerId: session.user.id, campaign: { archived: false, members: { some: { userId: session.user.id, active: true, role: 'PLAYER' } } } } }, select: { id: true, characterId: true } })
  if (!card) throw new Error('Carta especial indisponível')

  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${card.characterId} FOR UPDATE`
    const character = await tx.character.findFirst({ where: { id: card.characterId, playerId: session.user.id }, select: { specialCardUsedThisScene: true } })
    if (!character) throw new Error('Personagem não encontrado')
    if (character.specialCardUsedThisScene) throw new Error('Você já usou uma carta especial nesta cena. O Mestre precisa iniciar uma nova cena.')
    const result = await tx.specialCard.updateMany({ where: { id: card.id, isAvailable: true }, data: { isAvailable: false, usedAt: new Date() } })
    if (result.count === 0) throw new Error('Carta especial indisponível')
    await tx.character.update({ where: { id: card.characterId }, data: { specialCardUsedThisScene: true } })
  })
  return prisma.specialCard.findUnique({ where: { id: card.id } })
}

export async function spendAttributePoint(characterId: string, attribute: 'agilidade' | 'inteligencia' | 'forca' | 'vigor' | 'sorte') {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')
  const membership = await findCampaignMembership({ where: { userId: session.user.id, active: true, role: 'PLAYER' }, select: { campaignId: true } })
  if (!membership) throw new Error('Sem campanha ativa como jogador')
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE`
    const character = await tx.character.findFirst({ where: { id: characterId, campaignId: membership.campaignId, playerId: session.user.id }, include: { race: { select: { isCorrupted: true } } } })
    if (!character) throw new Error('Personagem não encontrado')
    if (character.unspentAttributePoints < 1) throw new Error('Você não tem pontos de atributo disponíveis')
    const rank = calcCurrentRank(character.level, character.birthRank, character.race.isCorrupted, character.rankLosses)
    const current = character[attribute]
    const maximum = getRankMax(rank)
    if (current >= maximum) throw new Error(`Esse atributo já atingiu o limite do Rank ${rank} (${maximum})`)
    const updated = await tx.character.update({ where: { id: characterId }, data: { [attribute]: current + 1, unspentAttributePoints: { decrement: 1 } }, select: { agilidade: true, inteligencia: true, forca: true, vigor: true, sorte: true, unspentAttributePoints: true } })
    await createCampaignEvent(tx, {
      campaignId: membership.campaignId,
      actorUserId: session.user.id,
      targetCharacterId: character.id,
      type: 'ATTRIBUTE_POINT_SPENT',
      summary: `${character.name} gastou um ponto de atributo.`,
    })
    return { value: updated[attribute], remaining: updated.unspentAttributePoints }
  })
  revalidatePath('/perfil')
  revalidatePath('/mestre')
  return result
}

// ─── addXp ────────────────────────────────────────────────
// Adiciona XP ao personagem e processa level up(s) automaticamente.
// O custo por nível usa o birthRank da raça ATUAL (evolvedRaceId ?? raceId).
// Pode subir vários níveis de uma vez se o XP for suficiente.
// Apenas o Mestre pode chamar esta action.

export async function addXp(characterId: string, amount: number) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Apenas o Mestre pode conceder XP')
  if (!Number.isInteger(amount) || amount < 1 || amount > 100_000) throw new Error('Quantidade de XP inválida')

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE`
    const char = await tx.character.findFirst({
      where: { id: characterId, campaignId: membership.campaignId },
      include: { race: { include: { skills: true } }, skills: true },
    })
    if (!char) throw new Error('Personagem não encontrado')

    let currentBirthRank: string = char.race.baseRank
    if (char.evolvedRaceId) {
      const evolvedRace = await tx.race.findUnique({
        where: { id: char.evolvedRaceId },
        select: { baseRank: true },
      })
      if (evolvedRace) currentBirthRank = evolvedRace.baseRank
    }

    let currentLevel = char.level
    let currentXp = char.xp + amount
    while (true) {
      const xpNeeded = calcXpToNextLevel(currentBirthRank)
      if (currentXp < xpNeeded) break
      currentXp -= xpNeeded
      currentLevel += 1
    }
    const newMaxXp = calcXpToNextLevel(currentBirthRank)
    const attributePointsAwarded = Math.floor((currentLevel - 1) / 5) - Math.floor((char.level - 1) / 5)

    await tx.character.update({
      where: { id: characterId },
      data: { xp: currentXp, level: currentLevel, maxXp: newMaxXp, unspentAttributePoints: { increment: attributePointsAwarded } },
    })
    const xpSummary = `${char.name} recebeu ${amount} XP.`
    await createCampaignEvent(tx, {
      campaignId: membership.campaignId,
      actorUserId: session.user.id,
      targetCharacterId: char.id,
      type: 'XP_GRANTED',
      summary: xpSummary,
      notices: char.playerId ? [{
        userId: char.playerId,
        preference: 'progressao',
        type: 'xp_received',
        title: 'XP recebido',
        message: `Você recebeu ${amount} XP.`,
        href: '/perfil',
        inInbox: false,
      }] : [],
    })
    if (currentLevel > char.level) {
      const previousRank = calcCurrentRank(char.level, char.birthRank, char.race.isCorrupted, char.rankLosses)
      const newRank = calcCurrentRank(currentLevel, char.birthRank, char.race.isCorrupted, char.rankLosses)
      const rankChanged = newRank !== previousRank
      const levelSummary = rankChanged
        ? `${char.name} subiu para o nível ${currentLevel} e alcançou o Rank ${newRank}.`
        : `${char.name} subiu para o nível ${currentLevel}.`
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId,
        actorUserId: session.user.id,
        targetCharacterId: char.id,
        type: rankChanged ? 'RANK_UP' : 'LEVEL_UP',
        summary: levelSummary,
        notices: char.playerId ? [{
          userId: char.playerId,
          preference: 'progressao',
          type: rankChanged ? 'rank_up' : 'level_up',
          title: rankChanged ? 'Rank aumentado' : 'Nível aumentado',
          message: levelSummary.replace(`${char.name} `, 'Você '),
          href: '/perfil',
        }] : [],
      })
    }
    for (const skillName of new Set([
      ...char.race.skills
        .filter((skill) => {
          const requiredLevel = Math.max(skill.levelRequired, calcFirstSkillUnlock(char.birthRank))
          return char.level < requiredLevel && currentLevel >= requiredLevel
        })
        .map((skill) => skill.name),
      ...char.skills
        .filter((skill) => skill.isUnlocked && char.level < skill.requiredCharacterLevel && currentLevel >= skill.requiredCharacterLevel)
        .map((skill) => skill.name),
    ])) {
      const skillSummary = `${skillName} foi desbloqueada para ${char.name}.`
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId,
        actorUserId: session.user.id,
        targetCharacterId: char.id,
        type: 'SKILL_UNLOCKED',
        summary: skillSummary,
        notices: char.playerId ? [{
          userId: char.playerId,
          preference: 'habilidadesDesbloqueadas',
          type: 'skill_unlocked',
          title: 'Habilidade desbloqueada',
          message: skillSummary.replace(` para ${char.name}`, ''),
          href: '/habilidades',
        }] : [],
      })
    }
    return {
      newLevel: currentLevel,
      newXp: currentXp,
      maxXp: newMaxXp,
      leveledUp: currentLevel > char.level,
      levelsGained: currentLevel - char.level,
      attributePointsAwarded,
      unspentAttributePoints: char.unspentAttributePoints + attributePointsAwarded,
    }
  })

  revalidatePath('/personagens')
  revalidatePath('/perfil')
  revalidatePath('/mestre')

  return {
    newLevel: result.newLevel,
    newXp: result.newXp,
    maxXp: result.maxXp,
    leveledUp: result.leveledUp,
    levelsGained: result.levelsGained,
    attributePointsAwarded: result.attributePointsAwarded,
    unspentAttributePoints: result.unspentAttributePoints,
  }
}

// ─── applyRaceEvolution ───────────────────────────────────
// Aplica a escolha de evolução de raça de um personagem.
// A escolha (ASCENSAO | CORRUPCAO | PERMANENCIA) é do JOGADOR,
// mas o Mestre confirma/executa pelo painel.
//
// Ao evoluir:
// - evolvedRaceId recebe o id da nova raça
// - racePath recebe o caminho escolhido
// - birthRank do personagem NÃO é alterado diretamente —
//   o custo de XP passa a usar o baseRank da nova raça (via evolvedRaceId)
// - birthRank de nascença (original) é preservado para cálculo de
//   primeiro despertar de habilidade

export async function applyRaceEvolution(
  characterId: string,
  path: 'ASCENSAO' | 'CORRUPCAO' | 'PERMANENCIA'
) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Apenas o Mestre pode aplicar evolução de raça')

  const char = await prisma.character.findFirst({
    where: { id: characterId, campaignId: membership.campaignId },
    include: {
      race: {
        include: { evolutions: true },
      },
    },
  })
  if (!char) throw new Error('Personagem não encontrado')
  if (char.racePath !== null) throw new Error('Este personagem já escolheu um caminho')

  // PERMANENCIA: apenas registra o caminho, sem trocar de raça
  if (path === 'PERMANENCIA') {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.character.updateMany({
        where: { id: characterId, campaignId: membership.campaignId, racePath: null },
        data: { racePath: 'PERMANENCIA' },
      })
      if (updated.count === 0) throw new Error('Este personagem já escolheu um caminho')
      const summary = `${char.name} escolheu permanecer na raça ${char.race.name}.`
      await createCampaignEvent(tx, {
        campaignId: membership.campaignId,
        actorUserId: session.user.id,
        targetCharacterId: char.id,
        type: 'RACE_EVOLUTION',
        summary,
        notices: char.playerId ? [{
          userId: char.playerId,
          preference: 'progressao',
          type: 'race_evolution',
          title: 'Escolha de evolução registrada',
          message: summary.replace(`${char.name} `, 'Você '),
          href: '/perfil',
        }] : [],
      })
    })

    revalidatePath('/mestre')
    revalidatePath('/personagens')
    return { path: 'PERMANENCIA', newRaceName: null }
  }

  // ASCENSAO ou CORRUPCAO: encontra a evolução correspondente
  const evolution = char.race.evolutions.find(
    (e) => e.path === path && char.level >= e.levelRequired
  )
  if (!evolution) {
    throw new Error(
      `Evolução ${path} não disponível para ${char.race.name} no nível ${char.level}`
    )
  }

  // busca a raça de destino pelo nome (toRaceName definido no seed)
  const targetRace = await prisma.race.findFirst({
    where: { name: evolution.toRaceName, universeWorldId: char.race.universeWorldId },
    select: { id: true, name: true, baseRank: true },
  })
  if (!targetRace) {
    throw new Error(
      `Raça de destino "${evolution.toRaceName}" não encontrada no banco`
    )
  }

  // recalcula maxXp com o birthRank da nova raça
  const newMaxXp = calcXpToNextLevel(targetRace.baseRank)

  await prisma.$transaction(async (tx) => {
    const updated = await tx.character.updateMany({
      where: { id: characterId, campaignId: membership.campaignId, racePath: null },
      data: {
        racePath:      path,
        evolvedRaceId: targetRace.id,
        raceId:        targetRace.id,  // raça ativa agora é a nova
        maxXp:         newMaxXp,
      },
    })
    if (updated.count === 0) throw new Error('Este personagem já escolheu um caminho')
    const summary = `${char.name} evoluiu para a raça ${targetRace.name}.`
    await createCampaignEvent(tx, {
      campaignId: membership.campaignId,
      actorUserId: session.user.id,
      targetCharacterId: char.id,
      type: 'RACE_EVOLUTION',
      summary,
      notices: char.playerId ? [{
        userId: char.playerId,
        preference: 'progressao',
        type: 'race_evolution',
        title: 'Raça evoluída',
        message: summary.replace(`${char.name} `, 'Você '),
        href: '/perfil',
      }] : [],
    })
  })

  revalidatePath('/mestre')
  revalidatePath('/personagens')
  revalidatePath('/perfil')

  return {
    path,
    newRaceName:  targetRace.name,
    newBirthRank: targetRace.baseRank,
  }
}

// ─── updateCharacterPoints ────────────────────────────────
// Jogador ajusta PV/PM do próprio personagem durante a narrativa.
// Respeita os limites (0 ↔ pvMax / pmMax).

export async function updateCharacterPoints(
  characterId: string,
  data: { pv?: number; pm?: number }
) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'PLAYER' },
    select: { campaignId: true },
  })
  if (!membership) throw new Error('Sem campanha ativa como jogador')

  const char = await prisma.character.findFirst({
    where: {
      id: characterId,
      campaignId: membership.campaignId,
      playerId: session.user.id, // só o próprio jogador
    },
    select: { pvMax: true, pmMax: true, pv: true, pm: true },
  })
  if (!char) throw new Error('Personagem não encontrado')

  if (!data || typeof data !== 'object' || Array.isArray(data) || (data.pv === undefined && data.pm === undefined)) {
    throw new Error('Informe PV ou PM para atualizar')
  }
  if (data.pv !== undefined) validatedInteger(data.pv, 'PV', 0, char.pvMax)
  if (data.pm !== undefined) validatedInteger(data.pm, 'PM', 0, char.pmMax)

  const newPv = data.pv
  const newPm = data.pm

  await prisma.character.update({
    where: { id: characterId },
    data: {
      ...(newPv !== undefined && { pv: newPv }),
      ...(newPm !== undefined && { pm: newPm }),
    },
  })

  revalidatePath('/perfil')

  return {
    pv: newPv ?? char.pv,
    pm: newPm ?? char.pm,
  }
}

// ─── updateCharacterHistory ────────────────────────────────
// Pode editar: o próprio jogador dono do personagem, ou o Mestre.
export async function updateCharacterHistory(characterId: string, story: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true },
    select: { campaignId: true, role: true },
  })
  if (!membership) throw new Error('Sem campanha ativa')
  const validatedStory = validatedText(story, 'História', { max: 20_000, trim: false })

  const char = await prisma.character.findFirst({
    where: {
      id: characterId,
      campaignId: membership.campaignId,
      ...(membership.role === 'MASTER' ? {} : { playerId: session.user.id }),
    },
    select: { id: true },
  })
  if (!char) throw new Error('Você não tem permissão para editar este personagem')

  await prisma.character.update({
    where: { id: characterId },
    data: { story: validatedStory },
  })

  revalidatePath(`/personagens/${characterId}`)
}
