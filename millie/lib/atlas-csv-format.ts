export const ATLAS_CSV_FILES = {
  races: {
    filename: 'racas.csv',
    templateHeaders: ['mundo', 'nome', 'elemento'],
    headers: ['mundo', 'nome', 'elemento', 'rank_base', 'corrompida', 'descricao', 'aparencia', 'biologia', 'cultura', 'notas_mestre', 'visibilidade', 'imagem', 'pode_ascender', 'pode_corromper'],
  },
  skills: {
    filename: 'habilidades.csv',
    templateHeaders: ['mundo', 'raca', 'nome', 'ramo'],
    headers: ['mundo', 'raca', 'nome', 'descricao', 'ramo', 'elemento', 'nivel_requerido', 'nivel_maximo', 'inata', 'recurso_custo', 'quantidade_custo', 'alcance', 'duracao', 'gatilho', 'aprimora', 'execucao', 'atributo_teste', 'resultados', 'potencia', 'nome_linha', 'forma', 'rank_minimo', 'evolui_para', 'requisitos', 'interacoes', 'visibilidade', 'efeitos_por_nivel'],
  },
  evolutions: {
    filename: 'evolucoes.csv',
    templateHeaders: ['mundo', 'raca_origem', 'nome_destino', 'caminho'],
    headers: ['mundo', 'raca_origem', 'nome_destino', 'caminho', 'nivel_necessario'],
  },
  stages: {
    filename: 'etapas.csv',
    templateHeaders: ['mundo', 'raca', 'habilidade', 'numero', 'nome'],
    headers: ['mundo', 'raca', 'habilidade', 'numero', 'nome', 'rank_necessario', 'nivel_personagem', 'requisitos', 'recurso_custo', 'quantidade_custo', 'alcance', 'alcance_personalizado', 'duracao', 'potencia', 'atributo_teste', 'execucao', 'gatilho', 'aprimora', 'cartas', 'desfechos', 'interpretacoes'],
  },
} as const

export type AtlasCsvFileKey = keyof typeof ATLAS_CSV_FILES

export function atlasCsvTemplate(key: AtlasCsvFileKey) {
  return `\uFEFF${ATLAS_CSV_FILES[key].templateHeaders.join(';')}\r\n`
}

export function encodeAtlasCsv(rows: string[][]) {
  const quote = (value: string) => /[;",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
  return `\uFEFF${rows.map((row) => row.map(quote).join(';')).join('\r\n')}\r\n`
}
