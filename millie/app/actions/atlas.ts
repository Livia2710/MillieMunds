'use server'

import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { getActiveMembership, requireActiveMembership, requireUserId } from '@/lib/authorization'
import { oneOf, validatedText, validateImageUrl } from '@/lib/validation'
import { ELEMENT_KEYS } from '@/lib/catalogs'
import { revalidatePath } from 'next/cache'
import { copyAtlasUniverses } from '@/lib/atlas-copy'
import { buildAtlasImportPlan, type AtlasImportFiles } from '@/lib/atlas-csv-import'
import { ATLAS_CSV_FILES, encodeAtlasCsv, type AtlasCsvFileKey } from '@/lib/atlas-csv-format'
import { randomUUID } from 'node:crypto'

const VISIBILITY = ['PUBLIC', 'DISCOVERED', 'MASTER_ONLY'] as const
const UNIVERSE_KINDS = ['origin', 'universe', 'multiversal'] as const
const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const

export async function getAtlasTemplateChoices() {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const [templates, existing] = await Promise.all([
    prisma.universe.findMany({ where: { campaignId: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.universe.findMany({ where: { campaignId: membership.campaignId, sourceUniverseId: { not: null } }, select: { sourceUniverseId: true } }),
  ])
  const existingIds = new Set(existing.map((entry) => entry.sourceUniverseId))
  return templates.filter((template) => !existingIds.has(template.id))
}

export async function addAtlasTemplatesToCampaign(sourceUniverseIds: string[]) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  if (!Array.isArray(sourceUniverseIds) || sourceUniverseIds.length < 1 || sourceUniverseIds.length > 100) throw new Error('Selecione pelo menos um modelo do Atlas')
  const ids = [...new Set(sourceUniverseIds.map((id) => validatedText(id, 'Modelo do Atlas', { min: 1, max: 100 })))]
  await prisma.$transaction(async (tx) => {
    const templates = await tx.universe.findMany({ where: { id: { in: ids }, campaignId: null }, select: { id: true } })
    if (templates.length !== ids.length) throw new Error('Um ou mais modelos do Atlas não foram encontrados')
    await copyAtlasUniverses(tx, ids, membership.campaignId)
  })
  revalidatePath('/atlas')
}

export async function previewAtlasCsvImport(universeId: string, files: AtlasImportFiles) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(universeId, 'Universo', { min: 1, max: 100 })
  const target = await prisma.universe.findFirst({ where: { id, campaignId: membership.campaignId }, select: { id: true } })
  if (!target) throw new Error('Universo não encontrado na campanha ativa')
  const plan = await prisma.$transaction((tx) => buildAtlasImportPlan(tx, id, files))
  return {
    errors: plan.errors,
    warnings: plan.warnings,
    worldsToCreate: plan.worldsToCreate,
    counts: { races: plan.races.filter((race) => !race.existsId).length, skills: plan.skills.filter((skill) => !skill.existsId).length, evolutions: plan.evolutions.filter((evolution) => !evolution.exists).length, stages: plan.stages.filter((stage) => !plan.warnings.some((issue) => issue.file === 'etapas.csv' && issue.line === stage.line && issue.message.includes('habilidade já existe'))).length },
  }
}

function atlasImportKey(...parts: string[]) {
  return parts.map((part) => part.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')).join('\u0000')
}

function atlasCsvPipeList(values: string[]) {
  return values.map((value) => value.replaceAll('\\', '\\\\').replaceAll('|', '\\|')).join('|')
}

export async function importAtlasCsv(universeId: string, files: AtlasImportFiles) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(universeId, 'Universo', { min: 1, max: 100 })
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Universe" WHERE "id" = ${id} AND "campaignId" = ${membership.campaignId} FOR UPDATE`
    const universe = await tx.universe.findFirst({ where: { id, campaignId: membership.campaignId }, select: { id: true } })
    if (!universe) throw new Error('Universo não encontrado na campanha ativa')
    const plan = await buildAtlasImportPlan(tx, id, files)
    if (plan.errors.length) return { ok: false as const, errors: plan.errors, warnings: plan.warnings, worldsToCreate: plan.worldsToCreate, counts: { races: 0, skills: 0, evolutions: 0, stages: 0 } }

    const currentWorlds = await tx.universeWorld.findMany({ where: { universeId: id }, select: { id: true, name: true } })
    const worldIds = new Map(currentWorlds.map((world) => [atlasImportKey(world.name), world.id]))
    const newWorlds = plan.worldsToCreate.map((name) => ({ id: randomUUID(), name, description: '', imageUrl: null, visibility: 'PUBLIC', universeId: id }))
    if (newWorlds.length) {
      await tx.universeWorld.createMany({ data: newWorlds })
      for (const world of newWorlds) worldIds.set(atlasImportKey(world.name), world.id)
    }

    const existingRaces = await tx.race.findMany({ where: { universeWorld: { universeId: id } }, select: { id: true, name: true, universeWorld: { select: { name: true } } } })
    const raceIds = new Map(existingRaces.map((race) => [atlasImportKey(race.universeWorld.name, race.name), race.id]))
    const newRaces = plan.races.filter((race) => !race.existsId).map((race) => {
      const worldId = worldIds.get(atlasImportKey(race.world))
      if (!worldId) throw new Error(`Mundo não encontrado para a raça ${race.name}`)
      const raceId = randomUUID()
      raceIds.set(atlasImportKey(race.world, race.name), raceId)
      return { ...race.data, id: raceId, universeWorldId: worldId }
    })
    if (newRaces.length) await tx.race.createMany({ data: newRaces })
    for (const race of plan.races) if (race.existsId) raceIds.set(atlasImportKey(race.world, race.name), race.existsId)

    const existingSkills = await tx.raceSkill.findMany({ where: { race: { universeWorld: { universeId: id } } }, select: { id: true, name: true, race: { select: { name: true, universeWorld: { select: { name: true } } } } } })
    const skillIds = new Map(existingSkills.map((skill) => [atlasImportKey(skill.race.universeWorld.name, skill.race.name, skill.name), skill.id]))
    const newSkills = plan.skills.filter((skill) => !skill.existsId).map((skill) => {
      const raceId = raceIds.get(atlasImportKey(skill.world, skill.race))
      if (!raceId) throw new Error(`Raça não encontrada para a habilidade ${skill.name}`)
      const skillId = randomUUID()
      skillIds.set(atlasImportKey(skill.world, skill.race, skill.name), skillId)
      const stageRows = plan.stages.filter((stage) => atlasImportKey(stage.world, stage.race, stage.skill) === atlasImportKey(skill.world, skill.race, skill.name))
        .sort((a, b) => a.number - b.number)
      return { ...skill.data, evolutionStages: JSON.stringify(stageRows.map((stage) => stage.data)), id: skillId, raceId }
    })
    if (newSkills.length) await tx.raceSkill.createMany({ data: newSkills })
    for (const skill of plan.skills) if (skill.existsId) skillIds.set(atlasImportKey(skill.world, skill.race, skill.name), skill.existsId)

    const evolutionRows = plan.evolutions.filter((evolution) => !evolution.exists).map((evolution) => {
      const fromRaceId = raceIds.get(atlasImportKey(evolution.world, evolution.race))
      if (!fromRaceId) throw new Error(`Raça de origem não encontrada para evolução de ${evolution.race}`)
      return { id: randomUUID(), fromRaceId, toRaceName: evolution.to, path: evolution.path, levelRequired: evolution.level }
    })
    if (evolutionRows.length) await tx.raceEvolution.createMany({ data: evolutionRows })

    return {
      ok: true as const,
      warnings: plan.warnings,
      worldsCreated: newWorlds.length,
      counts: { races: newRaces.length, skills: newSkills.length, evolutions: evolutionRows.length, stages: newSkills.reduce((count, skill) => count + JSON.parse(skill.evolutionStages).length, 0) },
    }
  }, { maxWait: 10_000, timeout: 120_000 })
  if (result.ok) revalidatePath('/atlas')
  return result
}

