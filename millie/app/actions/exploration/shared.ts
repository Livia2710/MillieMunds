import { requireActiveMembership, requireUserId } from "@/lib/authorization";
import { Prisma } from "@/lib/generated/prisma";
import type { MapRoom } from "@/lib/types/exploration";

export type Tx = Prisma.TransactionClient;

export async function activeMembership(role?: "MASTER" | "PLAYER") {
  const userId = await requireUserId();
  return { ...(await requireActiveMembership(userId, role)), userId };
}

export async function firstEntryScene(
  tx: Tx,
  campaignId: string,
  mapId: string,
  room: MapRoom,
  userId: string,
) {
  for (const scene of room.objects.filter(
    (object) => object.type === "scene",
  )) {
    const inserted =
      await tx.$executeRaw`INSERT INTO "ExplorationDiscovery" ("campaignId","mapId","objectId","type","title","foundByUserId") VALUES (${campaignId},${mapId},${scene.id},'scene',${scene.title},${userId}) ON CONFLICT DO NOTHING`;
    if (inserted)
      return {
        id: scene.id,
        mapId,
        roomId: room.id,
        objectId: scene.id,
        title: scene.title,
        type: "scene",
        image: scene.image ?? null,
        speakerImage: scene.speakerImage ?? null,
        description: scene.description ?? "",
        options: [],
        choiceText: "",
      };
  }
  return null;
}
