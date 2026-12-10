CREATE TABLE "CampaignEvent" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "targetCharacterId" TEXT,
    "type" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignEvent_campaignId_fkey"
      FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CampaignEvent_actorUserId_fkey"
      FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CampaignEvent_targetCharacterId_fkey"
      FOREIGN KEY ("targetCharacterId") REFERENCES "Character"("id")
      ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "CampaignEvent_campaignId_createdAt_id_idx"
  ON "CampaignEvent"("campaignId", "createdAt" DESC, "id" DESC);

CREATE INDEX "CampaignEvent_campaignId_targetCharacterId_createdAt_idx"
  ON "CampaignEvent"("campaignId", "targetCharacterId", "createdAt" DESC);

ALTER TABLE "Notification"
  ADD COLUMN "campaignEventId" TEXT,
  ADD COLUMN "inInbox" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "toastSeenAt" TIMESTAMP(3);

UPDATE "Notification"
SET "toastSeenAt" = COALESCE("readAt", "createdAt")
WHERE "toastSeenAt" IS NULL;

ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_campaignEventId_fkey"
  FOREIGN KEY ("campaignEventId") REFERENCES "CampaignEvent"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Notification_campaignEventId_userId_key"
  ON "Notification"("campaignEventId", "userId");

CREATE INDEX "Notification_userId_toastSeenAt_createdAt_idx"
  ON "Notification"("userId", "toastSeenAt", "createdAt");
