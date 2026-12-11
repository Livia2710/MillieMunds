import { PrismaClient } from "../lib/generated/prisma";
import { copyAtlasUniverses } from "../lib/atlas-copy";

const prisma = new PrismaClient();

async function main() {
  const templates = await prisma.universe.findMany({
    where: { campaignId: null },
    orderBy: { name: "asc" },
    select: { id: true },
  });
  const templateIds = templates.map((universe) => universe.id);
  const campaigns = await prisma.campaign.findMany({ select: { id: true } });

  for (const campaign of campaigns) {
    const result = await prisma.$transaction(async (tx) => {
      const existingCopies = await tx.universe.count({
        where: { campaignId: campaign.id, sourceUniverseId: { in: templateIds } },
      });
      if (existingCopies === templateIds.length) return { skipped: true, characters: 0, discoveries: 0 };
      if (existingCopies !== 0) throw new Error(`Backfill parcial encontrado na campanha ${campaign.id}; nenhuma alteração foi feita nesta transação`);

      const maps = await copyAtlasUniverses(tx, templateIds, campaign.id);
      const characters = await tx.character.findMany({
        where: { campaignId: campaign.id },
        select: { id: true, raceId: true, evolvedRaceId: true },
      });
      for (const character of characters) {
        const raceId = maps.races.get(character.raceId);
        const evolvedRaceId = character.evolvedRaceId ? maps.races.get(character.evolvedRaceId) : undefined;
        if (!raceId) throw new Error(`Raça base não copiada para o personagem ${character.id}`);
        if (character.evolvedRaceId && !evolvedRaceId) throw new Error(`Raça evoluída não copiada para o personagem ${character.id}`);
        await tx.character.update({
          where: { id: character.id },
          data: { raceId, ...(character.evolvedRaceId ? { evolvedRaceId } : {}) },
        });
      }

      const progress = await tx.characterRaceSkill.findMany({
        where: {
          character: { campaignId: campaign.id },
          raceSkillId: { in: [...maps.skills.keys()] },
        },
        select: { id: true, raceSkillId: true },
      });
      for (const entry of progress) {
        const raceSkillId = maps.skills.get(entry.raceSkillId);
        if (!raceSkillId) throw new Error(`Habilidade inata não copiada para o progresso ${entry.id}`);
        await tx.characterRaceSkill.update({ where: { id: entry.id }, data: { raceSkillId } });
      }

      const discoveries = await tx.atlasDiscovery.findMany({
        where: { campaignId: campaign.id },
        select: { id: true, entityType: true, entityId: true },
      });
      const mappingByType = {
        universe: maps.universes,
        world: maps.worlds,
        race: maps.races,
        skill: maps.skills,
        connection: maps.connections,
      } as const;
      for (const discovery of discoveries) {
        const mapping = mappingByType[discovery.entityType as keyof typeof mappingByType];
        const entityId = mapping?.get(discovery.entityId);
        if (!entityId) continue;
        await tx.atlasDiscovery.update({ where: { id: discovery.id }, data: { entityId } });
      }

      return { skipped: false, characters: characters.length, discoveries: discoveries.length };
    }, { maxWait: 10_000, timeout: 120_000 });
    console.log(JSON.stringify({ campaignId: campaign.id, ...result }));
  }
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