export async function exportAtlasUniverseCsv(universeId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(universeId, 'Universo', { min: 1, max: 100 })
  const universe = await prisma.universe.findFirst({
    where: { id, campaignId: membership.campaignId },
    include: {
      worlds: {
        orderBy: { name: 'asc' },
        include: {
          races: {
            orderBy: { name: 'asc' },
            include: {
              skills: { orderBy: { name: 'asc' } },
              evolutions: { orderBy: [{ path: 'asc' }, { levelRequired: 'asc' }] },
            },
          },
        },
      },
    },
  })
  if (!universe) throw new Error('Universo não encontrado na campanha ativa')
  const races: Record<string, string>[] = []
  const skills: Record<string, string>[] = []
  const evolutions: Record<string, string>[] = []
  const stages: Record<string, string>[] = []
  for (const world of universe.worlds) for (const race of world.races) {
    races.push({ mundo: world.name, nome: race.name, elemento: race.element, rank_base: race.baseRank, corrompida: race.isCorrupted ? 'sim' : 'não', descricao: race.description ?? '', aparencia: race.appearance, biologia: race.biology, cultura: race.culture, notas_mestre: race.masterNotes, visibilidade: race.visibility, imagem: '', pode_ascender: race.canAscend ? 'sim' : 'não', pode_corromper: race.canCorrupt ? 'sim' : 'não' })
    for (const evolution of race.evolutions) evolutions.push({ mundo: world.name, raca_origem: race.name, nome_destino: evolution.toRaceName, caminho: evolution.path, nivel_necessario: String(evolution.levelRequired) })
    for (const skill of race.skills) {
      skills.push({ mundo: world.name, raca: race.name, nome: skill.name, descricao: skill.description, ramo: skill.branch, elemento: skill.element, nivel_requerido: String(skill.levelRequired), nivel_maximo: String(skill.maxLevel), inata: skill.isInnate ? 'sim' : 'não', recurso_custo: skill.costResource, quantidade_custo: String(skill.costAmount), alcance: skill.range, duracao: skill.duration, gatilho: skill.trigger, aprimora: skill.enhances, execucao: skill.execution, atributo_teste: skill.testAttribute, resultados: skill.results, potencia: skill.potency, nome_linha: skill.lineName, forma: String(skill.formNumber), rank_minimo: skill.requiredRank, evolui_para: skill.evolvesTo, requisitos: skill.requirements, interacoes: skill.interactions, visibilidade: skill.visibility, efeitos_por_nivel: atlasCsvPipeList(skill.levelEffects) })
      let parsedStages: unknown
      try { parsedStages = JSON.parse(skill.evolutionStages) }
      catch { throw new Error(`Não foi possível exportar etapas inválidas da habilidade ${skill.name}`) }
      if (!Array.isArray(parsedStages)) throw new Error(`Etapas inválidas na habilidade ${skill.name}`)
      for (const [index, rawStage] of parsedStages.entries()) {
        if (!rawStage || typeof rawStage !== 'object') throw new Error(`Etapa inválida na habilidade ${skill.name}`)
        const stage = rawStage as Record<string, unknown>
        const results = Array.isArray(stage.results) ? stage.results as Array<Record<string, unknown>> : []
        stages.push({ mundo: world.name, raca: race.name, habilidade: skill.name, numero: String(stage.number ?? index + 1), nome: String(stage.name ?? ''), rank_necessario: String(stage.requiredRank ?? 'D'), nivel_personagem: String(stage.requiredCharacterLevel ?? 1), requisitos: String(stage.requirements ?? ''), recurso_custo: String(stage.costResource ?? 'none'), quantidade_custo: String(stage.costAmount ?? 0), alcance: String(stage.range ?? 'Pessoal'), alcance_personalizado: String(stage.customRange ?? ''), duracao: String(stage.duration ?? ''), potencia: String(stage.potency ?? ''), atributo_teste: String(stage.testAttribute ?? ''), execucao: String(stage.execution ?? ''), gatilho: String(stage.trigger ?? ''), aprimora: String(stage.enhances ?? ''), cartas: atlasCsvPipeList(results.map((result) => String(result.card ?? ''))), desfechos: atlasCsvPipeList(results.map((result) => String(result.outcome ?? ''))), interpretacoes: atlasCsvPipeList(results.map((result) => String(result.interpretation ?? ''))) })
      }
    }
  }
  const records: Record<AtlasCsvFileKey, Record<string, string>[]> = { races, skills, evolutions, stages }
  return (Object.keys(ATLAS_CSV_FILES) as AtlasCsvFileKey[]).map((key) => ({ filename: ATLAS_CSV_FILES[key].filename, content: encodeAtlasCsv([[...ATLAS_CSV_FILES[key].headers], ...records[key].map((record) => ATLAS_CSV_FILES[key].headers.map((header) => record[header] ?? ''))]) }))
}

