"use client";

import { useCallback, useState } from "react";
import { getExplorationPresence } from "@/app/actions/exploration/presence";
import { useVisiblePolling } from "@/lib/hooks/useVisiblePolling";

type ExplorationPresence = Awaited<ReturnType<typeof getExplorationPresence>>;

export function useMapEditorPresence(mapId: string) {
  const [presence, setPresence] = useState<ExplorationPresence>([]);

  const refreshPresence = useCallback(async () => {
    try {
      setPresence(await getExplorationPresence(mapId));
    } catch {
      setPresence([]);
    }
  }, [mapId]);

  useVisiblePolling(refreshPresence, 8000);

  return presence;
}
