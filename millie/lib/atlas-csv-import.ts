import type { BaseRank, Prisma } from './generated/prisma'
import { assertCsvHeaders, csvRecord, normalizeCsvHeader, parseAtlasCsv } from './atlas-csv-parser'

type AtlasTx = Prisma.TransactionClient
type Issue = { line: number; file: string; message: string }
type RaceRow = { line: number; world: string; name: string; data: Omit<Prisma.RaceCreateManyInput, 'id' | 'universeWorldId'>; existsId?: string }
type SkillRow = { line: number; world: string; race: string; name: string; data: Omit<Prisma.RaceSkillCreateManyInput, 'id' | 'raceId'>; existsId?: string }
type EvolutionRow = { line: number; world: string; race: string; to: string; path: 'ASCENSAO' | 'CORRUPCAO' | 'PERMANENCIA'; level: number; exists?: boolean }
type StageRow = { line: number; world: string; race: string; skill: string; number: number; data: Record<string, unknown> }
export type AtlasImportFiles = { races: string; skills: string; evolutions?: string; stages?: string }
export type AtlasImportPlan = {
  races: RaceRow[]; skills: SkillRow[]; evolutions: EvolutionRow[]; stages: StageRow[]
  worldsToCreate: string[]; errors: Issue[]; warnings: Issue[]
}

const MAX_FILE_CHARS = 1_000_000
const RANKS = ['E', 'D', 'C', 'B', 'A', 'S']
const BRANCHES = ['ativa', 'passiva', 'reacao', 'aprimoramento']
const VISIBILITIES = ['PUBLIC', 'DISCOVERED', 'MASTER_ONLY']
const RESOURCES = ['none', 'pm', 'pv']
const RACE_PATHS = ['ASCENSAO', 'CORRUPCAO', 'PERMANENCIA'] as const
const STAGE_RANGES = ['Pessoal', 'Toque (2 m)', 'Curto (10 m)', 'Médio (30 m)', 'Longo (100 m)', 'Visual', 'Fórmula personalizada']
const POTENCIES = ['', 'Ínfima', 'Fraca', 'Normal', 'Forte', 'Devastadora']

function key(value: string) { return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') }
function value(row: Record<string, string>, name: string, fallback = '') { return row[normalizeCsvHeader(name)]?.trim() ?? fallback }
function text(row: Record<string, string>, name: string, fallback = '') { return value(row, name, fallback) }
function integer(raw: string, fallback: number, min: number, max: number) {
  if (!raw) return fallback
  if (!/^-?\d+$/.test(raw)) throw new Error('deve ser um número inteiro')
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`deve estar entre ${min} e ${max}`)
  return parsed
}
function boolean(raw: string, fallback: boolean) {
  if (!raw) return fallback
  const normalized = key(raw)
  if (['sim', 'true', '1', 'yes'].includes(normalized)) return true
  if (['nao', 'false', '0', 'no'].includes(normalized)) return false
  throw new Error('deve ser sim ou não')
}
function choice<T extends string>(raw: string, fallback: T, allowed: readonly string[]) {
  const result = raw || fallback
  const canonical = allowed.find((option) => key(option) === key(result))
  if (!canonical) throw new Error(`valor inválido: ${result}`)
  return canonical as T
}
function pipeList(raw: string) {
  if (!raw) return []
  const values: string[] = []
  let current = ''
  let escaped = false
  for (const character of raw) {
    if (escaped) { current += character === '|' || character === '\\' ? character : `\\${character}`; escaped = false }
    else if (character === '\\') escaped = true
    else if (character === '|') { values.push(current.trim()); current = '' }
    else current += character
  }
  if (escaped) current += '\\'
  values.push(current.trim())
  return values
}
function withRows<T>(file: string, source: string | undefined, required: string[], errors: Issue[], warnings: Issue[], parse: (row: Record<string, string>, line: number) => T | null): T[] {
  if (!source?.trim()) return []
  if (source.length > MAX_FILE_CHARS) { errors.push({ file, line: 1, message: 'arquivo excede o limite de 1 MB' }); return [] }
  let parsed
  try { parsed = parseAtlasCsv(source); assertCsvHeaders(parsed, file, required) }
  catch (cause) { errors.push({ file, line: 1, message: cause instanceof Error ? cause.message : 'CSV inválido' }); return [] }
  return parsed.rows.flatMap((row) => {
    try {
      const result = parse(csvRecord(row, parsed.headers), row.line)
      return result ? [result] : []
    } catch (cause) {
      errors.push({ file, line: row.line, message: cause instanceof Error ? cause.message : 'linha inválida' })
      return []
    }
  })
}