export async function getAtlasData() {
  const session = await auth()
  if (!session?.user?.id) return { isMaster: false, universes: [] }
  const membership = await getActiveMembership(session.user.id)
  const isMaster = membership?.role === 'MASTER'
  if (!membership) return { isMaster: false, universes: [] }
  const [universes, discoveries] = await Promise.all([
    prisma.universe.findMany({
      where: { campaignId: membership.campaignId },
      include: { worlds: { orderBy: { name: 'asc' }, include: { races: { orderBy: { name: 'asc' }, include: { skills: { orderBy: { name: 'asc' } } } } } } },
      orderBy: { name: 'asc' },
    }),
    prisma.atlasDiscovery.findMany({ where: { campaignId: membership.campaignId }, select: { entityType: true, entityId: true } }),
  ])
  const discovered = new Set(discoveries.map((entry) => `${entry.entityType}:${entry.entityId}`))
  const visible = (type: string, entry: { id: string; visibility: string }) =>
    isMaster || (entry.visibility !== 'MASTER_ONLY' && (entry.visibility === 'PUBLIC' || (entry.visibility === 'DISCOVERED' && discovered.has(`${type}:${entry.id}`))))

  const safeUniverses = universes.filter((universe) => visible('universe', universe)).map((universe) => ({
    ...universe,
    masterNotes: undefined,
    worlds: universe.worlds.filter((world) => visible('world', world)).map((world) => ({
      ...world,
      races: world.races.filter((race) => visible('race', race)).map((race) => ({
        ...race,
        masterNotes: isMaster ? race.masterNotes : '',
        skills: race.skills.filter((skill) => visible('skill', skill)),
      })),
    })),
  }))
  return { isMaster, universes: safeUniverses }
}


