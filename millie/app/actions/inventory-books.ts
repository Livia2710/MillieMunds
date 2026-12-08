'use server'

import { requireActiveMembership, requireUserId } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { oneOf, validatedText, validateImageUrl } from '@/lib/validation'
import { sanitizeRichContent } from '@/lib/rich-content'

const ITEM_RARITIES = ['comum', 'incomum', 'raro', 'epico', 'lendario', 'mitico'] as const

function validateChapters(value: unknown) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 200) throw new Error('A lista pode ter no máximo 200 capítulos')
  const chapters = value.map((chapter) => {
    if (!chapter || typeof chapter !== 'object') throw new Error('Capítulo inválido')
    const data = chapter as { title?: unknown; content?: unknown }
    return {
      title: validatedText(data.title, 'Título do capítulo', { max: 160 }),
      content: sanitizeRichContent(validatedText(data.content, 'Conteúdo do capítulo', { max: 1_000_000, trim: false })),
    }
  })
  if (chapters.reduce((sum, chapter) => sum + Buffer.byteLength(chapter.content, 'utf8'), 0) > 4_000_000) {
    throw new Error('O conteúdo total excede o limite de 4 MB')
  }
  return chapters
}


function safeBook<T extends { chapters: { content: string }[] }>(book: T): T {
  return { ...book, chapters: book.chapters.map((chapter) => ({ ...chapter, content: sanitizeRichContent(chapter.content) })) } as T
}


export async function getBooksForMasterPanel() {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const books = await prisma.inventoryItem.findMany({
    where: { campaignId: membership.campaignId, category: 'livro' },
    include: { chapters: { orderBy: { order: 'asc' } } },
    orderBy: { name: 'asc' },
  })
  return books.map((book) => safeBook(book))
}

export async function getBookForEditor(itemId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const book = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId, category: 'livro' },
    include: { chapters: { orderBy: { order: 'asc' } } },
  })
  if (!book) return null
  return safeBook(book)
}

export async function updateInventoryBook(itemId: string, data: {
  name: string; author?: string; rarity: string; worldSlug?: string; coverType: string;
  coverColor?: string; coverImage?: string; pageColor?: string; pageTexture?: boolean; pageHeader?: string; pageFooter?: string; chapters: { title: string; content: string }[]
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, campaignId: membership.campaignId, category: 'livro' } })
  if (!item) throw new Error('Livro não encontrado nesta campanha')
  const name = validatedText(data.name, 'Título do livro', { min: 1, max: 120 })
  const author = data.author === undefined ? undefined : validatedText(data.author, 'Autor', { max: 120 })
  const rarity = oneOf(data.rarity, 'Raridade', ITEM_RARITIES)
  const worldSlug = data.worldSlug === undefined ? undefined : validatedText(data.worldSlug, 'Mundo', { max: 120 })
  const coverType = oneOf(data.coverType, 'Tipo de capa', ['color', 'image'] as const)
  const coverColor = data.coverColor ? validatedText(data.coverColor, 'Cor da capa', { max: 40 }) : null
  const coverImage = data.coverImage ? validateImageUrl(data.coverImage, 'Imagem da capa') ?? null : null
  const chapters = validateChapters(data.chapters) ?? []
  const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
  if (!slug) throw new Error('O título precisa conter letras ou números')
  const duplicate = await prisma.inventoryItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: itemId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um item com esse nome nesta campanha')
  await prisma.$transaction([
    prisma.itemChapter.deleteMany({ where: { itemId } }),
    prisma.inventoryItem.update({ where: { id: itemId }, data: {
      name, slug, author, rarity, worldSlug, coverType, coverColor, coverImage,
      chapters: { create: chapters.map((chapter, order) => ({ ...chapter, order })) },
    } }),
  ])
  const pageColor = /^#[0-9a-f]{6}$/i.test(data.pageColor ?? "") ? data.pageColor! : "#f7f3e9"
  const pageHeader = validatedText(data.pageHeader ?? "", "Cabeçalho", { max: 160, trim: false })
  const pageFooter = validatedText(data.pageFooter ?? "", "Rodapé", { max: 160, trim: false })
  await prisma.$executeRaw`UPDATE "InventoryItem" SET "pageColor" = ${pageColor}, "pageTexture" = ${data.pageTexture ?? true}, "pageHeader" = ${pageHeader}, "pageFooter" = ${pageFooter} WHERE "id" = ${itemId}`
  revalidatePath('/inventario')
  revalidatePath('/mestre')
  revalidatePath(`/inventario/${item.slug}`)
  revalidatePath(`/inventario/${slug}`)
}

export async function publishBook(itemId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const book = await prisma.inventoryItem.findFirst({ where: { id: itemId, campaignId: membership.campaignId, category: 'livro' }, include: { chapters: true } })
  if (!book) throw new Error('Livro não encontrado nesta campanha')
  if (book.chapters.some((chapter) => !chapter.title.trim())) throw new Error('Dê um título para todos os capítulos antes de publicar')
  await prisma.$executeRaw`UPDATE \"InventoryItem\" SET \"isDraft\" = false WHERE \"id\" = ${itemId}`
  revalidatePath('/inventario')
  revalidatePath('/mestre')
}

export async function renameBook(itemId: string, value: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, campaignId: membership.campaignId, category: 'livro' } })
  if (!item) throw new Error('Livro não encontrado nesta campanha')
  const name = validatedText(value, 'Título do livro', { min: 1, max: 120 })
  const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
  if (!slug) throw new Error('O título precisa conter letras ou números')
  const duplicate = await prisma.inventoryItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: itemId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um item com esse nome nesta campanha')
  await prisma.inventoryItem.update({ where: { id: itemId }, data: { name, slug } })
  revalidatePath('/inventario')
  revalidatePath('/mestre')
  revalidatePath(`/inventario/${item.slug}`)
  revalidatePath(`/inventario/${slug}`)
}

