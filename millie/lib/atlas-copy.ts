import { randomUUID } from "node:crypto";
import type { Prisma } from "./generated/prisma";

type AtlasTransaction = Prisma.TransactionClient;

export type AtlasCopyMaps = {
  universes: Map<string, string>;
  worlds: Map<string, string>;
  races: Map<string, string>;
  skills: Map<string, string>;
  connections: Map<string, string>;
};

export async function copyAtlasUniverses(
  tx: AtlasTransaction,
  sourceUniverseIds: string[],
  campaignId: string,
): Promise<AtlasCopyMaps> {
  const ids = [...new Set(sourceUniverseIds)];
  const maps: AtlasCopyMaps = {
    universes: new Map(),
    worlds: new Map(),
    races: new Map(),
    skills: new Map(),
    connections: new Map(),
  };
  if (!ids.length) return maps;

  const sources = await tx.universe.findMany({
    where: { id: { in: ids } },
    orderBy: { name: "asc" },
    include: {
      worlds: { orderBy: { name: "asc" }, include: {
        races: { orderBy: { name: "asc" }, include: {
          skills: { orderBy: { name: "asc" } },
          evolutions: { orderBy: [{ path: "asc" }, { levelRequired: "asc" }] },
        } },
      } },
    },
  });
  if (sources.length !== ids.length) throw new Error("Um ou mais universos de origem não foram encontrados");

  const existing = await tx.universe.findMany({
    where: { campaignId, sourceUniverseId: { in: ids } },
    select: { id: true },
  });
  if (existing.length) throw new Error("Um universo desta origem já foi copiado para a campanha");

  const universeRows = [];
  const worldRows = [];
  const raceRows = [];
  const skillRows = [];
  const evolutionRows = [];

  for (const universe of sources) {
    const universeId = randomUUID();
    maps.universes.set(universe.id, universeId);
    universeRows.push({
      id: universeId,
      name: universe.name,
      description: universe.description,
      artworkUrl: universe.artworkUrl,
      artStyle: universe.artStyle,
      kind: universe.kind,
      visibility: universe.visibility,
      campaignId,
      sourceUniverseId: universe.id,
    });

    for (const world of universe.worlds) {
      const worldId = randomUUID();
      maps.worlds.set(world.id, worldId);
      worldRows.push({
        id: worldId,
        name: world.name,
        description: world.description,
        imageUrl: world.imageUrl,
        visibility: world.visibility,
        universeId,
      });

      for (const race of world.races) {
        const raceId = randomUUID();
        maps.races.set(race.id, raceId);
        const raceFields = Object.fromEntries(Object.entries(race).filter(([key]) => !["id", "universeWorldId", "skills", "evolutions"].includes(key)));
        raceRows.push({ ...raceFields, id: raceId, universeWorldId: worldId } as Prisma.RaceCreateManyInput);

        for (const skill of race.skills) {
          const skillId = randomUUID();
          maps.skills.set(skill.id, skillId);
          const skillFields = Object.fromEntries(Object.entries(skill).filter(([key]) => !["id", "raceId"].includes(key)));
          skillRows.push({ ...skillFields, id: skillId, raceId } as Prisma.RaceSkillCreateManyInput);
        }

        for (const evolution of race.evolutions) {
          const evolutionFields = Object.fromEntries(Object.entries(evolution).filter(([key]) => !["id", "fromRaceId"].includes(key)));
          evolutionRows.push({ ...evolutionFields, id: randomUUID(), fromRaceId: raceId } as Prisma.RaceEvolutionCreateManyInput);
        }
      }
    }
  }

  await tx.universe.createMany({ data: universeRows });
  if (worldRows.length) await tx.universeWorld.createMany({ data: worldRows });
  if (raceRows.length) await tx.race.createMany({ data: raceRows });
  if (skillRows.length) await tx.raceSkill.createMany({ data: skillRows });
  if (evolutionRows.length) await tx.raceEvolution.createMany({ data: evolutionRows });

  const campaignCopies = await tx.universe.findMany({
    where: { campaignId, sourceUniverseId: { not: null } },
    select: { id: true, sourceUniverseId: true },
  });
  const campaignMap = new Map(campaignCopies.map((copy) => [copy.sourceUniverseId!, copy.id]));
  for (const [sourceId, copyId] of maps.universes) campaignMap.set(sourceId, copyId);
  const connectionSourceIds = [...campaignMap.keys()];
  const sourceConnections = await tx.universeConnection.findMany({
    where: { fromUniverseId: { in: connectionSourceIds }, toUniverseId: { in: connectionSourceIds } },
  });
  const connectionRows = sourceConnections.flatMap((connection) => {
    const fromUniverseId = campaignMap.get(connection.fromUniverseId);
    const toUniverseId = campaignMap.get(connection.toUniverseId);
    if (!fromUniverseId || !toUniverseId) return [];
    const id = randomUUID();
    maps.connections.set(connection.id, id);
    return [{
      id,
      fromUniverseId,
      toUniverseId,
      relationType: connection.relationType,
      description: connection.description,
      visibility: connection.visibility,
    }];
  });
  if (connectionRows.length) await tx.universeConnection.createMany({ data: connectionRows, skipDuplicates: true });

  return maps;
}