function optionalImage(value: unknown, label: string) {
  return validateImageUrl(value, label) ?? null
}

function atlasElement(value: unknown) {
  if (typeof value !== 'string') throw new Error('Afinidade racial inválida.')
  const clean = validatedText(value, 'Afinidade racial', { min: 2, max: 40 }).toLowerCase()
  const normalized = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (normalized === 'vazio') throw new Error('Vazio é uma condição, não um elemento. Use "escolha" para a condição Ritualista.')
  if (normalized === 'escolha') return 'escolha'
  if (ELEMENT_KEYS.includes(normalized as (typeof ELEMENT_KEYS)[number])) return normalized
  return clean
}

export async function createAtlasUniverse(data: {
  name: string; description: string; artStyle: string; artworkUrl?: string; kind: string; visibility: string
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const name = validatedText(data.name, 'Nome do universo', { min: 2, max: 120 })
  const description = validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false })
  const artStyle = validatedText(data.artStyle ?? '', 'Estilo artístico', { max: 240 })
  const artworkUrl = optionalImage(data.artworkUrl, 'Arte do universo')
  const kind = oneOf(data.kind, 'Tipo do núcleo', UNIVERSE_KINDS)
  const visibility = oneOf(data.visibility, 'Visibilidade', VISIBILITY)
  const universe = await prisma.universe.create({ data: { name, description, artStyle, artworkUrl, kind, visibility, campaignId: membership.campaignId } })
  revalidatePath('/atlas')
  return universe.id
}

