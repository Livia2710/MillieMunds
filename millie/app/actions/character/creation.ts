'use server'

import { auth } from '@/auth'
import { findCampaignMembership } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import type { BaseRank } from '@/lib/generated/prisma'
import { revalidatePath } from 'next/cache'
import { calcCurrentRank, getRankMax } from '@/lib/utils/rank'
import { oneOf, validatedInteger, validatedText, validateImageUrl } from '@/lib/validation'
import { applyRaceAttributeModifiers } from '@/lib/utils/raceTraits'

// ─── createCharacter (Mestre cria NPC / monstro) ─────────
export async function createCharacter(data: {
  name: string
  category: string
  raceId: string
  element: string
  worldSlug: string
  image?: string
  portraitImage?: string
  level: number
  year?: number
  subject?: string
  occupation?: string
  dangerLevel?: string
  // atributos opcionais — Mestre pode definir ou deixar no mínimo da raça
  agilidade?: number
  inteligencia?: number
  forca?: number
  vigor?: number
  sorte?: number
  birthRank?: BaseRank
}) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'MASTER' },
  })
  if (!membership) throw new Error('Sem campanha ativa como Mestre')

  const name = validatedText(data.name, 'Nome do personagem', { min: 2, max: 80 })
  const category = oneOf(data.category, 'Categoria', ['aluno', 'professor', 'npc', 'monstro'] as const)
  const element = oneOf(data.element, 'Elemento', ['trevas', 'luz', 'terra', 'agua', 'vento', 'fogo'] as const)
  const worldSlug = validatedText(data.worldSlug, 'Mundo', { min: 1, max: 120 })
  const level = validatedInteger(data.level, 'Nível', 1, 10_000)
  const birthRank = oneOf(data.birthRank ?? 'D', 'Rank de nascença', ['E', 'D', 'C', 'B', 'A', 'S'] as const)
  const raceId = validatedText(data.raceId, 'Raça', { min: 1, max: 100 })
  const image = validateImageUrl(data.image, 'Imagem')
  const portraitImage = validateImageUrl(data.portraitImage, 'Recorte do retrato')
  const year = data.year === undefined ? undefined : validatedInteger(data.year, 'Ano', 1, 5)
  const subject = data.subject === undefined ? undefined : validatedText(data.subject, 'Matéria', { max: 100 })
  const occupation = data.occupation === undefined ? undefined : validatedText(data.occupation, 'Ocupação', { max: 100 })
  const dangerLevel = data.dangerLevel === undefined ? undefined : validatedText(data.dangerLevel, 'Nível de perigo', { max: 40 })

  const race = await prisma.race.findFirst({ where: { id: raceId, universeWorld: { universe: { campaignId: membership.campaignId } } }, select: { name: true, isCorrupted: true } })
  if (!race) throw new Error('Raça não encontrada nesta campanha')
  const characterRank = calcCurrentRank(level, birthRank, race.isCorrupted)
  const attributeMax = getRankMax(characterRank)
  const agilidade    = validatedInteger(data.agilidade ?? 1, 'Agilidade', 1, attributeMax)
  const inteligencia = validatedInteger(data.inteligencia ?? 1, 'Inteligência', 1, attributeMax)
  const forca        = validatedInteger(data.forca ?? 1, 'Força', 1, attributeMax)
  const vigor        = validatedInteger(data.vigor ?? 1, 'Vigor', 1, attributeMax)
  const sorte        = validatedInteger(data.sorte ?? 1, 'Sorte', 1, attributeMax)
  const finalAttributes = applyRaceAttributeModifiers({ agilidade, inteligencia, forca, vigor, sorte }, race.name, characterRank)
  const pv           = 10 + finalAttributes.vigor        * 2
  const pm           = 10 + finalAttributes.inteligencia * 2

  await prisma.character.create({
    data: {
      name,
      category,
      element,
      worldSlug,
      birthRank: birthRank as BaseRank,
      raceId,
      campaignId:  membership.campaignId,
      image,
      portraitImage,
      isLocked: true,
      level,
      unspentAttributePoints: Math.floor((level - 1) / 5),
      year,
      subject,
      occupation,
      dangerLevel,
      ...finalAttributes,
      pv,
      pvMax: pv,
      pm,
      pmMax: pm,
    },
  })

  revalidatePath('/personagens')
}

