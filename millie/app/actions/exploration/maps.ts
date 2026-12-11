"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { activeMembership, firstEntryScene } from "./shared";
import type { MapFloor, MapRoom } from "@/lib/types/exploration";
import { normalizeAccess, validateRoomsGeometry } from "@/lib/utils/exploration";

function checkedRooms(value: unknown): MapRoom[] {
  // 1. Validação inicial do array de salas
  if (!Array.isArray(value) || value.length > 80) {
    throw new Error("O mapa pode ter até 80 salas");
  }

  // Fazemos o cast para 'any[]' temporariamente para inspecionar com segurança
  const rooms = value as MapRoom[];

  // Criamos o Set de IDs logo no início para usar nas validações
  const ids = new Set(rooms.map((r) => r?.id).filter(Boolean));

  const okUrl = (v?: string) =>
    !v || (v.length <= 2048 && /^https:\/\//.test(v));

  for (const room of rooms) {
    // Validação básica da estrutura da sala
    if (
      !room ||
      !room.id ||
      typeof room.name !== "string" ||
      room.name.length > 80 ||
      !Array.isArray(room.connections) ||
      !Array.isArray(room.objects) ||
      room.objects.length > 100
    ) {
      throw new Error("Dados de sala inválidos");
    }

    // Validação da imagem de fundo da sala
    if (!okUrl(room.background)) {
      throw new Error("Imagem de fundo inválida");
    }
    if (room.class) {
      const lesson = room.class;
      if (
        typeof lesson.prompt !== "string" ||
        lesson.prompt.length > 2000 ||
        !Array.isArray(lesson.options) ||
        lesson.options.length < 2 ||
        lesson.options.length > 6 ||
        lesson.options.some(
          (option) =>
            !option?.id ||
            typeof option.label !== "string" ||
            !option.label.trim() ||
            option.label.length > 160,
        ) ||
        !lesson.correctOptionId ||
        !lesson.options.some(
          (option) => option.id === lesson.correctOptionId,
        ) ||
        !lesson.teacherCharacterId ||
        !Number.isInteger(lesson.favorReward ?? 1) ||
        (lesson.favorReward ?? 1) < 1 ||
        (lesson.favorReward ?? 1) > 3 ||
        !okUrl(lesson.image)
      ) {
        throw new Error(
          `Configure professor, pergunta, imagem opcional e de 2 a 6 respostas para a aula de "${room.name}"`,
        );
      }
      if (lesson.ritualSymbol && lesson.ritualSymbol.length > 500)
        throw new Error(
          "O símbolo de ritual deve ter no máximo 500 caracteres",
        );
    }

    // Validação das conexões entre salas
    if (
      room.connections.some(
        (c) => !c || c.roomId === room.id || !ids.has(c.roomId),
      )
    ) {
      throw new Error("Conexão inválida entre salas");
    }
    if (
      room.roomChoiceTargets !== undefined &&
      (!Array.isArray(room.roomChoiceTargets) ||
        room.roomChoiceTargets.length > 80 ||
        room.roomChoiceTargets.some(
          (id) => typeof id !== "string" || id === room.id || !ids.has(id),
        ) ||
        new Set(room.roomChoiceTargets).size !== room.roomChoiceTargets.length)
    ) {
      throw new Error(
        `Destinos inválidos na escolha de sala de "${room.name}"`,
      );
    }

    // Validação dos objetos/elementos da sala
    for (const object of room.objects) {
      if (
        !object ||
        !object.id ||
        !["scene", "item", "character", "portal", "mission"].includes(
          object.type,
        )
      ) {
        throw new Error("Elemento inválido");
      }

      // Validação de posição (x, y)
      if (
        ![object.x, object.y].every(
          (n) => Number.isFinite(n) && n >= 0 && n <= 100,
        )
      ) {
        throw new Error("Posição de elemento inválida");
      }
      if (
        (object.width !== undefined &&
          (!Number.isFinite(object.width) ||
            object.width < 1 ||
            object.width > 100)) ||
        (object.height !== undefined &&
          (!Number.isFinite(object.height) ||
            object.height < 1 ||
            object.height > 100))
      ) {
        throw new Error("Tamanho de elemento inválido");
      }

      // Validação de Textos (title e description) e Imagem do objeto
      if (
        typeof object.title !== "string" ||
        object.title.length > 120 ||
        (object.description && typeof object.description !== "string") ||
        (object.description?.length ?? 0) > 2000 ||
        !okUrl(object.image) ||
        !okUrl(object.speakerImage)
      ) {
        throw new Error("Elemento com dados inválidos");
      }

      // Regras de negócio específicas por tipo de objeto
      if (object.type === "item" && !object.inventoryItemId) {
        throw new Error(
          `Selecione um item do inventário para "${object.title}"`,
        );
      }

      if (
        object.type === "portal" &&
        (!object.targetMapId || !object.targetRoomId)
      ) {
        throw new Error(
          `Configure o mapa e a sala de destino do portal "${object.title}"`,
        );
      }
      if (
        object.type === "portal" &&
        object.portalState !== undefined &&
        !["active", "inactive", "blocked"].includes(object.portalState)
      ) {
        throw new Error(`Estado inválido para o portal "${object.title}"`);
      }
      if (
        object.type === "portal" &&
        object.portalStyle !== undefined &&
        !["arch", "rune-circle", "mirror", "rift"].includes(object.portalStyle)
      ) {
        throw new Error(`Forma inválida para o portal "${object.title}"`);
      }
      if (
        object.type === "mission" &&
        (!object.missionObjectiveItemId ||
          !Number.isInteger(object.missionObjectiveQuantity) ||
          (object.missionObjectiveQuantity ?? 0) < 1 ||
          (object.missionObjectiveQuantity ?? 0) > 999)
      )
        throw new Error(
          `Configure o item e a quantidade do objetivo da missão "${object.title}"`,
        );
      if (
        object.type === "mission" &&
        (!Number.isInteger(object.missionFavorDelta ?? 0) ||
          Math.abs(object.missionFavorDelta ?? 0) > 3 ||
          !Number.isInteger(object.missionCurrencyDelta ?? 0))
      )
        throw new Error(`Recompensa inválida na missão "${object.title}"`);

      // Validação das opções da cena (garantindo que é um array antes de testar)
      if (Array.isArray(object.options)) {
        if (
          object.options.some(
            (option) =>
              !option ||
              typeof option.label !== "string" ||
              !option.label.trim(),
          )
        ) {
          throw new Error("Preencha o nome de todas as opções da cena");
        }
      }
    }
  }
  validateRoomsGeometry(rooms as MapRoom[]);
  return rooms as MapRoom[];
}

export async function createExplorationMap(name = "Novo mapa") {
  const m = await activeMembership("MASTER");
  const id = randomUUID();
  const clean = name.trim().slice(0, 80) || "Novo mapa";
  // Raw SQL bypasses Prisma's @updatedAt handling, so provide both timestamps.
  await prisma.$executeRaw`INSERT INTO "ExplorationMap" ("id","campaignId","name","rooms","floors","isEditing","isPublished","createdAt","updatedAt") VALUES (${id},${m.campaignId},${clean},'[]'::jsonb,'[{"id":"ground","name":"Térreo"}]'::jsonb,true,false,NOW(),NOW())`;
  revalidatePath("/mapas");
  return id;
}

export async function saveExplorationMap(
  id: string,
  name: string,
  value: unknown,
  floorValue?: unknown,
) {
  const m = await activeMembership("MASTER");
  const rooms = checkedRooms(value).map((room) => ({
    ...room,
    connections: room.connections.map((connection) => ({
      ...connection,
      accessMode:
        connection.accessMode ??
        (Object.values(normalizeAccess(connection.access)).some(Boolean)
          ? "restricted"
          : "open"),
    })),
  }));
  const clean = name.trim().slice(0, 80) || "Mapa sem nome";
  const floors = Array.isArray(floorValue)
    ? floorValue
        .filter(
          (f): f is MapFloor =>
            !!f &&
            typeof f.id === "string" &&
            typeof f.name === "string" &&
            !!f.name.trim(),
        )
        .slice(0, 20)
    : [{ id: "ground", name: "Térreo" }];
  if (!floors.length) throw new Error("Adicione pelo menos um andar");
  const floorIds = new Set(floors.map((f) => f.id));
  if (rooms.some((r) => !floorIds.has(r.floorId ?? "ground")))
    throw new Error("Cada sala precisa pertencer a um andar existente");
  const missionItems = [
    ...new Set(
      rooms.flatMap((room) =>
        room.objects
          .filter((object) => object.type === "mission")
          .map((object) => object.missionObjectiveItemId!),
      ),
    ),
  ];
  const rewardItems = [
    ...new Set(
      rooms.flatMap((room) => room.objects
        .filter((object) => object.type === "item")
        .map((object) => object.inventoryItemId!)),
    ),
  ];
  const missionFavorCharacters = [
    ...new Set(
      rooms.flatMap((room) =>
        room.objects
          .filter(
            (object) =>
              object.type === "mission" &&
              (object.missionFavorDelta ?? 0) !== 0,
          )
          .map((object) => object.missionFavorCharacterId)
          .filter((value): value is string => !!value),
      ),
    ),
  ];
  const classTeachers = [
    ...new Set(
      rooms
        .map((room) => room.class?.teacherCharacterId)
        .filter((value): value is string => !!value),
    ),
  ];
  const allCatalogItemIds = [...new Set([...missionItems, ...rewardItems])];
  if (
    allCatalogItemIds.length &&
    (await prisma.catalogItem.count({
      where: { id: { in: allCatalogItemIds }, campaignId: m.campaignId },
    })) !== allCatalogItemIds.length
  )
    throw new Error(
      "Uma missão referencia um item que não pertence à campanha",
    );
  if (
    missionFavorCharacters.length &&
    (await prisma.character.count({
      where: { id: { in: missionFavorCharacters }, campaignId: m.campaignId },
    })) !== missionFavorCharacters.length
  )
    throw new Error(
      "Uma missão referencia um personagem inválido para a recompensa de Favor",
    );
  if (
    classTeachers.length &&
    (await prisma.character.count({
      where: { id: { in: classTeachers }, campaignId: m.campaignId },
    })) !== classTeachers.length
  )
    throw new Error(
      "Uma aula referencia um professor que não pertence à campanha",
    );
  const n =
    await prisma.$executeRaw`UPDATE "ExplorationMap" SET "name"=${clean},"rooms"=${JSON.stringify(rooms)}::jsonb,"floors"=${JSON.stringify(floors)}::jsonb,"updatedAt"=NOW() WHERE "id"=${id} AND "campaignId"=${m.campaignId} AND "isEditing"=true`;
  if (!n) throw new Error("Mapa não encontrado ou edição encerrada");
  revalidatePath("/mapas");
}

export async function finishExplorationMap(id: string) {
  const m = await activeMembership("MASTER");
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ rooms: unknown }>
    >`UPDATE "ExplorationMap" SET "isEditing"=false,"isPublished"=true,"updatedAt"=NOW() WHERE "id"=${id} AND "campaignId"=${m.campaignId} AND jsonb_array_length("rooms")>0 RETURNING "rooms"`;
    if (!rows.length)
      throw new Error("Adicione pelo menos uma sala antes de liberar o mapa");
    const rooms = rows[0].rooms as MapRoom[];
    const states = await tx.$queryRaw<
      Array<{ currentMapId: string | null; currentRoomId: string | null }>
    >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!states.length) {
      const interaction = await firstEntryScene(
        tx,
        m.campaignId,
        id,
        rooms[0],
        m.userId,
      );
      await tx.$executeRaw`INSERT INTO "CampaignExplorationState" ("campaignId","currentMapId","currentRoomId","discovered","activeInteraction","updatedAt") VALUES (${m.campaignId},${id},${rooms[0].id},'[]'::jsonb,${interaction ? JSON.stringify(interaction) : null}::jsonb,NOW())`;
    } else if (!states[0].currentMapId) {
      const interaction = await firstEntryScene(
        tx,
        m.campaignId,
        id,
        rooms[0],
        m.userId,
      );
      await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentMapId"=${id},"currentRoomId"=${rooms[0].id},"activeInteraction"=${interaction ? JSON.stringify(interaction) : null}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    } else if (
      states[0].currentMapId === id &&
      !rooms.some((r) => r.id === states[0].currentRoomId)
    ) {
      const interaction = await firstEntryScene(
        tx,
        m.campaignId,
        id,
        rooms[0],
        m.userId,
      );
      await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentRoomId"=${rooms[0].id},"activeInteraction"=${interaction ? JSON.stringify(interaction) : null}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    }
  });
  revalidatePath("/mapas");
}

