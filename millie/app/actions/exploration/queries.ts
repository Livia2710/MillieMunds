"use server";

import { prisma } from "@/lib/prisma";
import { activeMembership, firstEntryScene } from "./shared";
import type { ExplorationMapRecord, MapFloor, MapRoom, PublicObject } from "@/lib/types/exploration";
import { calcInventoryCapacity } from "@/lib/utils/inventory";
import { doorsFor, isOnce, normalizeAccess } from "@/lib/utils/exploration";

type MapRow = { id: string; name: string; rooms: unknown; floors?: unknown; isEditing: boolean; isPublished: boolean };

const mapRecord = (row: MapRow) => ({
  ...row,
  rooms: (row.rooms ?? []) as MapRoom[],
  floors: (row.floors ?? [{ id: "ground", name: "Térreo" }]) as MapFloor[],
});

export async function listExplorationMaps() {
  const m = await activeMembership();
  const rows =
    m.role === "MASTER"
      ? await prisma.$queryRaw<
          MapRow[]
        >`SELECT "id","name","rooms","floors","isEditing","isPublished" FROM "ExplorationMap" WHERE "campaignId"=${m.campaignId} ORDER BY "createdAt" DESC`
      : await prisma.$queryRaw<
          MapRow[]
        >`SELECT "id","name","rooms","floors","isEditing","isPublished" FROM "ExplorationMap" WHERE "campaignId"=${m.campaignId} AND "isPublished"=true ORDER BY "createdAt" DESC`;
  const [state] = await prisma.$queryRaw<
    Array<{ currentMapId: string | null; currentRoomId: string | null }>
  >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  const maps = rows.map(mapRecord);
  return {
    maps: (m.role === "MASTER"
      ? maps
      : maps.map((map) => ({
          ...map,
          rooms: [],
        }))) satisfies ExplorationMapRecord[],
    currentMapId: state?.currentMapId ?? null,
    currentRoomId: state?.currentRoomId ?? null,
  };
}

export async function getCampaignOrbState() {
  const [location, choice] = await Promise.all([
    getActiveExplorationMap(),
    getExplorationRoomChoice(),
  ]);
  return { location, choice };
}