// ─── createPlayerCharacter (Jogador cria o próprio) ───────
export async function createPlayerCharacter(data: {
  name: string
  category: string
  raceId: string
  element: string
  worldSlug: string
  image?: string
  portraitImage?: string
  year?: number
  subject?: string
  occupation?: string
  // atributos — obrigatórios aqui, vêm do form
  agilidade: number
  inteligencia: number
  forca: number
  vigor: number
  sorte: number
  pv: number
  pvMax: number
  pm: number
  pmMax: number
  birthRank: BaseRank
}) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Não autenticado')

  const membership = await findCampaignMembership({
    where: { userId: session.user.id, active: true, role: 'PLAYER' },
  })
  if (!membership) throw new Error('Sem campanha ativa')

  const name = validatedText(data.name, 'Nome do personagem', { min: 2, max: 80 })
  const worldSlug = validatedText(data.worldSlug, 'Mundo', { min: 1, max: 120 })
  const year = data.year === undefined ? undefined : validatedInteger(data.year, 'Ano', 1, 5)
  const subject = data.subject === undefined ? undefined : validatedText(data.subject, 'Matéria', { max: 100 })
  const occupation = data.occupation === undefined ? undefined : validatedText(data.occupation, 'Ocupação', { max: 100 })
  const image = validateImageUrl(data.image, 'Imagem')
  const portraitImage = validateImageUrl(data.portraitImage, 'Recorte do retrato')

  if (!['aluno', 'professor', 'npc'].includes(data.category)) throw new Error('Categoria inválida')
  const attributes = [data.agilidade, data.inteligencia, data.forca, data.vigor, data.sorte]
  if (attributes.some((value) => !Number.isInteger(value) || value < 1 || value > 10) || attributes.reduce((sum, value) => sum + value, 0) !== 25) {
    throw new Error('Os atributos devem ser inteiros entre 1 e 10, totalizando 25 pontos')
  }
  const race = await prisma.race.findFirst({ where: { id: data.raceId, universeWorld: { universe: { campaignId: membership.campaignId } } }, select: { name: true, baseRank: true, element: true } })
  if (!race) throw new Error('Raça inválida')
  const allowedElements = ['trevas', 'luz', 'terra', 'agua', 'vento', 'fogo']
  const isRitualista = race.name.trim().toLocaleLowerCase('pt-BR') === 'ritualista' || race.element === 'escolha'
  const selectedElement = validatedText(data.element, 'Afinidade racial', { min: 2, max: 40 }).trim().toLocaleLowerCase('pt-BR')
  const raceElement = isRitualista ? selectedElement : race.element.trim().toLocaleLowerCase('pt-BR')
  if (!raceElement || raceElement === 'vazio' || (raceElement === 'escolha' && !isRitualista)) {
    throw new Error('A raça precisa ter uma afinidade definida. Vazio é uma condição, não uma afinidade.')
  }
  if ((isRitualista && !allowedElements.includes(selectedElement)) || (!isRitualista && selectedElement !== raceElement)) {
    throw new Error('O elemento não corresponde à raça escolhida')
  }
  const finalAttributes = applyRaceAttributeModifiers({
    agilidade: data.agilidade,
    inteligencia: data.inteligencia,
    forca: data.forca,
    vigor: data.vigor,
    sorte: data.sorte,
  }, race.name, race.baseRank)
  // Recalcula campos derivados e usa a raça cadastrada como fonte de verdade.
  const pvCalc  = 10 + finalAttributes.vigor * 2
  const pmCalc  = 10 + finalAttributes.inteligencia * 2

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "CampaignMember" WHERE "id" = ${membership.id} FOR UPDATE`
    const currentMembership = await tx.campaignMember.findFirst({
      where: { id: membership.id, userId: session.user.id, active: true, role: 'PLAYER' },
      select: { id: true },
    })
    if (!currentMembership) throw new Error('Sem campanha ativa')
    const existingCharacter = await tx.character.findFirst({
      where: { campaignId: membership.campaignId, playerId: session.user.id },
      select: { id: true },
    })
    if (existingCharacter) throw new Error('Você já possui um personagem nesta campanha')

    await tx.character.create({
      data: {
        name,
        category: data.category,
        element: raceElement,
        worldSlug,
        birthRank: race.baseRank,
        isLocked: false,
        raceId: data.raceId,
        campaignId: membership.campaignId,
        playerId: session.user.id,
        image,
        portraitImage,
        year,
        subject,
        occupation,
        ...finalAttributes,
        pv: pvCalc,
        pvMax: pvCalc,
        pm: pmCalc,
        pmMax: pmCalc,
      },
    })
  })

  revalidatePath('/perfil')
}
