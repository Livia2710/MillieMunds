-- Copia definições criadas pela versão publicada durante a janela de rollout.
-- Não apaga nem altera quantidade, proprietário ou durabilidade das instâncias.
INSERT INTO "CatalogItem" (
  "id", "name", "slug", "category", "rarity", "image", "worldSlug",
  "isLocked", "isDraft", "campaignId", "forgedBy", "effect",
  "equipmentType", "equipmentSubtype", "equipmentEffects",
  "equipmentMaxDurability", "origin", "consumableType", "author",
  "coverType", "coverColor", "coverImage", "pageColor", "pageTexture",
  "pageHeader", "pageFooter"
)
SELECT
  i."id", i."name", i."slug", i."category", i."rarity", i."image", i."worldSlug",
  i."isLocked", i."isDraft", i."campaignId", i."forgedBy", i."effect",
  i."equipmentType", i."equipmentSubtype", i."equipmentEffects",
  i."equipmentMaxDurability", i."origin", i."consumableType", i."author",
  i."coverType", i."coverColor", i."coverImage", i."pageColor", i."pageTexture",
  i."pageHeader", i."pageFooter"
FROM "InventoryItem" i
LEFT JOIN "CatalogItem" c ON c."id" = i."id"
WHERE c."id" IS NULL;

UPDATE "InventoryItem" i
SET "catalogItemId" = c."id"
FROM "CatalogItem" c
WHERE i."catalogItemId" IS NULL
  AND c."id" = i."id"
  AND c."campaignId" = i."campaignId";

UPDATE "ItemChapter" ch
SET "catalogItemId" = i."catalogItemId"
FROM "InventoryItem" i
WHERE ch."catalogItemId" IS NULL
  AND ch."itemId" = i."id"
  AND i."catalogItemId" IS NOT NULL;
