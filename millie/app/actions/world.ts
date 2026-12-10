'use server'

import { auth } from '@/auth'
import { getActiveMembership, requireActiveMembership, requireUserId } from '@/lib/authorization'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { validatedText, validateImageUrl } from '@/lib/validation'
import { sanitizeChapterRecord, validateChapterList } from '@/lib/utils/chapters'
import { createSlug } from '@/lib/utils/slug'


export async function getWorldsByActiveCampaign() {
  const session = await auth()
  if (!session?.user?.id) return []
  const membership = await getActiveMembership(session.user.id)
  if (!membership) return []
  const worlds = await prisma.world.findMany({
    where: { campaignId: membership.campaignId, isDraft: false },
    select: { id: true, slug: true, name: true, description: true, coverImage: true, coverColor: true, isLocked: true },
    orderBy: { name: 'asc' },
  })
  return membership.role === 'MASTER' ? worlds : worlds.map((world) => world.isLocked ? { ...world, description: '' } : world)
}

export async function getWorldsForMasterPanel() {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const worlds = await prisma.world.findMany({ where: { campaignId: membership.campaignId }, include: { chapters: { orderBy: { order: 'asc' } } }, orderBy: { name: 'asc' } })
  return worlds.map((world) => sanitizeChapterRecord(world))
}

export async function getWorldForEditor(worldId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId }, include: { chapters: { orderBy: { order: 'asc' } } } })
  if (!world) return null
  return sanitizeChapterRecord(world)
}

export async function unlockWorld(worldId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId }, select: { id: true } })
  if (!world) throw new Error('Mundo não encontrado nesta campanha')
  await prisma.world.update({ where: { id: world.id }, data: { isLocked: false } })
  revalidatePath('/')
}

export async function createWorld(data: {
  name: string; description: string; coverColor: string; coverImage?: string; pageColor?: string; pageTexture?: boolean; pageHeader?: string; pageFooter?: string; chapters: { title: string; content: string }[]; isDraft?: boolean
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const name = validatedText(data.name, 'Nome do mundo', { min: 2, max: 120 })
  const description = validatedText(data.description, 'Descrição', { max: 10_000, trim: false })
  const coverColor = validatedText(data.coverColor, 'Cor da capa', { min: 1, max: 40 })
  const coverImage = data.coverImage ? validateImageUrl(data.coverImage, 'Imagem da capa') : undefined
  const chapters = validateChapterList(data.chapters)
  const slug = createSlug(name)
  if (!slug) throw new Error('O nome precisa conter letras ou números')
  const duplicate = await prisma.world.findFirst({ where: { campaignId: membership.campaignId, slug }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um mundo com esse nome nesta campanha')
  const worldId = await prisma.$transaction(async (tx) => {
    const world = await tx.world.create({
      data: { name, slug, description, coverColor, coverImage, campaignId: membership.campaignId,
        chapters: { create: chapters.map((chapter, order) => ({ ...chapter, order })) } },
      select: { id: true },
    })
    if (data.isDraft) await tx.$executeRaw`UPDATE \"World\" SET \"isDraft\" = true WHERE \"id\" = ${world.id}`
    return world.id
  })
  revalidatePath('/')
  revalidatePath('/mestre')
  return worldId
}

export async function updateWorld(worldId: string, data: {
  name: string; description: string; coverColor: string; coverImage?: string; pageColor?: string; pageTexture?: boolean; pageHeader?: string; pageFooter?: string; chapters: { title: string; content: string }[]; isDraft?: boolean
}) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId } })
  if (!world) throw new Error('Mundo não encontrado nesta campanha')
  const name = validatedText(data.name, 'Nome do mundo', { min: 2, max: 120 })
  const description = validatedText(data.description, 'Descrição', { max: 10_000, trim: false })
  const coverColor = validatedText(data.coverColor, 'Cor da capa', { min: 1, max: 40 })
  const coverImage = data.coverImage ? validateImageUrl(data.coverImage, 'Imagem da capa') ?? null : null
  const chapters = validateChapterList(data.chapters)
  const slug = createSlug(name)
  if (!slug) throw new Error('O nome precisa conter letras ou números')
  const duplicate = await prisma.world.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: worldId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um mundo com esse nome nesta campanha')
  await prisma.$transaction([
    prisma.chapter.deleteMany({ where: { worldId } }),
    prisma.world.update({ where: { id: worldId }, data: {
      name, slug, description, coverColor, coverImage,
      chapters: { create: chapters.map((chapter, order) => ({ ...chapter, order })) },
    } }),
  ])
  if (data.pageColor !== undefined || data.pageTexture !== undefined || data.pageHeader !== undefined || data.pageFooter !== undefined) {
    const pageColor = data.pageColor === undefined ? null : validatedText(data.pageColor, 'Cor das páginas', { min: 7, max: 7 })
    if (pageColor !== null && !/^#[0-9a-f]{6}$/i.test(pageColor)) throw new Error('A cor das páginas precisa estar no formato hexadecimal')
    const pageTexture = data.pageTexture ?? null
    const pageHeader = data.pageHeader === undefined ? null : validatedText(data.pageHeader, 'Cabeçalho', { max: 160, trim: false })
    const pageFooter = data.pageFooter === undefined ? null : validatedText(data.pageFooter, 'Rodapé', { max: 160, trim: false })
    await prisma.$executeRaw`UPDATE "World" SET "pageColor" = COALESCE(${pageColor}, "pageColor"), "pageTexture" = COALESCE(${pageTexture}, "pageTexture"), "pageHeader" = COALESCE(${pageHeader}, "pageHeader"), "pageFooter" = COALESCE(${pageFooter}, "pageFooter") WHERE "id" = ${worldId}`
  }
  if (data.isDraft !== undefined) await prisma.$executeRaw`UPDATE \"World\" SET \"isDraft\" = ${data.isDraft} WHERE \"id\" = ${worldId}`
  revalidatePath('/')
  revalidatePath('/mestre')
  revalidatePath(`/mundos/${world.slug}`)
  revalidatePath(`/mundos/${slug}`)
}

