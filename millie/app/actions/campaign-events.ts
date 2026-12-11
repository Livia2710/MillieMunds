"use server";

import { requireActiveMembership, requireUserId } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 20;

export async function getMasterCampaignEvents(page = 1, playerId = "") {
  const userId = await requireUserId();
  const membership = await requireActiveMembership(userId, "MASTER");
  const pageNumber = Number.isInteger(page) ? Math.max(1, Math.min(page, 10_000)) : 1;
  if (playerId && !await prisma.campaignMember.findFirst({
    where: { campaignId: membership.campaignId, userId: playerId, role: "PLAYER", active: true }, select: { id: true },
  })) throw new Error("Jogador não encontrado nesta campanha");

  const where = {
    campaignId: membership.campaignId,
    ...(playerId ? { OR: [
      { actorUserId: playerId },
      { targetCharacter: { playerId } },
    ] } : {}),
  };
  const [events, total, players] = await Promise.all([
    prisma.campaignEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (pageNumber - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, type: true, summary: true, createdAt: true,
        actor: { select: { username: true } },
        targetCharacter: { select: { name: true, playerId: true } },
      },
    }),
    prisma.campaignEvent.count({ where }),
    prisma.campaignMember.findMany({
      where: { campaignId: membership.campaignId, role: "PLAYER", active: true },
      orderBy: { joinedAt: "asc" }, select: { userId: true, user: { select: { username: true } } },
    }),
  ]);

  const playerNames = new Map(players.map((player) => [player.userId, player.user.username || "Jogador"]));
  return {
    events: events.map((event) => ({
      ...event,
      playerName: (event.targetCharacter?.playerId ? playerNames.get(event.targetCharacter.playerId) : undefined) ?? event.actor?.username ?? "Membro da campanha",
      characterName: event.targetCharacter?.name ?? null,
    })),
    total,
    page: pageNumber,
    pageSize: PAGE_SIZE,
    players: players.map((player) => ({ id: player.userId, name: player.user.username || "Jogador" })),
  };
}
