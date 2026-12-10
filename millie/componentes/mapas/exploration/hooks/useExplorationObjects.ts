"use client";

import type { Dispatch, SetStateAction } from "react";
import type { useMapDialog } from "@/componentes/mapas/useMapDialog";
import { discoverExplorationObject } from "@/app/actions/exploration/interactions";
import type { PublicObject } from "@/lib/types/exploration";
import type { FoundObject, Replacement, Snapshot } from "../types";

type Options = {
  snapshot: Snapshot | null;
  activeCharacter?: string;
  mapDialog: Pick<ReturnType<typeof useMapDialog>, "confirm" | "prompt">;
  refresh: () => Promise<void>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setReplacement: Dispatch<SetStateAction<Replacement | null>>;
  setScene: Dispatch<SetStateAction<FoundObject | null>>;
};

export function useExplorationObjects({
  snapshot,
  activeCharacter,
  mapDialog,
  refresh,
  setBusy,
  setError,
  setReplacement,
  setScene,
}: Options) {
  async function interact(object: PublicObject, replaceItemId?: string) {
    if (!snapshot?.map || !snapshot.room) return;
    if (
      object.type === "portal" &&
      (object.portalState ?? "active") === "active" &&
      !(await mapDialog.confirm(
        "Atravessar portal",
        `Deseja atravessar o portal “${object.title}”?`,
        "Atravessar",
      ))
    )
      return;
    let accessCode: string | undefined;
    if (object.needsCode) {
      const enteredCode = await mapDialog.prompt(
        "Código de acesso",
        "Digite o código de acesso:",
        "Código",
      );
      if (enteredCode === null) return;
      accessCode = enteredCode;
    }
    setBusy(true);
    setError("");
    try {
      const found = await discoverExplorationObject(
        snapshot.map.id,
        snapshot.room.id,
        object.id,
        activeCharacter,
        replaceItemId,
        accessCode,
      );
      if ("needsReplacement" in found && found.needsReplacement) {
        setReplacement({
          object,
          items: found.replaceItems,
          capacity: found.capacity,
          used: found.used,
        });
        return;
      }
      setReplacement(null);
      if (snapshot.masterPreview) setScene({ ...object, ...found });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível interagir");
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return { interact };
}