export async function updateAtlasUniverse(universeId: string, data: {
  name: string; description: string; artStyle: string; artworkUrl?: string; kind: string; visibility: string
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(universeId, 'Universo', { min: 1, max: 100 })
  const exists = await prisma.universe.findFirst({ where: { id, campaignId: membership.campaignId }, select: { id: true } })
  if (!exists) throw new Error('Universo não encontrado')
  const result = await prisma.universe.updateMany({ where: { id, campaignId: membership.campaignId }, data: {
    name: validatedText(data.name, 'Nome do universo', { min: 2, max: 120 }),
    description: validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false }),
    artStyle: validatedText(data.artStyle ?? '', 'Estilo artístico', { max: 240 }),
    artworkUrl: optionalImage(data.artworkUrl, 'Arte do universo'),
    kind: oneOf(data.kind, 'Tipo do núcleo', UNIVERSE_KINDS),
    visibility: oneOf(data.visibility, 'Visibilidade', VISIBILITY),
  } })
  if (!result.count) throw new Error('Universo não encontrado nesta campanha')
  revalidatePath('/atlas')
}

export async function createAtlasWorld(data: { universeId: string; name: string; description: string; imageUrl?: string; visibility: string }) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const universeId = validatedText(data.universeId, 'Universo', { min: 1, max: 100 })
  if (!await prisma.universe.findFirst({ where: { id: universeId, campaignId: membership.campaignId }, select: { id: true } })) throw new Error('Universo não encontrado')
  const world = await prisma.universeWorld.create({ data: {
    universeId,
    name: validatedText(data.name, 'Nome do mundo', { min: 2, max: 120 }),
    description: validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false }),
    imageUrl: optionalImage(data.imageUrl, 'Imagem do mundo'),
    visibility: oneOf(data.visibility, 'Visibilidade', VISIBILITY),
  } })
  revalidatePath('/atlas')
  return world.id
}

export async function updateAtlasWorld(worldId: string, data: { name: string; description: string; imageUrl?: string; visibility: string }) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(worldId, 'Mundo', { min: 1, max: 100 })
  const result = await prisma.universeWorld.updateMany({ where: { id, universe: { campaignId: membership.campaignId } }, data: {
    name: validatedText(data.name, 'Nome do mundo', { min: 2, max: 120 }),
    description: validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false }),
    imageUrl: optionalImage(data.imageUrl, 'Imagem do mundo'),
    visibility: oneOf(data.visibility, 'Visibilidade', VISIBILITY),
  } })
  if (!result.count) throw new Error('Mundo não encontrado nesta campanha')
  revalidatePath('/atlas')
}

export async function createAtlasRace(data: {
  universeWorldId: string; name: string; element: string; baseRank: string; description: string; image?: string;
  appearance: string; biology: string; culture: string; masterNotes: string; visibility: string; canAscend: boolean; canCorrupt: boolean
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const universeWorldId = validatedText(data.universeWorldId, 'Mundo', { min: 1, max: 100 })
  if (!await prisma.universeWorld.findFirst({ where: { id: universeWorldId, universe: { campaignId: membership.campaignId } }, select: { id: true } })) throw new Error('Mundo não encontrado')
  const race = await prisma.race.create({ data: {
    universeWorldId,
    name: validatedText(data.name, 'Nome da raça', { min: 2, max: 120 }),
    element: atlasElement(data.element),
    baseRank: oneOf(data.baseRank, 'Rank natural', RANKS),
    description: validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false }),
    image: optionalImage(data.image, 'Imagem da raça'),
    appearance: validatedText(data.appearance ?? '', 'Aparência', { max: 5_000, trim: false }),
    biology: validatedText(data.biology ?? '', 'Biologia', { max: 5_000, trim: false }),
    culture: validatedText(data.culture ?? '', 'Cultura', { max: 5_000, trim: false }),
    masterNotes: validatedText(data.masterNotes ?? '', 'Notas do Mestre', { max: 5_000, trim: false }),
    visibility: oneOf(data.visibility, 'Visibilidade', VISIBILITY),
    canAscend: Boolean(data.canAscend), canCorrupt: Boolean(data.canCorrupt),
  } })
  revalidatePath('/atlas')
  return race.id
}

