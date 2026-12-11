"use client";

import { createContext, useCallback, useContext, useRef, useState, ReactNode,} from "react";
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation";
import { useVisiblePolling, type VisiblePollingReason } from "@/lib/hooks/useVisiblePolling";
import { createCampaign as actionCreateCampaign, joinCampaign as actionJoinCampaign, switchCampaign as actionSwitchCampaign, type CampaignAtlasSelection } from "@/app/actions/campaign";
import { getCampaignSyncSnapshot } from "@/app/actions/campaign-sync";
import { markNotificationRead } from "@/app/actions/notifications";
import { useToast } from "@/componentes/ui/ToastProvider";

export type UserCampaign = {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string;
  role: "MASTER" | "PLAYER";
  active: boolean;
  isCampaignActive: boolean;
  playerCount: number;
};

export type CampaignNotice = { id: string; type: string; title: string; message: string; href: string; createdAt: Date; readAt: Date | null };
export type CampaignLocation = { mapId: string; roomId: string; mapName: string; roomName: string | null; hasClass: boolean; classActive: boolean };
export type CampaignRoomChoice = { id: string; mapId: string; roomId: string; title: string; description: string; options: Array<{ id: string; label: string; targetRoomId: string }> };

type CampaignContextType = {
  campaigns: UserCampaign[];
  activeCampaign: UserCampaign | null;
  hasCampaign: boolean;
  isMaster: boolean;
  loading: boolean;
  activeMap: CampaignLocation | null;
  roomChoice: CampaignRoomChoice | null;
  notifications: CampaignNotice[];
  unreadCount: number;
  latestEventId: string | null;
  refreshCampaigns: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  createCampaign: (name: string, description: string, atlasSelection: CampaignAtlasSelection) => Promise<void>;
  joinCampaign: (code: string) => Promise<void>;
  switchCampaign: (id: string) => Promise<void>;
};

const CampaignContext = createContext<CampaignContextType | null>(null);

export function CampaignProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [campaigns, setCampaigns] = useState<UserCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeMap, setActiveMap] = useState<CampaignLocation | null>(null);
  const [roomChoice, setRoomChoice] = useState<CampaignRoomChoice | null>(null);
  const [notifications, setNotifications] = useState<CampaignNotice[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const latestEventId = useRef<string | null>(null);
  const [eventVersion, setEventVersion] = useState<string | null>(null);

  const fetchCampaigns = useCallback(async () => {
    const data = await getCampaignSyncSnapshot(false);
    setCampaigns((data?.campaigns.map((campaign) => ({ ...campaign, playerCount: campaign.active ? data.playerCount : 0 })) as UserCampaign[] | undefined) ?? []);
    setActiveMap((data?.activeMap as CampaignLocation | null | undefined) ?? null);
    setRoomChoice((data?.roomChoice as CampaignRoomChoice | null | undefined) ?? null);
    setNotifications((data?.notifications as CampaignNotice[] | undefined) ?? []);
    setUnreadCount(data?.unreadCount ?? 0);
    latestEventId.current = data?.latestEventId ?? null;
    setEventVersion(data?.latestEventId ?? null);
    setLoading(false);
  }, []);

  const poll = useCallback(async (reason: VisiblePollingReason) => {
    const data = await getCampaignSyncSnapshot(true);
    if (!data) { setLoading(false); return; }
    setCampaigns(data.campaigns.map((campaign) => ({ ...campaign, playerCount: campaign.active ? data.playerCount : 0 })) as UserCampaign[]);
    setActiveMap(data.activeMap as CampaignLocation | null);
    setRoomChoice(data.roomChoice as CampaignRoomChoice | null);
    setNotifications(data.notifications as CampaignNotice[]);
    setUnreadCount(data.unreadCount);
    if (latestEventId.current && data.latestEventId && latestEventId.current !== data.latestEventId) router.refresh();
    latestEventId.current = data.latestEventId;
    setEventVersion(data.latestEventId);
    if (data.toasts.length) {
      if (reason === 'initial' || reason === 'visible') toast.info(`Você tem ${data.toasts.length} ${data.toasts.length === 1 ? 'novidade' : 'novidades'} desde a última visita.`);
      else if (data.toasts.length > 3) toast.info(`Você tem ${data.toasts.length} novidades na campanha.`);
      else for (const notice of data.toasts) toast.info(notice.message || notice.title);
    }
    setLoading(false);
  }, [router, toast]);

  useVisiblePolling(poll, 10_000, status === "authenticated" && !!session?.user?.id);

  const markRead = useCallback(async (id: string) => {
    setNotifications(current => current.map(notice => notice.id === id && !notice.readAt ? { ...notice, readAt: new Date() } : notice));
    setUnreadCount(current => Math.max(0, current - (notifications.some(notice => notice.id === id && !notice.readAt) ? 1 : 0)));
    await markNotificationRead(id);
  }, [notifications]);

  const activeCampaign = campaigns.find((c) => c.active) ?? null;

  async function createCampaign(name: string, description: string, atlasSelection: CampaignAtlasSelection) {
    await actionCreateCampaign(name, description, atlasSelection);
    await fetchCampaigns();
  }

  async function joinCampaign(code: string) {
    await actionJoinCampaign(code);
    await fetchCampaigns();
  }

  async function switchCampaign(id: string) {
    await actionSwitchCampaign(id);
    await fetchCampaigns();
  }

  return (
    <CampaignContext.Provider
      value={{
        campaigns,
        activeCampaign,
        hasCampaign: !!activeCampaign,
        isMaster: activeCampaign?.role === "MASTER",
        loading,
        activeMap,
        roomChoice,
        notifications,
        unreadCount,
        latestEventId: eventVersion,
        refreshCampaigns: fetchCampaigns,
        markRead,
        createCampaign,
        joinCampaign,
        switchCampaign,
      }}
    >
      {children}
    </CampaignContext.Provider>
  );
}

export function useCampaign() {
  const ctx = useContext(CampaignContext);
  if (!ctx) throw new Error("useCampaign precisa estar dentro do CampaignProvider");
  return ctx;
}
