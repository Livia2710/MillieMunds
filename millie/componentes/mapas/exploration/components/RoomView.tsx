"use client";

import type { MapSceneOption, PublicDoor, PublicObject } from "@/lib/types/exploration";
import { RoomChoicePanel } from "./RoomChoicePanel";
import { RoomInteractionPanel } from "./RoomInteractionPanel";
import { RoomMovementControls } from "./RoomMovementControls";
import { RoomObjectLayer } from "./RoomObjectLayer";
import type { FoundObject, Replacement, Room, RoomChoice, Snapshot } from "../types";

export function RoomView({
  snapshot,
  room,
  roomChoice,
  activeCharacter,
  scene,
  replacement,
  busy,
  error,
  currentText,
  visibleChars,
  dialoguePage,
  dialoguePageCount,
  speakerImage,
  onAdvanceDialogue,
  imageRatio,
  setImageRatio,
  onInteract,
  onMove,
  onSelectRoom,
  onChoose,
  onAnswer,
  onClose,
  onCancelReplacement,
}: {
  snapshot: Snapshot;
  room: Room;
  roomChoice: RoomChoice | null;
  activeCharacter?: string;
  scene: FoundObject | null;
  replacement: Replacement | null;
  busy: boolean;
  error: string;
  currentText: string;
  visibleChars: number;
  dialoguePage: number;
  dialoguePageCount: number;
  speakerImage?: string | null;
  onAdvanceDialogue: () => void;
  imageRatio: number;
  setImageRatio: (value: number) => void;
  onInteract: (o: PublicObject, replaceId?: string) => void;
  onMove: (d: PublicDoor) => void;
  onSelectRoom: (roomId: string) => void;
  onChoose: (o: MapSceneOption) => void;
  onAnswer: (optionId: string) => void;
  onClose: () => void;
  onCancelReplacement: () => void;
}) {
  return (
    <>
      {error && (
        <p
          role="alert"
          className="mb-3 border border-red-400/30 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}
      <div
        className="relative mx-auto overflow-hidden border border-bege-medio/70 bg-[#26182c]"
        style={{
          width: `min(100%, ${70 * imageRatio}vh, ${900 * imageRatio}px)`,
          aspectRatio: imageRatio,
          maxHeight: "min(70vh, 900px)",
        }}
      >
        {room.background ? (
          <img
            src={room.background}
            alt={`Fundo da sala ${room.name}`}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight)
                setImageRatio(img.naturalWidth / img.naturalHeight);
            }}
            className="absolute inset-0 h-full w-full object-fill"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-[#25172a]">
            <span className="text-xs uppercase tracking-[.2em] text-bege-escuro/40">
              A sala ainda não tem imagem
            </span>
          </div>
        )}
        <RoomObjectLayer
          objects={room.objects}
          busy={busy}
          scene={scene}
          onInteract={onInteract}
        />
        <RoomMovementControls
          doors={snapshot.doors}
          busy={busy}
          scene={scene}
          onMove={onMove}
        />
        <RoomChoicePanel
          roomChoice={roomChoice}
          mapId={snapshot.map?.id}
          masterPreview={snapshot.masterPreview}
          busy={busy}
          onSelectRoom={onSelectRoom}
        />
        <RoomInteractionPanel
          replacement={replacement}
          scene={scene}
          activeCharacter={activeCharacter}
          masterPreview={snapshot.masterPreview}
          busy={busy}
          currentText={currentText}
          visibleChars={visibleChars}
          dialoguePage={dialoguePage}
          dialoguePageCount={dialoguePageCount}
          speakerImage={speakerImage}
          onInteract={onInteract}
          onCancelReplacement={onCancelReplacement}
          onClose={onClose}
          onChoose={onChoose}
          onAnswer={onAnswer}
          onAdvanceDialogue={onAdvanceDialogue}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-bege-escuro/60">
          {room.objects.length
            ? `${room.objects.length} elemento(s) nesta sala`
            : "Esta sala não tem elementos posicionados."}
        </p>
      </div>
    </>
  );
}