export async function updateAtlasRace(raceId: string, data: {
  name: string; element: string; baseRank: string; description: string; image?: string;
  appearance: string; biology: string; culture: string; masterNotes: string; visibility: string; canAscend: boolean; canCorrupt: boolean
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(raceId, 'Raça', { min: 1, max: 100 })
  const result = await prisma.race.updateMany({ where: { id, universeWorld: { universe: { campaignId: membership.campaignId } } }, data: {
    name: validatedText(data.name, 'Nome da raça', { min: 2, max: 120 }),
    element: atlasElement(data.element),
    baseRank: oneOf(data.baseRank, 'Rank natural', RANKS),
    description: validatedText(data.description ?? '', 'Descrição', { max: 5_000, trim: false }),
    image: optionalImage(data.image, 'Imagem da raça'),
    appearance: validatedText(data.appearance ?? '', 'Aparência', { max: 5_000, trim: false }),
    biology: validatedText(data.biology ?? '', 'Biologia', { max: 5_000, trim: false }),
    culture: validatedText(data.culture ?? '', 'Cultura', { max: 5_000, trim: false }),
    masterNotes: validatedText(data.masterNotes ?? '', 'Notas do Mestre', { max: 5_000, trim: false }),
    visibility: oneOf(data.visibility, 'Visibilidade', VISIBILITY),
    canAscend: Boolean(data.canAscend), canCorrupt: Boolean(data.canCorrupt),
  } })
  if (!result.count) throw new Error('Raça não encontrada nesta campanha')
  revalidatePath('/atlas')
}

export async function deleteAtlasUniverse(universeId: string, typedName: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(universeId, 'Universo', { min: 1, max: 100 })
  await prisma.$transaction(async (tx) => {
    const universe = await tx.universe.findFirst({ where: { id, campaignId: membership.campaignId }, include: { worlds: { include: { races: { include: { skills: true } } } } } })
    if (!universe) throw new Error('Universo não encontrado nesta campanha')
    const raceIds = universe.worlds.flatMap((world) => world.races.map((race) => race.id))
    const characters = raceIds.length ? await tx.character.findMany({
      where: { campaignId: membership.campaignId, OR: [{ raceId: { in: raceIds } }, { evolvedRaceId: { in: raceIds } }] },
      select: { name: true }, orderBy: { name: 'asc' },
    }) : []
    if (characters.length) throw new Error(`Não é possível excluir: personagens usam raças deste universo (${[...new Set(characters.map((character) => character.name))].join(', ')}).`)
    if (typedName !== universe.name) throw new Error('O nome digitado não corresponde ao universo')
    const worldIds = universe.worlds.map((world) => world.id)
    const skillIds = universe.worlds.flatMap((world) => world.races.flatMap((race) => race.skills.map((skill) => skill.id)))
    const connectionIds = await tx.universeConnection.findMany({ where: { OR: [{ fromUniverseId: id }, { toUniverseId: id }] }, select: { id: true } })
    await tx.atlasDiscovery.deleteMany({ where: { campaignId: membership.campaignId, OR: [
      { entityType: 'universe', entityId: id },
      { entityType: 'world', entityId: { in: worldIds } },
      { entityType: 'race', entityId: { in: raceIds } },
      { entityType: 'skill', entityId: { in: skillIds } },
      { entityType: 'connection', entityId: { in: connectionIds.map((connection) => connection.id) } },
    ] } })
    await tx.universe.delete({ where: { id } })
  })
  revalidatePath('/atlas')
}

export async function deleteAtlasWorld(worldId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(worldId, 'Mundo', { min: 1, max: 100 })
  await prisma.$transaction(async (tx) => {
    const world = await tx.universeWorld.findFirst({ where: { id, universe: { campaignId: membership.campaignId } }, include: { races: { include: { skills: true } } } })
    if (!world) throw new Error('Mundo não encontrado nesta campanha')
    const raceIds = world.races.map((race) => race.id)
    const characters = raceIds.length ? await tx.character.findMany({
      where: { campaignId: membership.campaignId, OR: [{ raceId: { in: raceIds } }, { evolvedRaceId: { in: raceIds } }] },
      select: { name: true }, orderBy: { name: 'asc' },
    }) : []
    if (characters.length) throw new Error(`Não é possível excluir: personagens usam raças deste mundo (${[...new Set(characters.map((character) => character.name))].join(', ')}).`)
    await tx.atlasDiscovery.deleteMany({ where: { campaignId: membership.campaignId, OR: [
      { entityType: 'world', entityId: id },
      { entityType: 'race', entityId: { in: raceIds } },
      { entityType: 'skill', entityId: { in: world.races.flatMap((race) => race.skills.map((skill) => skill.id)) } },
    ] } })
    await tx.universeWorld.delete({ where: { id } })
  })
  revalidatePath('/atlas')
}

export async function deleteAtlasRace(raceId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const id = validatedText(raceId, 'Raça', { min: 1, max: 100 })
  await prisma.$transaction(async (tx) => {
    const race = await tx.race.findFirst({ where: { id, universeWorld: { universe: { campaignId: membership.campaignId } } }, include: { skills: true } })
    if (!race) throw new Error('Raça não encontrada nesta campanha')
    const characters = await tx.character.findMany({
      where: { campaignId: membership.campaignId, OR: [{ raceId: id }, { evolvedRaceId: id }, { innateSkills: { some: { raceSkillId: { in: race.skills.map((skill) => skill.id) } } } }] },
      select: { name: true }, orderBy: { name: 'asc' },
    })
    if (characters.length) throw new Error(`Não é possível excluir: personagens usam esta raça ou suas habilidades (${[...new Set(characters.map((character) => character.name))].join(', ')}).`)
    await tx.atlasDiscovery.deleteMany({ where: { campaignId: membership.campaignId, OR: [
      { entityType: 'race', entityId: id },
      { entityType: 'skill', entityId: { in: race.skills.map((skill) => skill.id) } },
    ] } })
    await tx.race.delete({ where: { id } })
  })
  revalidatePath('/atlas')
}

export async function revealAtlasEntry(entityType: string, entityId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const type = oneOf(entityType, 'Tipo de registro', ['universe', 'world', 'race', 'skill', 'connection'] as const)
  const id = validatedText(entityId, 'Registro', { min: 1, max: 100 })
  const allowed = type === 'universe'
    ? await prisma.universe.findFirst({ where: { id, campaignId: membership.campaignId }, select: { id: true } })
    : type === 'world'
      ? await prisma.universeWorld.findFirst({ where: { id, universe: { campaignId: membership.campaignId } }, select: { id: true } })
      : type === 'race'
        ? await prisma.race.findFirst({ where: { id, universeWorld: { universe: { campaignId: membership.campaignId } } }, select: { id: true } })
        : type === 'skill'
          ? await prisma.raceSkill.findFirst({ where: { id, race: { universeWorld: { universe: { campaignId: membership.campaignId } } } }, select: { id: true } })
          : await prisma.universeConnection.findFirst({ where: { id, fromUniverse: { campaignId: membership.campaignId }, toUniverse: { campaignId: membership.campaignId } }, select: { id: true } })
  if (!allowed) throw new Error('Registro não encontrado nesta campanha')
  await prisma.atlasDiscovery.upsert({
    where: { campaignId_entityType_entityId: { campaignId: membership.campaignId, entityType: type, entityId: id } },
    create: { campaignId: membership.campaignId, entityType: type, entityId: id },
    update: {},
  })
  revalidatePath('/atlas')
}
