"use client";

import { useCallback, useEffect, type Dispatch, type SetStateAction } from "react";
import { getExplorationRoomChoice, getPlayerExplorationSnapshot } from "@/app/actions/exploration/queries";
import { heartbeatExplorationPresence } from "@/app/actions/exploration/presence";
import { useVisiblePolling } from "@/lib/hooks/useVisiblePolling";
import type { FoundObject, RoomChoice, Snapshot } from "../types";

type Options = {
  previewMapId: string;
  previewRoomId: string;
  snapshot: Snapshot | null;
  activeCharacter?: string;
  setSnapshot: Dispatch<SetStateAction<Snapshot | null>>;
  setRoomChoice: Dispatch<SetStateAction<RoomChoice | null>>;
  setPreviewMapId: Dispatch<SetStateAction<string>>;
  setPreviewRoomId: Dispatch<SetStateAction<string>>;
  setScene: Dispatch<SetStateAction<FoundObject | null>>;
  setError: Dispatch<SetStateAction<string>>;
};

export function useExplorationUpdates({
  previewMapId,
  previewRoomId,
  snapshot,
  activeCharacter,
  setSnapshot,
  setRoomChoice,
  setPreviewMapId,
  setPreviewRoomId,
  setScene,
  setError,
}: Options) {
  const refresh = useCallback(async () => {
    try {
      const [next, choice] = await Promise.all([
        getPlayerExplorationSnapshot(
          previewMapId || undefined,
          previewRoomId || undefined,
        ) as Promise<Snapshot>,
        getExplorationRoomChoice(),
      ]);
      setSnapshot(next);
      setRoomChoice(choice);
      if (next.masterPreview && choice && previewMapId !== choice.mapId) {
        setPreviewMapId(choice.mapId);
        setPreviewRoomId(choice.roomId);
      }
      if (next.masterPreview && !previewMapId && next.previewMaps[0]) {
        setPreviewMapId(next.previewMaps[0].id);
        setPreviewRoomId(next.previewMaps[0].rooms[0]?.id ?? "");
      }
      if (next.activeInteraction?.type === "room-choice") setScene(null);
      else if (next.activeInteraction) setScene(next.activeInteraction);
      else if (!next.masterPreview) setScene(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível carregar a exploração",
      );
    }
  }, [previewMapId, previewRoomId]);

  useVisiblePolling(refresh, 5000);

  useEffect(() => {
    const mapId = snapshot?.map?.id;
    const roomId = snapshot?.room?.id;
    if (!mapId || !roomId || snapshot?.masterPreview) return;
    const heartbeat = () => {
      if (document.visibilityState === "visible")
        void heartbeatExplorationPresence(mapId, roomId, activeCharacter).catch(
          () => {},
        );
    };
    heartbeat();
    const timer = setInterval(heartbeat, 15000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [
    snapshot?.map?.id,
    snapshot?.room?.id,
    snapshot?.masterPreview,
    activeCharacter,
  ]);

  return { refresh };
}