export async function getActiveExplorationMap() {
  const m = await activeMembership();
  const [state] = await prisma.$queryRaw<
    Array<{ currentMapId: string | null; currentRoomId: string | null }>
  >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  if (!state?.currentMapId || !state.currentRoomId) return null;
  const [map] = await prisma.$queryRaw<
    Array<{
      name: string;
      rooms: unknown;
      isPublished: boolean;
      isEditing: boolean;
    }>
  >`SELECT "name","rooms","isPublished","isEditing" FROM "ExplorationMap" WHERE "id"=${state.currentMapId} AND "campaignId"=${m.campaignId} LIMIT 1`;
  if (!map) return null;
  const room = ((map.rooms ?? []) as MapRoom[]).find(
    (candidate) => candidate.id === state.currentRoomId,
  );
  const [explorationState] = await prisma.$queryRaw<
    Array<{ activeInteraction: unknown }>
  >`SELECT "activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  const active = explorationState?.activeInteraction as {
    type?: string;
    mapId?: string;
    roomId?: string;
  } | null;
  return {
    mapId: state.currentMapId,
    roomId: state.currentRoomId,
    mapName: map.name,
    roomName: room?.name ?? null,
    hasClass: !!room?.class && map.isPublished && !map.isEditing,
    classActive:
      active?.type === "class" &&
      active.mapId === state.currentMapId &&
      active.roomId === state.currentRoomId,
  };
}

export async function getExplorationAssets() {
  const m = await activeMembership("MASTER");
  const [maps, items, allItems] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        rooms: unknown;
        isPublished: boolean;
        isEditing: boolean;
      }>
    >`SELECT "id","name","rooms","floors","isPublished","isEditing" FROM "ExplorationMap" WHERE "campaignId"=${m.campaignId} ORDER BY "createdAt" DESC`,
    prisma.catalogItem.findMany({
      where: {
        campaignId: m.campaignId,
        isLocked: false,
        isDraft: false,
      },
      select: { id: true, name: true, category: true, image: true },
      orderBy: { name: "asc" },
    }),
    prisma.catalogItem.findMany({
      where: { campaignId: m.campaignId, isDraft: false },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const characters = await prisma.character.findMany({
    where: { campaignId: m.campaignId },
    select: {
      id: true,
      name: true,
      image: true,
      portraitImage: true,
      category: true,
    },
    orderBy: { name: "asc" },
  });
  return { maps: maps.map(mapRecord), items, allItems, characters };
}

export async function getExplorationMap(id: string) {
  const m = await activeMembership("MASTER");
  const rows = await prisma.$queryRaw<
    MapRow[]
  >`SELECT "id","name","rooms","floors","isEditing","isPublished" FROM "ExplorationMap" WHERE "id"=${id} AND "campaignId"=${m.campaignId} LIMIT 1`;
  return rows[0] ? mapRecord(rows[0]) : null;
}

export async function getPlayerExplorationSnapshot(
  previewMapId?: string,
  previewRoomId?: string,
) {
  const m = await activeMembership();
  const previewMaps =
    m.role === "MASTER"
      ? (
          await prisma.$queryRaw<
            MapRow[]
          >`SELECT "id","name","rooms","floors","isEditing","isPublished" FROM "ExplorationMap" WHERE "campaignId"=${m.campaignId} ORDER BY "createdAt" DESC`
        ).map((x) => ({
          id: x.id,
          name: x.name,
          rooms: ((x.rooms ?? []) as MapRoom[]).map((r) => ({
            id: r.id,
            name: r.name,
            floorName:
              ((x.floors ?? []) as MapFloor[]).find(
                (f) => f.id === (r.floorId ?? "ground"),
              )?.name ?? "Térreo",
          })),
        }))
      : [];
  const closed = (notice: string) => ({
    map: null,
    room: null,
    doors: [],
    notice,
    characters: [],
    masterPreview: m.role === "MASTER",
    previewMaps,
    activeInteraction: null,
  });
  const [s] = await prisma.$queryRaw<
    Array<{ currentMapId: string | null; currentRoomId: string | null }>
  >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  const selectedMapId =
    m.role === "MASTER" && previewMapId ? previewMapId : s?.currentMapId;
  const selectedRoomId =
    m.role === "MASTER" && previewMapId ? previewRoomId : s?.currentRoomId;
  if (!selectedMapId || !selectedRoomId)
    return closed(
      m.role === "MASTER"
        ? "Escolha um mapa e uma sala para pré-visualizar."
        : "O Mestre ainda não liberou um mapa para exploração.",
    );
  const [row] = await prisma.$queryRaw<
    MapRow[]
  >`SELECT "id","name","rooms","floors","isEditing","isPublished" FROM "ExplorationMap" WHERE "id"=${selectedMapId} AND "campaignId"=${m.campaignId} LIMIT 1`;
  if (!row) return closed("Mapa não encontrado.");
  if (!row?.isPublished && m.role !== "MASTER")
    return closed("O Mestre ainda não liberou um mapa para exploração.");
  if (row?.isEditing && m.role !== "MASTER")
    return closed(
      "O Mestre está editando o mapa. A exploração será liberada novamente em breve.",
    );
  const rooms = (row.rooms ?? []) as MapRoom[];
  const room = rooms.find((r) => r.id === selectedRoomId);
  if (!room)
    return closed(
      "A sala atual deixou de existir. O Mestre precisa reposicionar o grupo.",
    );

  const found = await prisma.$queryRaw<
    Array<{ objectId: string }>
  >`SELECT "objectId" FROM "ExplorationDiscovery" WHERE "campaignId"=${m.campaignId} AND "mapId"=${row.id}`;
  const done = new Set(found.map((f) => f.objectId));
  if (
    m.role === "PLAYER" &&
    s?.currentMapId === row.id &&
    s.currentRoomId === room.id &&
    room.objects.some((o) => o.type === "scene" && !done.has(o.id))
  ) {
    await prisma.$transaction(async (tx) => {
      const [state] = await tx.$queryRaw<
        Array<{
          currentMapId: string | null;
          currentRoomId: string | null;
          activeInteraction: unknown;
        }>
      >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
      if (
        !state ||
        state.currentMapId !== row.id ||
        state.currentRoomId !== room.id ||
        state.activeInteraction
      )
        return;
      const interaction = await firstEntryScene(
        tx,
        m.campaignId,
        row.id,
        room,
        m.userId,
      );
      if (interaction)
        await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=${JSON.stringify(interaction)}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    });
  }
  const itemIds = room.objects.flatMap((o) =>
    o.type === "item" && o.inventoryItemId ? [o.inventoryItemId] : [],
  );
  const free = new Set(
    (
      await prisma.catalogItem.findMany({
        where: {
          id: { in: itemIds },
          campaignId: m.campaignId,
          isLocked: false,
          isDraft: false,
        },
        select: { id: true },
      })
    ).map((i) => i.id),
  );
  const mapCharacterIds = room.objects.flatMap((object) =>
    object.type === "character" && object.characterId
      ? [object.characterId]
      : [],
  );
  const mapCharacters = mapCharacterIds.length
    ? await prisma.character.findMany({
        where: { id: { in: mapCharacterIds }, campaignId: m.campaignId },
        select: { id: true, image: true, portraitImage: true },
      })
    : [];
  const characterById = new Map(
    mapCharacters.map((character) => [character.id, character]),
  );
  const objects: PublicObject[] = room.objects
    .filter(
      (o) =>
        (o.type !== "scene" || m.role === "MASTER") &&
        !(isOnce(o) && done.has(o.id)) &&
        (o.type !== "item" ||
          (!!o.inventoryItemId && free.has(o.inventoryItemId))),
    )
    .map((o) => ({
      id: o.id,
      title: o.title,
      type: o.type,
      x: o.x,
      y: o.y,
      width: o.width,
      height: o.height,
      image: o.image,
      speakerImage:
        o.speakerImage ??
        (o.characterId
          ? (characterById.get(o.characterId)?.portraitImage ??
            characterById.get(o.characterId)?.image ??
            undefined)
          : undefined),
      portalState:
        o.type === "portal" ? (o.portalState ?? "active") : undefined,
      portalStyle: o.type === "portal" ? (o.portalStyle ?? "arch") : undefined,
      description: o.type === "mission" ? o.description : undefined,
      missionObjectiveItemId:
        o.type === "mission" ? o.missionObjectiveItemId : undefined,
      missionObjectiveQuantity:
        o.type === "mission" ? o.missionObjectiveQuantity : undefined,
      missionFavorCharacterId:
        o.type === "mission" ? o.missionFavorCharacterId : undefined,
      missionFavorDelta: o.type === "mission" ? o.missionFavorDelta : undefined,
      missionCurrencyDelta:
        o.type === "mission" ? o.missionCurrencyDelta : undefined,
      needsCode: o.type === "portal" && !!normalizeAccess(o.access).code,
    }));

  const mine =
    m.role === "PLAYER"
      ? await prisma.character.findMany({
          where: { campaignId: m.campaignId, playerId: m.userId },
          select: {
            id: true,
            name: true,
            image: true,
            portraitImage: true,
            forca: true,
            level: true,
            birthRank: true,
            rankLosses: true,
            race: { select: { isCorrupted: true } },
          },
        })
      : [];
  const inv = mine.length
    ? await prisma.inventoryItem.findMany({
        where: {
          campaignId: m.campaignId,
          ownerId: { in: mine.map((c) => c.id) },
        },
        select: { id: true, ownerId: true, catalogItem: { select: { name: true } } },
      })
    : [];
  const characters = mine.map((c) => {
    const owned = inv.filter((i) => i.ownerId === c.id);
    return {
      id: c.id,
      name: c.name,
      image: c.image,
      portraitImage: c.portraitImage,
      capacity: calcInventoryCapacity(c),
      used: owned.length,
      items: owned.map((i) => ({ id: i.id, name: i.catalogItem?.name ?? "Item" })),
    };
  });

  const [stateRow] =
    !previewMapId && s?.currentMapId === row.id
      ? await prisma.$queryRaw<
          Array<{ activeInteraction: unknown }>
        >`SELECT "activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`
      : [];
  const storedInteraction = stateRow?.activeInteraction as {
    mapId: string;
    roomId: string;
    objectId: string;
    title: string;
    type: string;
    image?: string;
    speakerImage?: string;
    description?: string;
    options?: MapRoom["objects"][number]["options"];
    choiceText?: string;
  } | null;
  let activeInteraction = storedInteraction;
  if (activeInteraction?.type === "class") {
    const lesson = activeInteraction as typeof activeInteraction & {
      correctOptionId?: string;
      answers?: Record<string, { correct: boolean; selectedOptionId: string }>;
    };
    const ownIds = new Set(mine.map((character) => character.id));
    activeInteraction = {
      ...lesson,
      ...(m.role === "PLAYER"
        ? {
            correctOptionId: undefined,
            answers: Object.fromEntries(
              Object.entries(lesson.answers ?? {}).filter(([id]) =>
                ownIds.has(id),
              ),
            ),
          }
        : {}),
    };
  }
  return {
    map: { id: row.id, name: row.name },
    room: {
      id: room.id,
      name: room.name,
      floorName:
        ((row.floors ?? []) as MapFloor[]).find(
          (f) => f.id === (room.floorId ?? "ground"),
        )?.name ?? "Térreo",
      background: room.background ?? null,
      objects,
    },
    doors: doorsFor(rooms, room),
    notice: null,
    characters,
    masterPreview: m.role === "MASTER",
    previewMaps,
    activeInteraction:
      activeInteraction?.mapId === row.id &&
      activeInteraction.roomId === room.id
        ? activeInteraction
        : null,
  };
}