export async function publishWorld(worldId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId }, include: { chapters: true } })
  if (!world) throw new Error('Mundo não encontrado nesta campanha')
  if (world.chapters.some((chapter) => !chapter.title.trim())) throw new Error('Dê um título para todos os capítulos antes de publicar')
  await prisma.$executeRaw`UPDATE \"World\" SET \"isDraft\" = false WHERE \"id\" = ${worldId}`
  revalidatePath('/')
  revalidatePath('/mestre')
}

export async function renameWorld(worldId: string, value: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId } })
  if (!world) throw new Error('Mundo não encontrado nesta campanha')
  const name = validatedText(value, 'Nome do mundo', { min: 2, max: 120 })
  const slug = createSlug(name)
  if (!slug) throw new Error('O nome precisa conter letras ou números')
  const duplicate = await prisma.world.findFirst({ where: { campaignId: membership.campaignId, slug, id: { not: worldId } }, select: { id: true } })
  if (duplicate) throw new Error('Já existe um mundo com esse nome nesta campanha')
  await prisma.world.update({ where: { id: worldId }, data: { name, slug } })
  revalidatePath('/')
  revalidatePath('/mestre')
  revalidatePath(`/mundos/${world.slug}`)
  revalidatePath(`/mundos/${slug}`)
}

export async function deleteWorld(worldId: string) {
  const membership = await requireActiveMembership(await requireUserId(), 'MASTER')
  const world = await prisma.world.findFirst({ where: { id: worldId, campaignId: membership.campaignId }, select: { id: true } })
  if (!world) throw new Error('Mundo não encontrado nesta campanha')
  await prisma.$transaction([prisma.chapter.deleteMany({ where: { worldId } }), prisma.world.delete({ where: { id: worldId } })])
  revalidatePath('/')
  revalidatePath('/mestre')
}
