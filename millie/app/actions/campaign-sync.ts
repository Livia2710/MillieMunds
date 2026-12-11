"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import type { MapRoom } from "@/lib/types/exploration";

export async function getCampaignSyncSnapshot(claimToasts = false) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const memberships = await prisma.campaignMember.findMany({
    where: { userId, campaign: { archived: false } },
    select: {
      role: true, active: true,
      campaign: { select: { id: true, name: true, description: true, inviteCode: true, isActive: true } },
    },
    orderBy: { joinedAt: "asc" },
  });
  const active = memberships.find((membership) => membership.active);
  const campaigns = memberships.map(({ campaign, ...membership }) => ({
    ...campaign,
    inviteCode: membership.role === "MASTER" ? campaign.inviteCode : "",
    role: membership.role,
    active: membership.active,
    isCampaignActive: campaign.isActive,
  }));
  const campaignId = active?.campaign.id;

  const [notifications, unreadCount, latestEvent, claimedToasts, exploration, playerCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId, inInbox: true }, orderBy: { createdAt: "desc" }, take: 8,
      select: { id: true, type: true, title: true, message: true, href: true, createdAt: true, readAt: true },
    }),
    prisma.notification.count({ where: { userId, inInbox: true, readAt: null } }),
    campaignId ? prisma.campaignEvent.findFirst({ where: { campaignId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }) : null,
    claimToasts ? prisma.$transaction(async (tx) => tx.$queryRaw<Array<{ id: string; title: string; message: string; inInbox: boolean }>>`
      WITH pending AS (
        SELECT "id" FROM "Notification"
        WHERE "userId" = ${userId} AND "readAt" IS NULL AND "toastSeenAt" IS NULL
        ORDER BY "createdAt" ASC
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "Notification" AS notification
      SET "toastSeenAt" = NOW()
      FROM pending
      WHERE notification."id" = pending."id" AND notification."toastSeenAt" IS NULL
      RETURNING notification."id", notification."title", notification."message", notification."inInbox"
    `) : [],
    campaignId && active?.campaign.isActive ? getActiveExplorationSummary(campaignId) : null,
    campaignId ? prisma.campaignMember.count({ where: { campaignId, role: "PLAYER" } }) : 0,
  ]);

  return {
    campaigns,
    playerCount,
    activeMap: exploration?.location ?? null,
    roomChoice: exploration?.choice ?? null,
    notifications,
    unreadCount,
    latestEventId: latestEvent?.id ?? null,
    toasts: claimedToasts.map(({ id, title, message, inInbox }) => ({ id, title, message, inInbox })),
  };
}

async function getActiveExplorationSummary(campaignId: string) {
  const [state] = await prisma.$queryRaw<Array<{ currentMapId: string | null; currentRoomId: string | null; activeInteraction: unknown }>>`
    SELECT "currentMapId", "currentRoomId", "activeInteraction"
    FROM "CampaignExplorationState" WHERE "campaignId" = ${campaignId} LIMIT 1
  `;
  const interaction = state?.activeInteraction as {
    id?: string; mapId?: string; roomId?: string; objectId?: string; title?: string; type?: string;
    description?: string; options?: Array<{ id: string; label: string; targetRoomId: string }>;
  } | null;
  const choice = interaction?.type === "room-choice" ? {
    id: interaction.id ?? "", mapId: interaction.mapId ?? "", roomId: interaction.roomId ?? "",
    title: interaction.title ?? "", description: interaction.description ?? "", options: interaction.options ?? [],
  } : null;
  if (!state?.currentMapId || !state.currentRoomId) return { location: null, choice };

  const map = await prisma.explorationMap.findFirst({
    where: { id: state.currentMapId, campaignId }, select: { name: true, rooms: true, isPublished: true, isEditing: true },
  });
  if (!map) return { location: null, choice };
  const room = (map.rooms as MapRoom[]).find((entry) => entry.id === state.currentRoomId);
  return {
    location: {
      mapId: state.currentMapId,
      roomId: state.currentRoomId,
      mapName: map.name,
      roomName: room?.name ?? null,
      hasClass: !!room?.class && map.isPublished && !map.isEditing,
      classActive: interaction?.type === "class" && interaction.mapId === state.currentMapId && interaction.roomId === state.currentRoomId,
    },
    choice,
  };
}
