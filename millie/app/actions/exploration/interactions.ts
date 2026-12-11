"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { activeMembership, firstEntryScene, type Tx } from "./shared";
import type { MapFloor, MapRoom } from "@/lib/types/exploration";
import { calcInventoryCapacity } from "@/lib/utils/inventory";
import { Prisma } from "@/lib/generated/prisma";
import { isOnce, normalizeAccess } from "@/lib/utils/exploration";
import { createCampaignEvent } from "@/lib/campaign-events";

async function assertAccess(
  tx: Tx,
  campaignId: string,
  playerId: string,
  raw: unknown,
  code?: string,
) {
  const a = normalizeAccess(raw);
  if (a.code && a.code.toLowerCase() !== (code ?? "").trim().toLowerCase())
    throw new Error("Código incorreto");
  if (!a.level && !a.itemId && !a.affinityCharacterId) return;
  const party = await tx.character.findMany({
    where: { campaignId, playerId },
    select: { id: true, level: true, category: true },
  });
  if (a.level && !party.some((c) => c.level >= a.level!))
    throw new Error(`Seu personagem precisa ter nível ${a.level}`);
  if (
    a.itemId &&
    !(await tx.inventoryItem.count({
      where: {
        catalogItemId: a.itemId,
        campaignId,
        ownerId: { in: party.map((c) => c.id) },
      },
    }))
  )
    throw new Error("Seu personagem não possui o item necessário");
  const students = party.filter((character) => character.category === "aluno");
  if (
    a.affinityCharacterId &&
    (!students.length ||
      !(
        await tx.$queryRaw<
          Array<{ ok: number }>
        >`SELECT 1 AS ok FROM "CharacterAffinity" WHERE "campaignId"=${campaignId} AND "sourceCharacterId"=${a.affinityCharacterId} AND "targetCharacterId" IN (${Prisma.join(students.map((c) => c.id))}) AND "value">=${a.affinity ?? 0} LIMIT 1`
      ).length)
  )
    throw new Error(
      `Um aluno precisa ter Favor ${a.affinity ?? 0} com o personagem exigido`,
    );
}

