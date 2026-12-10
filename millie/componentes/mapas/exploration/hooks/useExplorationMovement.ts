"use client";

import type { Dispatch, SetStateAction } from "react";
import type { useMapDialog } from "@/componentes/mapas/useMapDialog";
import { chooseExplorationRoom, moveExplorationGroup } from "@/app/actions/exploration/interactions";
import type { PublicDoor } from "@/lib/types/exploration";
import type { FoundObject, RoomChoice, Snapshot } from "../types";

type Options = {
  snapshot: Snapshot | null;
  roomChoice: RoomChoice | null;
  mapDialog: Pick<ReturnType<typeof useMapDialog>, "confirm" | "prompt">;
  refresh: () => Promise<void>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setPreviewMapId: Dispatch<SetStateAction<string>>;
  setPreviewRoomId: Dispatch<SetStateAction<string>>;
  setRoomChoice: Dispatch<SetStateAction<RoomChoice | null>>;
  setScene: Dispatch<SetStateAction<FoundObject | null>>;
};

export function useExplorationMovement({
  snapshot,
  roomChoice,
  mapDialog,
  refresh,
  setBusy,
  setError,
  setPreviewMapId,
  setPreviewRoomId,
  setRoomChoice,
  setScene,
}: Options) {
  async function move(door: PublicDoor) {
    if (!snapshot?.room) return;
    if (snapshot.masterPreview) {
      setPreviewRoomId(door.roomId);
      setScene(null);
      return;
    }
    if (
      door.isStairs &&
      !(await mapDialog.confirm(
        "Mudar de andar",
        `Deseja ir para ${door.label}?`,
        "Continuar",
      ))
    )
      return;
    let code: string | undefined;
    if (door.needsCode) {
      const enteredCode = await mapDialog.prompt(
        "Código da passagem",
        "Digite o código para abrir a passagem:",
        "Código",
      );
      if (enteredCode === null) return;
      code = enteredCode;
    }
    setBusy(true);
    setError("");
    try {
      await moveExplorationGroup(snapshot.room.id, door.roomId, code);
      setScene(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível avançar");
    } finally {
      setBusy(false);
    }
  }

  async function selectRoom(targetRoomId: string) {
    if (!roomChoice || !snapshot?.map) return;
    if (snapshot.masterPreview) {
      setPreviewMapId(roomChoice.mapId);
      setPreviewRoomId(targetRoomId);
      setScene(null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await chooseExplorationRoom(
        roomChoice.mapId,
        roomChoice.id,
        targetRoomId,
      );
      setRoomChoice(null);
      setScene(null);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível escolher a sala",
      );
    } finally {
      setBusy(false);
    }
  }
  return { move, selectRoom };
}