export async function beginExplorationMapEdit(id: string) {
  const m = await activeMembership("MASTER");
  const n =
    await prisma.$executeRaw`UPDATE "ExplorationMap" SET "isEditing"=true,"updatedAt"=NOW() WHERE "id"=${id} AND "campaignId"=${m.campaignId}`;
  if (!n) throw new Error("Mapa não encontrado");
  revalidatePath("/mapas");
}

export async function deleteExplorationMap(id: string) {
  const m = await activeMembership("MASTER");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM "ExplorationMap" WHERE "id"=${id} AND "campaignId"=${m.campaignId}`;
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentMapId"=NULL,"currentRoomId"=NULL,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId} AND "currentMapId"=${id}`;
  });
  revalidatePath("/mapas");
}

/** Redefine o estado de descobertas de um mapa. returnItems=true também devolve ao Mestre os itens coletados nele. */
export async function resetExplorationMap(mapId: string, returnItems = false) {
  const m = await activeMembership("MASTER");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (returnItems)
      await tx.$executeRaw`UPDATE "InventoryItem" SET "ownerId"=NULL WHERE "campaignId"=${m.campaignId} AND "id" IN (SELECT "inventoryItemId" FROM "ExplorationDiscovery" WHERE "campaignId"=${m.campaignId} AND "mapId"=${mapId} AND "inventoryItemId" IS NOT NULL)`;
    await tx.$executeRaw`DELETE FROM "ExplorationDiscovery" WHERE "campaignId"=${m.campaignId} AND "mapId"=${mapId}`;
  });
  revalidatePath("/mapas");
}

