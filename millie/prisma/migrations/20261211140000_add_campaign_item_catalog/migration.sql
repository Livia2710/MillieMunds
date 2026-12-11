-- Expansão compatível: a versão publicada ainda grava InventoryItem e ItemChapter.
-- catalogItemId permanece nullable até o código novo estar implantado.
CREATE TABLE "CatalogItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "rarity" TEXT NOT NULL,
    "price" INTEGER NOT NULL DEFAULT 0,
    "image" TEXT,
    "worldSlug" TEXT,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "isDraft" BOOLEAN NOT NULL DEFAULT false,
    "campaignId" TEXT NOT NULL,
    "forgedBy" TEXT,
    "effect" TEXT,
    "equipmentType" TEXT,
    "equipmentSubtype" TEXT,
    "equipmentEffects" JSONB,
    "equipmentMaxDurability" INTEGER,
    "origin" TEXT,
    "consumableType" TEXT,
    "author" TEXT,
    "coverType" TEXT,
    "coverColor" TEXT,
    "coverImage" TEXT,
    "pageColor" TEXT NOT NULL DEFAULT '#f7f3e9',
    "pageTexture" BOOLEAN NOT NULL DEFAULT true,
    "pageHeader" TEXT NOT NULL DEFAULT '',
    "pageFooter" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "CatalogItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CatalogItem_campaignId_fkey"
      FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id")
      ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CatalogItem_slug_campaignId_key"
  ON "CatalogItem"("slug", "campaignId");
CREATE UNIQUE INDEX "CatalogItem_id_campaignId_key"
  ON "CatalogItem"("id", "campaignId");
CREATE INDEX "CatalogItem_campaignId_idx"
  ON "CatalogItem"("campaignId");

-- Uma definição por registro antigo preserva diferenças existentes sem deduplicar.
-- IDs idênticos mantêm válidos os vínculos de mapas e descobertas já gravados.
INSERT INTO "CatalogItem" (
  "id", "name", "slug", "category", "rarity", "image", "worldSlug",
  "isLocked", "isDraft", "campaignId", "forgedBy", "effect",
  "equipmentType", "equipmentSubtype", "equipmentEffects",
  "equipmentMaxDurability", "origin", "consumableType", "author",
  "coverType", "coverColor", "coverImage", "pageColor", "pageTexture",
  "pageHeader", "pageFooter"
)
SELECT
  "id", "name", "slug", "category", "rarity", "image", "worldSlug",
  "isLocked", "isDraft", "campaignId", "forgedBy", "effect",
  "equipmentType", "equipmentSubtype", "equipmentEffects",
  "equipmentMaxDurability", "origin", "consumableType", "author",
  "coverType", "coverColor", "coverImage", "pageColor", "pageTexture",
  "pageHeader", "pageFooter"
FROM "InventoryItem";

ALTER TABLE "InventoryItem" ADD COLUMN "catalogItemId" TEXT;
UPDATE "InventoryItem" SET "catalogItemId" = "id";
ALTER TABLE "InventoryItem"
  ADD CONSTRAINT "InventoryItem_catalog_campaign_fkey"
  FOREIGN KEY ("catalogItemId", "campaignId")
  REFERENCES "CatalogItem"("id", "campaignId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "InventoryItem_catalogItemId_campaignId_idx"
  ON "InventoryItem"("catalogItemId", "campaignId");

-- Mantém a FK antiga usada pela versão publicada e adiciona o vínculo novo.
ALTER TABLE "ItemChapter" ADD COLUMN "catalogItemId" TEXT;
UPDATE "ItemChapter" SET "catalogItemId" = "itemId";
ALTER TABLE "ItemChapter"
  ADD CONSTRAINT "ItemChapter_catalogItemId_fkey"
  FOREIGN KEY ("catalogItemId") REFERENCES "CatalogItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ItemChapter_catalogItemId_idx"
  ON "ItemChapter"("catalogItemId");
