export type CsvRow = { line: number; values: string[] }
export type ParsedCsv = { delimiter: ',' | ';'; headers: string[]; rows: CsvRow[] }

function delimiterFor(text: string): ',' | ';' {
  let commas = 0
  let semicolons = 0
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') index += 1
      else quoted = !quoted
    } else if (!quoted && (character === '\n' || character === '\r')) break
    else if (!quoted && character === ',') commas += 1
    else if (!quoted && character === ';') semicolons += 1
  }
  return commas > semicolons ? ',' : ';'
}

export function normalizeCsvHeader(value: string) {
  return value.trim().replace(/^\uFEFF/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

export function parseAtlasCsv(source: string): ParsedCsv {
  const text = source.replace(/^\uFEFF/, '')
  const delimiter = delimiterFor(text)
  const records: CsvRow[] = []
  let values: string[] = []
  let value = ''
  let quoted = false
  let line = 1
  let recordLine = 1
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { value += '"'; index += 1 }
      else if (character === '"') quoted = false
      else { value += character; if (character === '\n') line += 1 }
      continue
    }
    if (character === '"') {
      if (value.length) throw new Error(`CSV inválido na linha ${line}: aspas fora do início do campo`)
      quoted = true
    } else if (character === delimiter) {
      values.push(value); value = ''
    } else if (character === '\n' || character === '\r') {
      values.push(value); value = ''
      if (values.some((cell) => cell.trim() !== '')) records.push({ line: recordLine, values })
      values = []
      if (character === '\r' && text[index + 1] === '\n') index += 1
      line += 1
      recordLine = line
    } else value += character
  }
  if (quoted) throw new Error(`CSV inválido na linha ${recordLine}: campo entre aspas não foi fechado`)
  values.push(value)
  if (values.some((cell) => cell.trim() !== '')) records.push({ line: recordLine, values })
  if (!records.length) throw new Error('O CSV está vazio')
  const headers = records[0].values.map(normalizeCsvHeader)
  if (headers.some((header) => !header)) throw new Error(`Cabeçalho vazio na linha ${records[0].line}`)
  if (new Set(headers).size !== headers.length) throw new Error('O CSV contém cabeçalhos repetidos')
  return { delimiter, headers, rows: records.slice(1).map((record) => ({ ...record, values: headers.map((_, index) => record.values[index] ?? '') })) }
}

export function csvRecord(row: CsvRow, headers: string[]) {
  return Object.fromEntries(headers.map((header, index) => [header, row.values[index] ?? '']))
}

export function assertCsvHeaders(csv: ParsedCsv, fileName: string, required: string[]) {
  const missing = required.filter((header) => !csv.headers.includes(header))
  if (missing.length) throw new Error(`${fileName}: faltam os cabeçalhos obrigatórios: ${missing.join(', ')}`)
}