/** Mestre posiciona o grupo em qualquer sala de um mapa liberado. */
export async function setExplorationLocation(mapId: string, roomId: string) {
  const m = await activeMembership("MASTER");
  const [row] = await prisma.$queryRaw<
    Array<{ rooms: unknown; isPublished: boolean; isEditing: boolean }>
  >`SELECT "rooms","isPublished","isEditing" FROM "ExplorationMap" WHERE "id"=${mapId} AND "campaignId"=${m.campaignId} LIMIT 1`;
  if (
    !row?.isPublished ||
    row.isEditing ||
    !(row.rooms as MapRoom[]).some((r) => r.id === roomId)
  )
    throw new Error("Mapa ou sala indisponível");
  const targetRoom = (row.rooms as MapRoom[]).find(
    (room) => room.id === roomId,
  )!;
  await prisma.$transaction(async (tx) => {
    const interaction = await firstEntryScene(
      tx,
      m.campaignId,
      mapId,
      targetRoom,
      m.userId,
    );
    await tx.$executeRaw`INSERT INTO "CampaignExplorationState" ("campaignId","currentMapId","currentRoomId","discovered","activeInteraction","updatedAt") VALUES (${m.campaignId},${mapId},${roomId},'[]'::jsonb,${interaction ? JSON.stringify(interaction) : null}::jsonb,NOW()) ON CONFLICT ("campaignId") DO UPDATE SET "currentMapId"=EXCLUDED."currentMapId","currentRoomId"=EXCLUDED."currentRoomId","activeInteraction"=EXCLUDED."activeInteraction","updatedAt"=NOW()`;
  });
  revalidatePath("/mapas");
}
