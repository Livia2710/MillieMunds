"use client";

import type { Dispatch, SetStateAction } from "react";
import { answerMapClass, chooseExplorationSceneOption } from "@/app/actions/exploration/interactions";
import type { MapSceneOption } from "@/lib/types/exploration";
import type { FoundObject, Snapshot } from "../types";

type Options = {
  snapshot: Snapshot | null;
  scene: FoundObject | null;
  activeCharacter?: string;
  refresh: () => Promise<void>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setScene: Dispatch<SetStateAction<FoundObject | null>>;
};

export function useExplorationChoices({
  snapshot,
  scene,
  activeCharacter,
  refresh,
  setBusy,
  setError,
  setScene,
}: Options) {
  async function choose(option: MapSceneOption) {
    if (!snapshot?.map || !snapshot.room || !scene) return;
    if (snapshot.masterPreview) {
      setScene((current) =>
        current
          ? {
              ...current,
              choiceText:
                option.resultText || `O grupo escolheu: ${option.label}`,
              chosenOptionId: option.id,
            }
          : current,
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await chooseExplorationSceneOption(
        snapshot.map.id,
        snapshot.room.id,
        scene.id,
        option.id,
      );
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível registrar a escolha",
      );
    } finally {
      setBusy(false);
    }
  }

  async function answerClass(optionId: string) {
    if (!scene || !activeCharacter || snapshot?.masterPreview) return;
    setBusy(true);
    setError("");
    try {
      await answerMapClass(activeCharacter, optionId);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível registrar a resposta",
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return { choose, answerClass };
}
