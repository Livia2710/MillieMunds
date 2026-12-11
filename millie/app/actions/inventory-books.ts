'use server'

import { requireActiveMembership, requireUserId } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { oneOf, validatedText, validateImageUrl } from '@/lib/validation'
import { sanitizeChapterRecord, validateChapterList } from '@/lib/utils/chapters'
import { createSlug } from '@/lib/utils/slug'

const ITEM_RARITIES = ['comum', 'incomum', 'raro', 'epico', 'lendario', 'mitico'] as const

export async function getBooksForMasterPanel() {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const books = await prisma.inventoryItem.findMany({
    where: { campaignId: membership.campaignId, category: 'livro' },
    include: { chapters: { orderBy: { order: 'asc' } } },
    orderBy: { name: 'asc' },
  })
  return books.map((book) => sanitizeChapterRecord(book))
}

export async function getBookForEditor(itemId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const book = await prisma.inventoryItem.findFirst({
    where: { id: itemId, campaignId: membership.campaignId, category: 'livro' },
    include: { chapters: { orderBy: { order: 'asc' } } },
  })
  if (!book) return null
  return sanitizeChapterRecord(book)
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
  const chapters = validateChapterList(data.chapters, true) ?? []
  const slug = createSlug(name)
  if (!slug) throw new Error('O título precisa conter letras ou números')
  const duplicate = await prisma.inventoryItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: itemId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um item com esse nome nesta campanha')
  const duplicateCatalog = await prisma.catalogItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: item.catalogItemId ?? itemId } }, select: { id: true } })
  if (duplicateCatalog) throw new Error('Já existe um item com esse nome nesta campanha')
  const pageColor = /^#[0-9a-f]{6}$/i.test(data.pageColor ?? "") ? data.pageColor! : "#f7f3e9"
  const pageHeader = validatedText(data.pageHeader ?? "", "Cabeçalho", { max: 160, trim: false })
  const pageFooter = validatedText(data.pageFooter ?? "", "Rodapé", { max: 160, trim: false })
  const catalogItemId = item.catalogItemId ?? itemId
  await prisma.$transaction(async tx => {
    await tx.itemChapter.deleteMany({ where: { OR: [{ itemId }, { catalogItemId }] } })
    await tx.catalogItem.update({ where: { id: catalogItemId }, data: {
      name, slug, author, rarity, worldSlug, coverType, coverColor, coverImage,
      pageColor, pageTexture: data.pageTexture ?? true, pageHeader, pageFooter,
    } })
    await tx.inventoryItem.update({ where: { id: itemId }, data: {
      name, slug, author, rarity, worldSlug, coverType, coverColor, coverImage,
      pageColor, pageTexture: data.pageTexture ?? true, pageHeader, pageFooter,
    } })
    if (chapters.length) await tx.itemChapter.createMany({
      data: chapters.map((chapter, order) => ({ ...chapter, order, itemId, catalogItemId })),
    })
  })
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
  await prisma.$transaction([
    prisma.inventoryItem.update({ where: { id: itemId }, data: { isDraft: false } }),
    prisma.catalogItem.updateMany({ where: { id: book.catalogItemId ?? itemId, campaignId: membership.campaignId }, data: { isDraft: false } }),
  ])
  revalidatePath('/inventario')
  revalidatePath('/mestre')
}

export async function renameBook(itemId: string, value: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, campaignId: membership.campaignId, category: 'livro' } })
  if (!item) throw new Error('Livro não encontrado nesta campanha')
  const name = validatedText(value, 'Título do livro', { min: 1, max: 120 })
  const slug = createSlug(name)
  if (!slug) throw new Error('O título precisa conter letras ou números')
  const duplicate = await prisma.inventoryItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: itemId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um item com esse nome nesta campanha')
  const duplicateCatalog = await prisma.catalogItem.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: item.catalogItemId ?? itemId } }, select: { id: true } })
  if (duplicateCatalog) throw new Error('Já existe um item com esse nome nesta campanha')
  const catalogItemId = item.catalogItemId ?? itemId
  await prisma.$transaction([
    prisma.inventoryItem.update({ where: { id: itemId }, data: { name, slug } }),
    prisma.catalogItem.update({ where: { id: catalogItemId }, data: { name, slug } }),
  ])
  revalidatePath('/inventario')
  revalidatePath('/mestre')
  revalidatePath(`/inventario/${item.slug}`)
  revalidatePath(`/inventario/${slug}`)
}

