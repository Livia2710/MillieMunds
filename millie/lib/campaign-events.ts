import type { Prisma } from "@/lib/generated/prisma";
import type { NotificationPreferences } from "@/lib/types/settings";

type Tx = Prisma.TransactionClient;

export type CampaignEventNotice = {
  userId: string;
  preference: keyof NotificationPreferences;
  type: string;
  title: string;
  message: string;
  href: string;
  inInbox?: boolean;
};

export async function createCampaignEvent(
  tx: Tx,
  input: {
    campaignId: string;
    actorUserId?: string | null;
    targetCharacterId?: string | null;
    type: string;
    summary: string;
    notices?: CampaignEventNotice[];
  },
) {
  const event = await tx.campaignEvent.create({
    data: {
      campaignId: input.campaignId,
      actorUserId: input.actorUserId ?? null,
      targetCharacterId: input.targetCharacterId ?? null,
      type: input.type,
      summary: input.summary,
    },
  });

  const notices = input.notices ?? [];
  if (notices.length === 0) return event;

  const byRecipient = new Map<string, CampaignEventNotice>();
  for (const notice of notices) {
    if (byRecipient.has(notice.userId)) {
      throw new Error("Um evento não pode gerar avisos duplicados para a mesma pessoa");
    }
    byRecipient.set(notice.userId, notice);
  }

  const users = await tx.user.findMany({
    where: { id: { in: [...byRecipient.keys()] } },
    select: { id: true, notifications: true },
  });
  const preferencesByUser = new Map(users.map((user) => [user.id, user.notifications]));

  await tx.notification.createMany({
    data: notices.flatMap((notice) => {
      const saved = preferencesByUser.get(notice.userId);
      const preferences =
        saved && typeof saved === "object" && !Array.isArray(saved)
          ? (saved as Partial<NotificationPreferences>)
          : {};
      if (preferences[notice.preference] === false) return [];
      return [{
        userId: notice.userId,
        campaignEventId: event.id,
        inInbox: notice.inInbox ?? true,
        type: notice.type,
        title: notice.title,
        message: notice.message,
        href: notice.href,
      }];
    }),
    skipDuplicates: true,
  });

  return event;
}
