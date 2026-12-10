"use client";
/* eslint-disable @next/next/no-img-element */
/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useState } from "react";
import { Compass, LoaderCircle, Smartphone } from "lucide-react";
import { useMapDialog } from "@/componentes/mapas/useMapDialog";
import { closeExplorationInteraction } from "@/app/actions/exploration/interactions";
import { useExplorationChoices } from "@/componentes/mapas/exploration/hooks/useExplorationChoices";
import { useExplorationMovement } from "@/componentes/mapas/exploration/hooks/useExplorationMovement";
import { useExplorationObjects } from "@/componentes/mapas/exploration/hooks/useExplorationObjects";
import { useExplorationUpdates } from "@/componentes/mapas/exploration/hooks/useExplorationUpdates";
import { PreviewRoomNavigator } from "@/componentes/mapas/exploration/components/PreviewRoomNavigator";
import { RoomView } from "@/componentes/mapas/exploration/components/RoomView";
import type { FoundObject, Replacement, RoomChoice, Snapshot } from "@/componentes/mapas/exploration/types";

const FALLBACK_TEXT = "O grupo descobriu algo neste local.";

function paginateDialogue(text: string, limit = 210) {
  const pages: string[] = [];
  let remaining = text.trim();
  while (remaining.length > limit) {
    let split = remaining.lastIndexOf(" ", limit);
    if (split < limit * 0.55) split = remaining.indexOf(" ", limit);
    if (split < 0) split = limit;
    pages.push(remaining.slice(0, split).trim());
    remaining = remaining.slice(split).trim();
  }
  if (remaining || !pages.length) pages.push(remaining);
  return pages;
}