export async function getExplorationRoomChoice() {
  const m = await activeMembership();
  const [state] = await prisma.$queryRaw<
    Array<{ activeInteraction: unknown }>
  >`SELECT "activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  const interaction = state?.activeInteraction as {
    id: string;
    mapId: string;
    roomId: string;
    objectId: string;
    title: string;
    type: string;
    description: string;
    options: Array<{ id: string; label: string; targetRoomId: string }>;
  } | null;
  if (!interaction || interaction.type !== "room-choice") return null;
  return {
    id: interaction.id,
    mapId: interaction.mapId,
    roomId: interaction.roomId,
    title: interaction.title,
    description: interaction.description,
    options: interaction.options,
  };
}

export async function getExplorationProgress() {
  const m = await activeMembership("MASTER");
  const [state] = await prisma.$queryRaw<
    Array<{ currentMapId: string | null; currentRoomId: string | null }>
  >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} LIMIT 1`;
  const found = await prisma.$queryRaw<
    Array<{
      mapId: string;
      mapName: string;
      objectId: string;
      type: string;
      title: string;
      itemName: string | null;
      foundBy: string | null;
      createdAt: Date;
    }>
  >`
    SELECT d."mapId", mp."name" AS "mapName", d."objectId", d."type", d."title", d."itemName", c."name" AS "foundBy", d."createdAt"
    FROM "ExplorationDiscovery" d
    JOIN "ExplorationMap" mp ON mp."id" = d."mapId"
    LEFT JOIN "Character" c ON c."id" = d."characterId"
    WHERE d."campaignId" = ${m.campaignId} ORDER BY d."createdAt" DESC`;
  return { state: state ?? null, found };
}