export async function moveExplorationGroup(
  fromRoomId: string,
  roomId: string,
  accessCode?: string,
) {
  const m = await activeMembership();
  const moved = await prisma.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<
      Array<{ currentMapId: string | null; currentRoomId: string | null }>
    >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (m.role === "MASTER")
      throw new Error("A visão de jogador do Mestre é apenas uma prévia");
    if (!s?.currentMapId || !s.currentRoomId)
      throw new Error("Nenhum mapa ativo");
    if (s.currentRoomId !== fromRoomId)
      throw new Error("O grupo já mudou de sala");
    const [map] = await tx.$queryRaw<
      Array<{ rooms: unknown; isEditing: boolean; isPublished: boolean }>
    >`SELECT "rooms","isEditing","isPublished" FROM "ExplorationMap" WHERE "id"=${s.currentMapId} AND "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!map?.isPublished || map.isEditing)
      throw new Error("O mapa está temporariamente fechado para edição");
    const rooms = map.rooms as MapRoom[];
    const current = rooms.find((r) => r.id === s.currentRoomId);
    const dest = rooms.find((r) => r.id === roomId);
    const door =
      current?.connections.find((c) => c.roomId === roomId) ??
      dest?.connections.find(
        (c) => c.roomId === s.currentRoomId && c.autoConnect !== false,
      );
    if (!dest || !door)
      throw new Error("Esse caminho não está conectado a esta sala");
    await assertAccess(tx, m.campaignId, m.userId, door.access, accessCode);
    const interaction = await firstEntryScene(
      tx,
      m.campaignId,
      s.currentMapId,
      dest,
      m.userId,
    );
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentRoomId"=${roomId},"activeInteraction"=${interaction ? JSON.stringify(interaction) : null}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    return dest.name;
  });
  revalidatePath("/mapas");
  return moved;
}

/** Abre uma escolha de destino para o grupo, limitada às salas do mapa ativo. */
export async function startExplorationRoomChoice() {
  const m = await activeMembership("MASTER");
  await prisma.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Array<{
        currentMapId: string | null;
        currentRoomId: string | null;
        activeInteraction: unknown;
      }>
    >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!state?.currentMapId || !state.currentRoomId)
      throw new Error(
        "Ative um mapa e coloque o grupo em uma sala antes de pedir uma escolha",
      );
    const [map] = await tx.$queryRaw<
      Array<{
        name: string;
        rooms: unknown;
        floors: unknown;
        isPublished: boolean;
        isEditing: boolean;
      }>
    >`SELECT "name","rooms","floors","isPublished","isEditing" FROM "ExplorationMap" WHERE "id"=${state.currentMapId} AND "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!map?.isPublished || map.isEditing)
      throw new Error("O mapa precisa estar publicado e fora de edição");
    if (state.activeInteraction)
      throw new Error(
        "Encerre a interação atual antes de abrir a escolha de sala",
      );
    const rooms = map.rooms as MapRoom[];
    const currentRoom = rooms.find((room) => room.id === state.currentRoomId);
    if (!currentRoom) throw new Error("A sala ativa não pertence mais ao mapa");
    const targets = currentRoom.roomChoiceTargets ?? [];
    const floors = (map.floors ?? []) as MapFloor[];
    const options = rooms
      .filter((room) => room.id !== currentRoom.id && targets.includes(room.id))
      .map((room) => {
        const floorName = floors.find(
          (floor) => floor.id === (room.floorId ?? "ground"),
        )?.name;
        return {
          id: room.id,
          label: floorName ? `${room.name} · ${floorName}` : room.name,
          targetRoomId: room.id,
        };
      });
    if (!options.length)
      throw new Error("Este mapa não possui outras salas para escolher");
    const interaction = {
      id: randomUUID(),
      mapId: state.currentMapId,
      roomId: state.currentRoomId,
      objectId: "room-choice",
      title: "Escolham o próximo destino",
      type: "room-choice",
      description:
        "O Mestre abriu uma escolha de destino. O grupo pode selecionar uma sala deste mapa.",
      options,
    };
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=${JSON.stringify(interaction)}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
  });
  revalidatePath("/mapas");
}

export async function cancelExplorationRoomChoice() {
  const m = await activeMembership("MASTER");
  const n =
    await prisma.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=NULL,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId} AND "activeInteraction"->>'type'='room-choice'`;
  if (!n) throw new Error("Não há uma escolha de sala ativa");
  revalidatePath("/mapas");
}

export async function chooseExplorationRoom(
  mapId: string,
  choiceId: string,
  targetRoomId: string,
) {
  const m = await activeMembership("PLAYER");
  await prisma.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Array<{
        currentMapId: string | null;
        currentRoomId: string | null;
        activeInteraction: unknown;
      }>
    >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    const interaction = state?.activeInteraction as {
      id: string;
      mapId: string;
      roomId: string;
      type: string;
      options: Array<{ id: string; label: string; targetRoomId: string }>;
    } | null;
    if (
      !interaction ||
      interaction.type !== "room-choice" ||
      interaction.id !== choiceId ||
      interaction.mapId !== mapId ||
      state?.currentMapId !== mapId ||
      state.currentRoomId !== interaction.roomId
    )
      throw new Error("Esta escolha de sala não está mais ativa");
    const option = interaction.options.find(
      (entry) => entry.targetRoomId === targetRoomId,
    );
    if (!option) throw new Error("Sala indisponível nesta escolha");
    const [map] = await tx.$queryRaw<
      Array<{ rooms: unknown; isPublished: boolean; isEditing: boolean }>
    >`SELECT "rooms","isPublished","isEditing" FROM "ExplorationMap" WHERE "id"=${mapId} AND "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!map?.isPublished || map.isEditing)
      throw new Error("O mapa está temporariamente fechado para edição");
    const dest = (map.rooms as MapRoom[]).find(
      (room) => room.id === targetRoomId,
    );
    if (!dest)
      throw new Error("A sala escolhida não pertence mais a este mapa");
    const scene = await firstEntryScene(
      tx,
      m.campaignId,
      mapId,
      dest,
      m.userId,
    );
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentRoomId"=${dest.id},"activeInteraction"=${scene ? JSON.stringify(scene) : null}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
  });
  revalidatePath("/mapas");
}