export async function buildAtlasImportPlan(tx: AtlasTx, universeId: string, files: AtlasImportFiles): Promise<AtlasImportPlan> {
  const errors: Issue[] = []
  const warnings: Issue[] = []
  if (!files || typeof files.races !== 'string' || typeof files.skills !== 'string') throw new Error('Envie racas.csv e habilidades.csv')
  if ((files.races.length + files.skills.length + (files.evolutions?.length ?? 0) + (files.stages?.length ?? 0)) > 2_500_000) throw new Error('O conjunto de CSVs excede o limite total de 2,5 MB')
  const universe = await tx.universe.findFirst({ where: { id: universeId, campaignId: { not: null } }, select: { id: true, campaignId: true } })
  if (!universe) throw new Error('Universo não encontrado na campanha ativa')

  const races = withRows<RaceRow>('racas.csv', files.races, ['mundo', 'nome', 'elemento'], errors, warnings, (row, line) => {
    const world = text(row, 'mundo')
    const name = text(row, 'nome')
    const element = text(row, 'elemento')
    if (!world || !name || !element) throw new Error('mundo, nome e elemento são obrigatórios')
    if (world.length > 120 || name.length > 120 || element.length > 40) throw new Error('mundo, nome ou elemento excede o tamanho permitido')
    if (text(row, 'imagem')) warnings.push({ file: 'racas.csv', line, message: 'imagem ignorada; adicione-a individualmente depois' })
    return {
      line, world, name,
      data: {
        name, element,
        baseRank: choice(text(row, 'rank_base'), 'D', RANKS) as BaseRank,
        isCorrupted: boolean(text(row, 'corrompida'), false),
        description: text(row, 'descricao') || null,
        appearance: text(row, 'aparencia'), biology: text(row, 'biologia'), culture: text(row, 'cultura'),
        masterNotes: text(row, 'notas_mestre'),
        visibility: choice(text(row, 'visibilidade'), 'PUBLIC', VISIBILITIES),
        image: null,
        canAscend: boolean(text(row, 'pode_ascender'), false), canCorrupt: boolean(text(row, 'pode_corromper'), false),
      },
    }
  })
  if (races.length > 300) errors.push({ file: 'racas.csv', line: 1, message: 'limite de 300 raças por envio excedido' })

  const skills = withRows<SkillRow>('habilidades.csv', files.skills, ['mundo', 'raca', 'nome', 'descricao', 'ramo'], errors, warnings, (row, line) => {
    const world = text(row, 'mundo'), race = text(row, 'raca'), name = text(row, 'nome'), description = text(row, 'descricao')
    if (!world || !race || !name || !description || !text(row, 'ramo')) throw new Error('mundo, raça, nome, descrição e ramo são obrigatórios')
    const maxLevel = integer(text(row, 'nivel_maximo'), 3, 1, 5)
    const effects = pipeList(text(row, 'efeitos_por_nivel'))
    if (effects.length > maxLevel || effects.some((effect) => effect.length > 2_000)) throw new Error('efeitos_por_nivel deve ter até um efeito por nível, separados por |')
    const resource = choice(text(row, 'recurso_custo'), 'none', RESOURCES)
    const cost = integer(text(row, 'quantidade_custo'), 0, 0, 1_000_000)
    if (resource !== 'none' && cost < 1) throw new Error('recurso_custo diferente de none exige quantidade_custo maior que zero')
    const isInnate = boolean(text(row, 'inata'), true)
    if (!isInnate) throw new Error('habilidades.csv aceita somente habilidades inatas')
    return {
      line, world, race, name,
      data: {
        name, description,
        branch: choice<string>(text(row, 'ramo'), 'passiva', BRANCHES),
        levelRequired: integer(text(row, 'nivel_requerido'), 1, 1, 10_000), maxLevel,
        isInnate: true, element: text(row, 'elemento', 'terra'),
        costResource: resource, costAmount: cost,
        range: text(row, 'alcance', 'Pessoal'), duration: text(row, 'duracao'), trigger: text(row, 'gatilho'),
        enhances: text(row, 'aprimora'), execution: text(row, 'execucao'), testAttribute: text(row, 'atributo_teste'),
        results: text(row, 'resultados'), potency: text(row, 'potencia'), lineName: text(row, 'nome_linha'),
        formNumber: integer(text(row, 'forma'), 1, 1, maxLevel), requiredRank: choice(text(row, 'rank_minimo'), 'D', RANKS),
        evolvesTo: text(row, 'evolui_para'), requirements: text(row, 'requisitos'), interactions: text(row, 'interacoes'),
        visibility: choice(text(row, 'visibilidade'), 'PUBLIC', VISIBILITIES), levelEffects: effects, evolutionStages: '[]',
      },
    }
  })

  const evolutions = withRows<EvolutionRow>('evolucoes.csv', files.evolutions, ['mundo', 'raca_origem', 'nome_destino', 'caminho'], errors, warnings, (row, line) => {
    const world = text(row, 'mundo'), race = text(row, 'raca_origem'), to = text(row, 'nome_destino')
    if (!world || !race || !to || !text(row, 'caminho')) throw new Error('mundo, raca_origem, nome_destino e caminho são obrigatórios')
    return { line, world, race, to, path: choice(text(row, 'caminho'), 'ASCENSAO', RACE_PATHS), level: integer(text(row, 'nivel_necessario'), 100, 1, 10_000) }
  })
  const stages = withRows<StageRow>('etapas.csv', files.stages, ['mundo', 'raca', 'habilidade', 'numero', 'nome'], errors, warnings, (row, line) => {
    const world = text(row, 'mundo'), race = text(row, 'raca'), skill = text(row, 'habilidade')
    if (!world || !race || !skill || !text(row, 'nome')) throw new Error('mundo, raça, habilidade e nome são obrigatórios')
    const cards = pipeList(text(row, 'cartas')), outcomes = pipeList(text(row, 'desfechos')), interpretations = pipeList(text(row, 'interpretacoes'))
    if (cards.length !== outcomes.length || cards.length !== interpretations.length) throw new Error('cartas, desfechos e interpretacoes devem ter a mesma quantidade de valores separados por |')
    if ([...cards, ...outcomes, ...interpretations].some((entry) => !entry)) throw new Error('os valores em cartas, desfechos e interpretacoes não podem ficar vazios')
    return {
      line, world, race, skill, number: integer(text(row, 'numero'), 1, 1, 5),
      data: {
        number: integer(text(row, 'numero'), 1, 1, 5), name: text(row, 'nome'),
        requiredRank: choice(text(row, 'rank_necessario'), 'D', RANKS),
        requiredCharacterLevel: integer(text(row, 'nivel_personagem'), 1, 1, 10_000),
        requirements: text(row, 'requisitos'), costResource: choice(text(row, 'recurso_custo'), 'none', RESOURCES),
        costAmount: integer(text(row, 'quantidade_custo'), 0, 0, 1_000_000),
        range: choice<string>(text(row, 'alcance'), 'Pessoal', STAGE_RANGES), customRange: text(row, 'alcance_personalizado'),
        duration: text(row, 'duracao'), potency: choice(text(row, 'potencia'), '', POTENCIES),
        testAttribute: text(row, 'atributo_teste'), execution: text(row, 'execucao'), trigger: text(row, 'gatilho'), enhances: text(row, 'aprimora'),
        results: cards.map((card, index) => ({ card, outcome: outcomes[index], interpretation: interpretations[index] })),
      },
    }
  })

  const existingWorlds = await tx.universeWorld.findMany({ where: { universeId: universe.id }, select: { id: true, name: true, races: { select: { id: true, name: true, skills: { select: { id: true, name: true } }, evolutions: { select: { path: true, toRaceName: true } } } } } })
  const worldByKey = new Map(existingWorlds.map((world) => [key(world.name), world]))
  const raceByKey = new Map<string, { id: string; name: string; world: string }>()
  for (const world of existingWorlds) for (const race of world.races) raceByKey.set(`${key(world.name)}\u0000${key(race.name)}`, { id: race.id, name: race.name, world: world.name })

  const seenRaces = new Set<string>()
  const uniqueRaces: RaceRow[] = []
  const worldsToCreate = new Map<string, string>()
  for (const race of races) {
    const worldKey = key(race.world), raceKey = `${worldKey}\u0000${key(race.name)}`
    if (!worldByKey.has(worldKey) && !worldsToCreate.has(worldKey)) worldsToCreate.set(worldKey, race.world)
    if (seenRaces.has(raceKey)) { warnings.push({ file: 'racas.csv', line: race.line, message: 'raça repetida neste arquivo; linha ignorada' }); continue }
    seenRaces.add(raceKey)
    const existing = raceByKey.get(raceKey)
    if (existing) { race.existsId = existing.id; warnings.push({ file: 'racas.csv', line: race.line, message: 'raça já existe; não será sobrescrita' }) }
    else raceByKey.set(raceKey, { id: '', name: race.name, world: race.world })
    uniqueRaces.push(race)
  }

  const seenSkills = new Set<string>()
  const uniqueSkills: SkillRow[] = []
  for (const skill of skills) {
    const raceKey = `${key(skill.world)}\u0000${key(skill.race)}`
    if (!raceByKey.has(raceKey)) { errors.push({ file: 'habilidades.csv', line: skill.line, message: 'raça não encontrada em racas.csv ou no universo selecionado' }); continue }
    const skillKey = `${raceKey}\u0000${key(skill.name)}`
    if (seenSkills.has(skillKey)) { warnings.push({ file: 'habilidades.csv', line: skill.line, message: 'habilidade repetida neste arquivo; linha ignorada' }); continue }
    seenSkills.add(skillKey)
    const world = worldByKey.get(key(skill.world))
    const existingRace = world?.races.find((race) => key(race.name) === key(skill.race))
    if (existingRace?.skills.some((entry) => key(entry.name) === key(skill.name))) {
      skill.existsId = existingRace.skills.find((entry) => key(entry.name) === key(skill.name))?.id
      warnings.push({ file: 'habilidades.csv', line: skill.line, message: 'habilidade inata já existe para esta raça; não será sobrescrita' })
    }
    uniqueSkills.push(skill)
  }

  const seenEvolutions = new Set<string>()
  const uniqueEvolutions: EvolutionRow[] = []
  for (const evolution of evolutions) {
    const originKey = `${key(evolution.world)}\u0000${key(evolution.race)}`
    if (!raceByKey.has(originKey)) errors.push({ file: 'evolucoes.csv', line: evolution.line, message: 'raça de origem não encontrada' })
    if (!raceByKey.has(`${key(evolution.world)}\u0000${key(evolution.to)}`)) errors.push({ file: 'evolucoes.csv', line: evolution.line, message: 'raça de destino não encontrada no mesmo mundo' })
    const evolutionKey = `${originKey}\u0000${evolution.path}`
    if (seenEvolutions.has(evolutionKey)) { warnings.push({ file: 'evolucoes.csv', line: evolution.line, message: 'evolução repetida neste arquivo; linha ignorada' }); continue }
    seenEvolutions.add(evolutionKey)
    const origin = raceByKey.get(originKey)
    const existingWorld = worldByKey.get(key(evolution.world))
    const existingRace = existingWorld?.races.find((race) => key(race.name) === key(evolution.race))
    if (existingRace?.evolutions.some((entry) => entry.path === evolution.path)) {
      evolution.exists = true
      warnings.push({ file: 'evolucoes.csv', line: evolution.line, message: 'este caminho de evolução já existe para a raça; não será sobrescrito' })
    }
    if (origin) uniqueEvolutions.push(evolution)
  }
  for (const stage of stages) {
    const skillKey = `${key(stage.world)}\u0000${key(stage.race)}\u0000${key(stage.skill)}`
    const target = uniqueSkills.find((skill) => `${key(skill.world)}\u0000${key(skill.race)}\u0000${key(skill.name)}` === skillKey)
    if (!target) errors.push({ file: 'etapas.csv', line: stage.line, message: 'habilidade não encontrada em habilidades.csv' })
    else if (target.existsId) warnings.push({ file: 'etapas.csv', line: stage.line, message: 'etapa ignorada porque a habilidade já existe e não será sobrescrita' })
  }
  for (const group of new Set(stages.map((stage) => `${key(stage.world)}\u0000${key(stage.race)}\u0000${key(stage.skill)}`))) {
    const groupRows = stages.filter((stage) => `${key(stage.world)}\u0000${key(stage.race)}\u0000${key(stage.skill)}` === group)
    const skill = uniqueSkills.find((row) => `${key(row.world)}\u0000${key(row.race)}\u0000${key(row.name)}` === group)
    if (skill?.existsId) continue
    const maxLevel = skill?.data.maxLevel ?? 0
    const numbers = groupRows.map((stage) => stage.number)
    if (new Set(numbers).size !== numbers.length) errors.push({ file: 'etapas.csv', line: groupRows[0].line, message: 'números de etapa repetidos para a mesma habilidade' })
    if (numbers.length !== maxLevel || numbers.some((number) => number > maxLevel) || new Set(numbers).size !== maxLevel || Array.from({ length: maxLevel }, (_, index) => index + 1).some((number) => !numbers.includes(number))) errors.push({ file: 'etapas.csv', line: groupRows[0].line, message: `a habilidade exige exatamente ${maxLevel} etapa(s), numeradas de 1 a ${maxLevel}` })
    if (groupRows.some((stage) => stage.data.range === 'Fórmula personalizada' && !String(stage.data.customRange).trim())) errors.push({ file: 'etapas.csv', line: groupRows[0].line, message: 'alcance personalizado exige alcance_personalizado' })
    if (groupRows.some((stage) => stage.data.costResource !== 'none' && Number(stage.data.costAmount) < 1)) errors.push({ file: 'etapas.csv', line: groupRows[0].line, message: 'etapa com custo exige quantidade_custo maior que zero' })
    if (groupRows.some((stage) => stage.number >= 4 && RANKS.indexOf(String(stage.data.requiredRank)) < RANKS.indexOf('B'))) errors.push({ file: 'etapas.csv', line: groupRows[0].line, message: 'etapas 4 e 5 exigem rank mínimo B' })
  }

  return { races: uniqueRaces, skills: uniqueSkills, evolutions: uniqueEvolutions, stages, worldsToCreate: [...worldsToCreate.values()].sort(), errors, warnings }
}
