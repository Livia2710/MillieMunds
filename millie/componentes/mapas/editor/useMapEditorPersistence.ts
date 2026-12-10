"use client";

import { useState } from "react";
import {
  beginExplorationMapEdit,
  finishExplorationMap,
  saveExplorationMap,
} from "@/app/actions/exploration/maps";
import type { MapFloor, MapRoom } from "@/lib/types/exploration";
import { useToast } from "@/componentes/ui/ToastProvider";

export function useMapEditorPersistence(
  mapId: string,
  name: string,
  rooms: MapRoom[],
  floors: MapFloor[],
  setEditing: (editing: boolean) => void,
  setPreview: (preview: boolean) => void,
  setError: (message: string) => void,
) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  async function save(publish = false) {
    setSaving(true);
    setError("");
    try {
      await saveExplorationMap(mapId, name, rooms, floors);
      if (publish) {
        await finishExplorationMap(mapId);
        setEditing(false);
        toast.success("Mapa salvo e publicado!");
      } else toast.success("Alterações salvas com sucesso!");
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Não foi possível salvar";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function reopen() {
    setSaving(true);
    try {
      await beginExplorationMapEdit(mapId);
      setEditing(true);
      setPreview(false);
      toast.success("Edição do mapa iniciada.");
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Não foi possível editar";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return { saving, save, reopen };
}