export async function discoverExplorationObject(
  mapId: string,
  roomId: string,
  objectId: string,
  characterId?: string,
  replaceItemId?: string,
  accessCode?: string,
) {
  const m = await activeMembership();
  const found = await prisma.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<
      Array<{ currentMapId: string | null; currentRoomId: string | null }>
    >`SELECT "currentMapId","currentRoomId" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (
      m.role !== "MASTER" &&
      (!s || s.currentMapId !== mapId || s.currentRoomId !== roomId)
    )
      throw new Error("O grupo já está explorando outra sala");
    const [map] = await tx.$queryRaw<
      Array<{ rooms: unknown; isEditing: boolean; isPublished: boolean }>
    >`SELECT "rooms","isEditing","isPublished" FROM "ExplorationMap" WHERE "id"=${mapId} AND "campaignId"=${m.campaignId} FOR UPDATE`;
    if (!map || (m.role !== "MASTER" && (!map.isPublished || map.isEditing)))
      throw new Error("A exploração está pausada para edição");
    const object = (map.rooms as MapRoom[])
      .find((r) => r.id === roomId)
      ?.objects.find((o) => o.id === objectId);
    if (!object) throw new Error("Elemento não encontrado");

    const once = isOnce(object);
    const base = {
      title: object.title,
      type: object.type,
      description: object.description ?? "",
      image: object.image ?? "",
      speakerImage: object.speakerImage ?? "",
      options: object.options ?? [],
    };
    // A visão do Mestre é apenas uma prévia, inclusive para portais e itens.
    if (m.role === "MASTER")
      return { ...base, targetMapId: null, preview: true as const };
    if (object.type === "portal" && object.portalState === "inactive")
      throw new Error("Este portal está inativo");
    if (object.type === "portal" && object.portalState === "blocked")
      throw new Error("Este portal está bloqueado");
    if (once) {
      const done = await tx.$queryRaw<
        Array<{ ok: number }>
      >`SELECT 1 AS "ok" FROM "ExplorationDiscovery" WHERE "campaignId"=${m.campaignId} AND "mapId"=${mapId} AND "objectId"=${objectId}`;
      if (done.length) throw new Error("Outro jogador já encontrou isso");
    }

    let nextMapId: string | null = null;
    let itemName: string | undefined;
    let foundItemInstanceId: string | null = null;
    if (object.type === "item") {
      if (!object.inventoryItemId)
        throw new Error("Item sem vínculo com o inventário");
      if (!characterId)
        throw new Error("Escolha um personagem para receber o item");
      const character = await tx.character.findFirst({
        where: {
          id: characterId,
          campaignId: m.campaignId,
          playerId: m.userId,
        },
        include: { race: true },
      });
      if (!character) throw new Error("Personagem inválido para esta campanha");
      const item = await tx.catalogItem.findFirst({
        where: {
          id: object.inventoryItemId,
          campaignId: m.campaignId,
          isLocked: false,
          isDraft: false,
        },
      });
      if (!item)
        throw new Error(
          "Este item não está mais disponível no catálogo da campanha",
        );
      itemName = item.name;

      const owned = await tx.inventoryItem.findMany({
        where: { campaignId: m.campaignId, ownerId: character.id },
        select: { id: true, catalogItem: { select: { name: true } } },
      });
      const capacity = calcInventoryCapacity(character);
      if (owned.length >= capacity) {
        // Nada é consumido: o cliente pede a troca e chama de novo com replaceItemId.
        if (!replaceItemId)
          return {
            ...base,
            targetMapId: null,
            needsReplacement: true as const,
            capacity,
            used: owned.length,
            replaceItems: owned.map((entry) => ({ id: entry.id, name: entry.catalogItem?.name ?? "Item" })),
          };
        if (!owned.some((i) => i.id === replaceItemId))
          throw new Error(
            "Escolha um item que esteja no inventário desse personagem",
          );
        await tx.inventoryItem.update({
          where: { id: replaceItemId },
          data: { ownerId: null },
        }); // volta ao Mestre, sem aprovação
      } else if (replaceItemId)
        throw new Error(
          "O personagem ainda tem espaço; tente encontrar o item novamente",
        );
      const instance = await tx.inventoryItem.create({
        data: {
          catalogItemId: item.id,
          name: item.name,
          slug: `${item.slug}-${randomUUID().slice(0, 8)}`,
          category: item.category,
          rarity: item.rarity,
          quantity: 1,
          image: item.image,
          worldSlug: item.worldSlug,
          isLocked: false,
          isDraft: item.isDraft,
          campaignId: m.campaignId,
          ownerId: character.id,
          forgedBy: item.forgedBy,
          effect: item.effect,
          equipmentType: item.equipmentType,
          equipmentSubtype: item.equipmentSubtype,
          equipmentEffects: item.equipmentEffects ?? undefined,
          equipmentDurability: item.equipmentMaxDurability,
          equipmentMaxDurability: item.equipmentMaxDurability,
          origin: item.origin,
          consumableType: item.consumableType,
          author: item.author,
          coverType: item.coverType,
          coverColor: item.coverColor,
          coverImage: item.coverImage,
          pageColor: item.pageColor,
          pageTexture: item.pageTexture,
          pageHeader: item.pageHeader,
          pageFooter: item.pageFooter,
        },
        select: { id: true },
      });
      foundItemInstanceId = instance.id;
      await createCampaignEvent(tx, {
        campaignId: m.campaignId, actorUserId: m.userId, targetCharacterId: character.id,
        type: 'MAP_ITEM_COLLECTED', summary: `${character.name} encontrou ${itemName} durante a exploração.`,
      });
    }

    if (object.type === "portal" && object.targetMapId && object.targetRoomId) {
      await assertAccess(tx, m.campaignId, m.userId, object.access, accessCode);
      const [target] = await tx.$queryRaw<
        Array<{ isPublished: boolean; isEditing: boolean; rooms: unknown }>
      >`SELECT "isPublished","isEditing","rooms" FROM "ExplorationMap" WHERE "id"=${object.targetMapId} AND "campaignId"=${m.campaignId} LIMIT 1`;
      if (
        !target?.isPublished ||
        target.isEditing ||
        !(target.rooms as MapRoom[]).some((r) => r.id === object.targetRoomId)
      )
        throw new Error("Portal indisponível");
      const targetRoom = (target.rooms as MapRoom[]).find(
        (r) => r.id === object.targetRoomId,
      )!;
      const interaction = await firstEntryScene(
        tx,
        m.campaignId,
        object.targetMapId,
        targetRoom,
        m.userId,
      );
      await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "currentMapId"=${object.targetMapId},"currentRoomId"=${object.targetRoomId},"activeInteraction"=${interaction ? JSON.stringify(interaction) : null}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
      nextMapId = object.targetMapId;
    }

    if (object.type === "scene")
      throw new Error(
        "A cena da sala aparece automaticamente na primeira entrada",
      );
    if (object.type === "character") {
      const interaction = {
        id: objectId,
        mapId,
        roomId,
        objectId,
        title: object.title,
        type: object.type,
        image: object.image ?? null,
        speakerImage: object.speakerImage ?? null,
        description: object.description ?? "",
        options: object.options ?? [],
        choiceText: "",
      };
      await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=${JSON.stringify(interaction)}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    }

    if (once) {
      const n =
        await tx.$executeRaw`INSERT INTO "ExplorationDiscovery" ("campaignId","mapId","objectId","type","title","inventoryItemId","itemName","foundByUserId","characterId") VALUES (${m.campaignId},${mapId},${objectId},${object.type},${object.title},${foundItemInstanceId},${itemName ?? null},${m.userId},${characterId ?? null}) ON CONFLICT DO NOTHING`;
      if (!n) throw new Error("Outro jogador já encontrou isso"); // desfaz a transação inteira
    }
    return { ...base, targetMapId: nextMapId, itemName };
  });
  revalidatePath("/mapas");
  return found;
}

/** Atualiza a fala compartilhada e aplica afinidade conquistada pela escolha. */
export async function chooseExplorationSceneOption(
  mapId: string,
  roomId: string,
  objectId: string,
  optionId: string,
) {
  const m = await activeMembership();
  if (m.role === "MASTER")
    throw new Error("A prévia do Mestre não altera a exploração");
  await prisma.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Array<{
        currentMapId: string;
        currentRoomId: string;
        activeInteraction: unknown;
      }>
    >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    if (state?.currentMapId !== mapId || state.currentRoomId !== roomId)
      throw new Error("O grupo já mudou de sala");
    const interaction = state.activeInteraction as {
      mapId: string;
      roomId: string;
      objectId: string;
      type?: string;
      options?: MapRoom["objects"][number]["options"];
      chosenOptionId?: string;
    } | null;
    if (
      !interaction ||
      interaction.type !== "character" ||
      interaction.mapId !== mapId ||
      interaction.roomId !== roomId ||
      interaction.objectId !== objectId
    )
      throw new Error("Esta conversa não está mais ativa");
    if (interaction.chosenOptionId)
      throw new Error("O grupo já fez uma escolha nesta conversa");
    const option = interaction.options?.find((o) => o.id === optionId);
    if (!option) throw new Error("Opção indisponível");
    if (
      option.affinityCharacterId &&
      !(await tx.character.count({
        where: { id: option.affinityCharacterId, campaignId: m.campaignId },
      }))
    )
      throw new Error("Personagem de afinidade inválido");
    const choiceText = option.resultText || `O grupo escolheu: ${option.label}`;
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"="activeInteraction" || ${JSON.stringify({ choiceText, chosenOptionId: optionId })}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    if (option.affinityCharacterId && option.affinityDelta) {
      if (
        !Number.isInteger(option.affinityDelta) ||
        Math.abs(option.affinityDelta) > 3
      )
        throw new Error("A mudança de Favor deve ser de 1 a 3 pontos");
      const characters = await tx.character.findMany({
        where: { campaignId: m.campaignId, playerId: m.userId },
        select: { id: true },
      });
      for (const character of characters) {
        const [relation] = await tx.$queryRaw<
          Array<{ value: number; sessionChange: number }>
        >`SELECT "value","sessionChange" FROM "CharacterAffinity" WHERE "campaignId"=${m.campaignId} AND "sourceCharacterId"=${option.affinityCharacterId} AND "targetCharacterId"=${character.id} FOR UPDATE`;
        const sessionChange = Math.max(
          -3,
          Math.min(3, (relation?.sessionChange ?? 0) + option.affinityDelta),
        );
        const appliedDelta = sessionChange - (relation?.sessionChange ?? 0);
        if (!appliedDelta) continue;
        if (relation)
          await tx.$executeRaw`UPDATE "CharacterAffinity" SET "value"=GREATEST(-9,LEAST(9,"value"+${appliedDelta})),"sessionChange"=${sessionChange} WHERE "campaignId"=${m.campaignId} AND "sourceCharacterId"=${option.affinityCharacterId} AND "targetCharacterId"=${character.id}`;
        else
          await tx.$executeRaw`INSERT INTO "CharacterAffinity" ("campaignId","sourceCharacterId","targetCharacterId","value","sessionChange") VALUES (${m.campaignId},${option.affinityCharacterId},${character.id},GREATEST(-9,LEAST(9,${appliedDelta})),${sessionChange}) ON CONFLICT ("campaignId","sourceCharacterId","targetCharacterId") DO NOTHING`;
      }
    }
  });
  revalidatePath("/mapas");
  revalidatePath("/personagens");
}

/** O Mestre inicia uma aula configurada na sala atual; a sessão é compartilhada com os jogadores. */
export async function startMapClassSession(mapId: string, roomId: string) {
  const m = await activeMembership("MASTER");
  await prisma.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Array<{
        currentMapId: string | null;
        currentRoomId: string | null;
        activeInteraction: unknown;
      }>
    >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    const [map] = await tx.$queryRaw<
      Array<{ rooms: unknown; isEditing: boolean; isPublished: boolean }>
    >`SELECT "rooms","isEditing","isPublished" FROM "ExplorationMap" WHERE "id"=${mapId} AND "campaignId"=${m.campaignId} LIMIT 1`;
    if (
      !map?.isPublished ||
      map.isEditing ||
      state?.currentMapId !== mapId ||
      state.currentRoomId !== roomId
    )
      throw new Error(
        "O grupo precisa estar nesta sala e o mapa deve estar liberado",
      );
    if (state.activeInteraction)
      throw new Error("Encerre a interação atual antes de iniciar a aula");
    const room = (map.rooms as MapRoom[]).find((entry) => entry.id === roomId);
    const lesson = room?.class;
    if (
      !lesson?.teacherCharacterId ||
      !lesson.correctOptionId ||
      lesson.options.length < 2
    )
      throw new Error("Configure a aula nesta sala antes de iniciá-la");
    const teacher = await tx.character.findFirst({
      where: { id: lesson.teacherCharacterId, campaignId: m.campaignId },
      select: { name: true, image: true, portraitImage: true },
    });
    if (!teacher)
      throw new Error("O professor configurado não pertence à campanha");
    const interaction = {
      id: randomUUID(),
      sessionId: randomUUID(),
      mapId,
      roomId,
      objectId: `class:${roomId}`,
      title: `Aula — ${room?.name ?? "Sala"}`,
      type: "class",
      image: lesson.image ?? null,
      speakerImage: teacher.portraitImage ?? teacher.image,
      description: lesson.prompt,
      ritualSymbol: lesson.ritualSymbol ?? "",
      teacherCharacterId: lesson.teacherCharacterId,
      teacherName: teacher.name,
      favorReward: lesson.favorReward ?? 1,
      correctOptionId: lesson.correctOptionId,
      options: lesson.options,
      answers: {},
    };
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=${JSON.stringify(interaction)}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
  });
  revalidatePath("/mapas");
}

/** Cada personagem responde uma vez por sessão; acertos concedem Favor ao professor configurado. */
export async function answerMapClass(characterId: string, optionId: string) {
  const m = await activeMembership("PLAYER");
  const result = await prisma.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Array<{
        currentMapId: string | null;
        currentRoomId: string | null;
        activeInteraction: unknown;
      }>
    >`SELECT "currentMapId","currentRoomId","activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} FOR UPDATE`;
    const lesson = state?.activeInteraction as {
      mapId: string;
      roomId: string;
      type: string;
      correctOptionId: string;
      teacherCharacterId: string;
      favorReward: number;
      options: Array<{ id: string; label: string }>;
      answers: Record<
        string,
        { correct: boolean; selectedOptionId: string; gainedFavor?: boolean }
      >;
    } | null;
    if (
      !lesson ||
      lesson.type !== "class" ||
      lesson.mapId !== state?.currentMapId ||
      lesson.roomId !== state?.currentRoomId
    )
      throw new Error("Não há aula ativa nesta sala");
    const character = await tx.character.findFirst({
      where: { id: characterId, campaignId: m.campaignId, playerId: m.userId },
      select: { id: true },
    });
    if (!character) throw new Error("Escolha um personagem seu para responder");
    if (!lesson.options.some((option) => option.id === optionId))
      throw new Error("Resposta inválida");
    const answers = lesson.answers ?? {};
    if (answers[characterId])
      throw new Error("Este personagem já respondeu à aula");
    const correct = optionId === lesson.correctOptionId;
    let gainedFavor = false;
    if (correct) {
      const [relation] = await tx.$queryRaw<
        Array<{ value: number; sessionChange: number }>
      >`SELECT "value","sessionChange" FROM "CharacterAffinity" WHERE "campaignId"=${m.campaignId} AND "sourceCharacterId"=${lesson.teacherCharacterId} AND "targetCharacterId"=${characterId} FOR UPDATE`;
      const sessionChange = Math.max(
        -3,
        Math.min(3, (relation?.sessionChange ?? 0) + lesson.favorReward),
      );
      const delta = sessionChange - (relation?.sessionChange ?? 0);
      gainedFavor = delta > 0 && (relation?.value ?? 0) < 9;
      if (delta > 0) {
        if (relation)
          await tx.$executeRaw`UPDATE "CharacterAffinity" SET "value"=LEAST(9,"value"+${delta}),"sessionChange"=${sessionChange} WHERE "campaignId"=${m.campaignId} AND "sourceCharacterId"=${lesson.teacherCharacterId} AND "targetCharacterId"=${characterId}`;
        else
          await tx.$executeRaw`INSERT INTO "CharacterAffinity" ("campaignId","sourceCharacterId","targetCharacterId","value","sessionChange") VALUES (${m.campaignId},${lesson.teacherCharacterId},${characterId},${delta},${delta}) ON CONFLICT ("campaignId","sourceCharacterId","targetCharacterId") DO NOTHING`;
      }
    }
    answers[characterId] = { correct, selectedOptionId: optionId, gainedFavor };
    const updated = { ...lesson, answers };
    await tx.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=${JSON.stringify(updated)}::jsonb,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId}`;
    return { correct, gainedFavor };
  });
  revalidatePath("/mapas");
  revalidatePath("/personagens");
  return result;
}

export async function endMapClassSession(mapId: string, roomId: string) {
  const m = await activeMembership("MASTER");
  const [state] = await prisma.$queryRaw<
    Array<{ activeInteraction: unknown }>
  >`SELECT "activeInteraction" FROM "CampaignExplorationState" WHERE "campaignId"=${m.campaignId} AND "currentMapId"=${mapId} AND "currentRoomId"=${roomId} LIMIT 1`;
  const active = state?.activeInteraction as {
    type?: string;
    objectId?: string;
  } | null;
  if (active?.type !== "class" || active.objectId !== `class:${roomId}`)
    throw new Error("Não há aula ativa nesta sala");
  await prisma.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=NULL,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId} AND "currentMapId"=${mapId} AND "currentRoomId"=${roomId} AND "activeInteraction"->>'type'='class'`;
  revalidatePath("/mapas");
}

/** O Mestre abre uma nova sessão e zera o limite de mudança de Favor. */
export async function resetFavorSession() {
  const m = await activeMembership("MASTER");
  await prisma.$executeRaw`UPDATE "CharacterAffinity" SET "sessionChange"=0 WHERE "campaignId"=${m.campaignId}`;
  revalidatePath("/personagens");
}

export async function closeExplorationInteraction(
  mapId: string,
  roomId: string,
  objectId: string,
) {
  const m = await activeMembership();
  if (m.role === "MASTER") return;
  await prisma.$executeRaw`UPDATE "CampaignExplorationState" SET "activeInteraction"=NULL,"updatedAt"=NOW() WHERE "campaignId"=${m.campaignId} AND "currentMapId"=${mapId} AND "currentRoomId"=${roomId} AND "activeInteraction"->>'objectId'=${objectId}`;
  revalidatePath("/mapas");
}
