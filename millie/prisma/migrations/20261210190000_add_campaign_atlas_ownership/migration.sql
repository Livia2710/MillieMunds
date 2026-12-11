-- Keep null campaignId rows as platform templates; campaign rows are independent copies.
ALTER TABLE "Campaign"
  ADD COLUMN "createdByUserId" TEXT;

UPDATE "Campaign"
SET "createdByUserId" = "masterId"
WHERE "createdByUserId" IS NULL;

CREATE INDEX "Campaign_createdByUserId_idx"
  ON "Campaign"("createdByUserId");

ALTER TABLE "Campaign"
  ADD CONSTRAINT "Campaign_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Universe"
  ADD COLUMN "campaignId" TEXT,
  ADD COLUMN "sourceUniverseId" TEXT;

DROP INDEX "Universe_name_key";

CREATE UNIQUE INDEX "Universe_campaignId_name_key"
  ON "Universe"("campaignId", "name");

CREATE UNIQUE INDEX "Universe_campaignId_sourceUniverseId_key"
  ON "Universe"("campaignId", "sourceUniverseId");

CREATE UNIQUE INDEX "Universe_template_name_key"
  ON "Universe"("name")
  WHERE "campaignId" IS NULL;

CREATE INDEX "Universe_campaignId_idx"
  ON "Universe"("campaignId");

ALTER TABLE "Universe"
  ADD CONSTRAINT "Universe_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Universe"
  ADD CONSTRAINT "Universe_sourceUniverseId_fkey"
  FOREIGN KEY ("sourceUniverseId") REFERENCES "Universe"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "UniverseWorld"
  DROP CONSTRAINT "UniverseWorld_universeId_fkey",
  ADD CONSTRAINT "UniverseWorld_universeId_fkey"
  FOREIGN KEY ("universeId") REFERENCES "Universe"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Race"
  DROP CONSTRAINT "Race_universeWorldId_fkey",
  ADD CONSTRAINT "Race_universeWorldId_fkey"
  FOREIGN KEY ("universeWorldId") REFERENCES "UniverseWorld"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RaceSkill"
  DROP CONSTRAINT "RaceSkill_raceId_fkey",
  ADD CONSTRAINT "RaceSkill_raceId_fkey"
  FOREIGN KEY ("raceId") REFERENCES "Race"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RaceEvolution"
  DROP CONSTRAINT "RaceEvolution_fromRaceId_fkey",
  ADD CONSTRAINT "RaceEvolution_fromRaceId_fkey"
  FOREIGN KEY ("fromRaceId") REFERENCES "Race"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