export default function PlayerExplore() {
  const mapDialog = useMapDialog();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [scene, setScene] = useState<FoundObject | null>(null);
  const [characterId, setCharacterId] = useState("");
  const [visibleChars, setVisibleChars] = useState(0);
  const [dialoguePage, setDialoguePage] = useState(0);
  const [replacement, setReplacement] = useState<Replacement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewMapId, setPreviewMapId] = useState("");
  const [previewRoomId, setPreviewRoomId] = useState("");
  const [imageRatio, setImageRatio] = useState(4 / 3);
  const [needsLandscape, setNeedsLandscape] = useState(false);
  const [canRequestLandscape, setCanRequestLandscape] = useState(false);
  const [roomChoice, setRoomChoice] = useState<RoomChoice | null>(null);
  const activeCharacter = characterId || snapshot?.characters[0]?.id;

  useEffect(() => {
    const query = window.matchMedia(
      "(max-width: 767px) and (orientation: portrait)",
    );
    const update = () => setNeedsLandscape(query.matches);
    const orientation = window.screen.orientation as unknown as
      { lock?: unknown } | undefined;
    setCanRequestLandscape(typeof orientation?.lock === "function");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  async function requestLandscape() {
    const orientation = window.screen.orientation as unknown as
      { lock?: (value: string) => Promise<void> } | undefined;
    try {
      await orientation?.lock?.("landscape");
    } catch {
      /* Alguns navegadores só aceitam orientação após o usuário girar o aparelho. */
    }
  }

  const { refresh } = useExplorationUpdates({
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
  });

  const currentText =
    scene?.choiceText ||
    scene?.description ||
    (scene?.type === "scene"
      ? "O Mestre ainda não escreveu a narração desta sala."
      : FALLBACK_TEXT);
  const dialoguePages = paginateDialogue(currentText);
  const currentPageText = dialoguePages[dialoguePage] ?? "";
  const speakerImage = scene?.choiceText
    ? snapshot?.characters.find((character) => character.id === activeCharacter)
        ?.portraitImage ||
      snapshot?.characters.find((character) => character.id === activeCharacter)
        ?.image
    : scene?.speakerImage ||
      (scene?.type === "character" ? scene.image : undefined);
  const advanceDialogue = useCallback(() => {
    if (!scene) return;
    if (visibleChars < currentPageText.length) {
      setVisibleChars(currentPageText.length);
    } else if (dialoguePage < dialoguePages.length - 1) {
      setDialoguePage((page) => page + 1);
      setVisibleChars(0);
    } else if (scene.type !== "class") {
      setScene(null);
      if (!snapshot?.masterPreview && snapshot?.map && snapshot?.room) {
        void closeExplorationInteraction(
          snapshot.map.id,
          snapshot.room.id,
          scene.id,
        ).then(() => void refresh());
      }
    }
  }, [
    scene,
    visibleChars,
    currentPageText.length,
    dialoguePage,
    dialoguePages.length,
    snapshot,
    refresh,
  ]);

  useEffect(() => {
    setDialoguePage(0);
  }, [scene?.id, scene?.choiceText, scene?.description]);

  useEffect(() => {
    setVisibleChars(0);
    if (!scene?.id) return;
    const timer = setInterval(
      () => setVisibleChars((n) => Math.min(currentPageText.length, n + 3)),
      22,
    );
    return () => clearInterval(timer);
  }, [
    scene?.id,
    scene?.choiceText,
    scene?.description,
    dialoguePage,
    currentPageText,
  ]);

  useEffect(() => {
    if (!scene) return;
    const handleActionKey = (event: KeyboardEvent) => {
      if (!["Enter", " ", "ArrowRight", "ArrowDown"].includes(event.key))
        return;
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "SELECT" ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "BUTTON" ||
        target?.tagName === "A"
      )
        return;
      event.preventDefault();
      advanceDialogue();
    };
    window.addEventListener("keydown", handleActionKey);
    return () => window.removeEventListener("keydown", handleActionKey);
  }, [scene, advanceDialogue]);

  const { interact } = useExplorationObjects({
    snapshot,
    activeCharacter,
    mapDialog,
    refresh,
    setBusy,
    setError,
    setReplacement,
    setScene,
  });
  const { move, selectRoom } = useExplorationMovement({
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
  });
  const { choose, answerClass } = useExplorationChoices({
    snapshot,
    scene,
    activeCharacter,
    refresh,
    setBusy,
    setError,
    setScene,
  });

  if (!snapshot)
    return (
      <div className="py-20 text-center">
        <LoaderCircle className="mx-auto animate-spin text-bege-medio" />
      </div>
    );
  if (snapshot.masterPreview && snapshot.previewMaps.length > 0) {
    return (
      <>
        <section className="mx-auto max-w-6xl px-3 py-6 text-bege-claro md:px-8">
          <PreviewRoomNavigator
            previewMaps={snapshot.previewMaps}
            previewMapId={previewMapId}
            previewRoomId={previewRoomId}
            onSelectMap={(mapId) => {
              const next = snapshot.previewMaps.find((map) => map.id === mapId);
              setPreviewMapId(mapId);
              setPreviewRoomId(next?.rooms[0]?.id ?? "");
              setScene(null);
            }}
            onSelectRoom={(roomId) => {
              setPreviewRoomId(roomId);
              setScene(null);
            }}
          />
          {snapshot.notice && (
            <p className="border border-bege-escuro/30 p-8 text-center text-sm">
              {snapshot.notice}
            </p>
          )}
          {snapshot.map && snapshot.room && (
            <RoomView
              snapshot={snapshot}
              room={snapshot.room}
              roomChoice={roomChoice}
              activeCharacter={activeCharacter}
              scene={scene}
              replacement={replacement}
              busy={busy}
              error={error}
              currentText={currentPageText}
              visibleChars={visibleChars}
              dialoguePage={dialoguePage}
              dialoguePageCount={dialoguePages.length}
              speakerImage={speakerImage}
              onAdvanceDialogue={advanceDialogue}
              imageRatio={imageRatio}
              setImageRatio={setImageRatio}
              onInteract={interact}
              onMove={move}
              onSelectRoom={selectRoom}
              onChoose={choose}
              onAnswer={answerClass}
              onClose={() => {
                setScene(null);
                if (!snapshot.masterPreview && scene && scene.type !== "class")
                  void closeExplorationInteraction(
                    snapshot.map!.id,
                    snapshot.room!.id,
                    scene.id,
                  ).then(() => void refresh());
              }}
              onCancelReplacement={() => setReplacement(null)}
            />
          )}
        </section>
        {mapDialog.dialog}
      </>
    );
  }
  if (snapshot.notice)
    return (
      <section className="mx-auto my-10 max-w-3xl border border-bege-escuro/30 bg-roxo-escuro/40 p-10 text-center text-bege-claro">
        <Compass className="mx-auto mb-4 text-bege-medio" />
        <h2 className="font-title text-xl uppercase tracking-widest">
          Exploração
        </h2>
        <p className="mt-3 text-sm text-bege-escuro/75">{snapshot.notice}</p>
      </section>
    );
  if (!snapshot.map || !snapshot.room)
    return (
      <section className="p-10 text-center text-bege-medio">
        Sala não encontrada.
      </section>
    );

  return (
    <>
      <section className="mx-auto max-w-6xl px-3 py-8 text-bege-claro md:px-8">
        {needsLandscape && !snapshot.masterPreview && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="landscape-title"
            className="fixed inset-0 z-[100] grid place-items-center bg-[#120a18] p-6 text-center text-bege-claro md:hidden"
          >
            <div className="max-w-sm">
              <Smartphone
                size={56}
                className="mx-auto rotate-90 text-bege-medio"
              />
              <h2
                id="landscape-title"
                className="mt-6 font-title text-xl uppercase tracking-widest"
              >
                Gire o aparelho
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-bege-escuro/80">
                A exploração do mapa foi feita para a tela horizontal. Gire o
                celular para ver a sala inteira e alcançar as passagens.
              </p>
              {canRequestLandscape && (
                <button
                  onClick={() => void requestLandscape()}
                  className="mt-5 border border-bege-medio/60 px-4 py-3 text-xs uppercase tracking-widest"
                >
                  Tentar ativar modo horizontal
                </button>
              )}
            </div>
          </div>
        )}
        <div className="mb-4 flex items-end justify-between">
          <div>
            <p className="font-title text-[10px] uppercase tracking-[.25em] text-bege-medio">
              {snapshot.map.name}
            </p>
            <h1 className="mt-1 font-title text-2xl uppercase tracking-widest">
              {snapshot.room.name}
            </h1>
            <p className="mt-1 text-xs text-bege-escuro/60">
              {snapshot.room.floorName}
            </p>
          </div>
          <span className="text-xs text-bege-escuro/60">
            Exploração compartilhada
          </span>
        </div>
        {snapshot.characters.length > 0 && (
          <label className="mb-3 flex items-center gap-3 text-xs">
            Personagem ativo
            <select
              value={activeCharacter}
              onChange={(e) => setCharacterId(e.target.value)}
              className="border border-bege-escuro/30 bg-roxo-escuro p-2"
            >
              {snapshot.characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · inventário {c.used}/{c.capacity}
                </option>
              ))}
            </select>
            <span className="text-bege-escuro/60">
              Usado para receber itens e responder às aulas.
            </span>
          </label>
        )}
        {snapshot.characters.length === 0 && (
          <p className="mb-3 text-xs text-bege-escuro/60">
            Você precisa de um personagem nesta campanha para receber itens ou
            responder às aulas.
          </p>
        )}
        <RoomView
          snapshot={snapshot}
          room={snapshot.room}
          roomChoice={roomChoice}
          activeCharacter={activeCharacter}
          scene={scene}
          replacement={replacement}
          busy={busy}
          error={error}
          currentText={currentPageText}
          visibleChars={visibleChars}
          dialoguePage={dialoguePage}
          dialoguePageCount={dialoguePages.length}
          speakerImage={speakerImage}
          onAdvanceDialogue={advanceDialogue}
          imageRatio={imageRatio}
          setImageRatio={setImageRatio}
          onInteract={interact}
          onMove={move}
          onSelectRoom={selectRoom}
          onChoose={choose}
          onAnswer={answerClass}
          onClose={() => {
            setScene(null);
            if (scene && scene.type !== "class")
              void closeExplorationInteraction(
                snapshot.map!.id,
                snapshot.room!.id,
                scene.id,
              ).then(() => void refresh());
          }}
          onCancelReplacement={() => setReplacement(null)}
        />
      </section>
      {mapDialog.dialog}
    </>
  );
}
