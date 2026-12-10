import { sanitizeRichContent } from '@/lib/rich-content'
import { validatedText } from '@/lib/validation'

const MAX_CHAPTERS = 200
const MAX_CHAPTER_LENGTH = 1_000_000
const MAX_CHAPTER_BYTES = 4_000_000

export type ValidatedChapter = { title: string; content: string }

export function validateChapterList(value: unknown): ValidatedChapter[]
export function validateChapterList(value: unknown, allowMissing: true): ValidatedChapter[] | undefined
export function validateChapterList(value: unknown, allowMissing = false): ValidatedChapter[] | undefined {
  if (value === undefined && allowMissing) return undefined
  if (!Array.isArray(value) || value.length > MAX_CHAPTERS) {
    throw new Error('A lista pode ter no máximo 200 capítulos')
  }

  const chapters = value.map((chapter) => {
    if (!chapter || typeof chapter !== 'object') throw new Error('Capítulo inválido')
    const data = chapter as { title?: unknown; content?: unknown }
    return {
      title: validatedText(data.title, 'Título do capítulo', { max: 160 }),
      content: sanitizeRichContent(
        validatedText(data.content, 'Conteúdo do capítulo', {
          max: MAX_CHAPTER_LENGTH,
          trim: false,
        }),
      ),
    }
  })

  if (
    chapters.reduce((sum, chapter) => sum + Buffer.byteLength(chapter.content, 'utf8'), 0) >
    MAX_CHAPTER_BYTES
  ) {
    throw new Error('O conteúdo total excede o limite de 4 MB')
  }

  return chapters
}

export function sanitizeChapterRecord<T extends { chapters: { content: string }[] }>(record: T): T {
  return {
    ...record,
    chapters: record.chapters.map((chapter) => ({
      ...chapter,
      content: sanitizeRichContent(chapter.content),
    })),
  } as T
}
