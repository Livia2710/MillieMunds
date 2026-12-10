"use client";

import { PrimaryButton } from "@/componentes/PrimaryButton";
import type { RoomChoice } from "../types";

type Props = {
  roomChoice: RoomChoice | null;
  mapId?: string;
  masterPreview: boolean;
  busy: boolean;
  onSelectRoom: (roomId: string) => void;
};

export function RoomChoicePanel({
  roomChoice,
  mapId,
  masterPreview,
  busy,
  onSelectRoom,
}: Props) {
  return (
    <>
        {roomChoice && roomChoice.mapId === mapId && (
          <article
            role="dialog"
            aria-modal="false"
            aria-labelledby="map-room-choice-title"
            className="scrollbar-none absolute inset-x-3 top-3 z-40 max-h-[calc(100%-1.5rem)] overflow-y-auto border border-bege-medio/60 bg-roxo-escuro/95 p-4 text-bege-claro shadow-header backdrop-blur-sm md:inset-x-[12%] md:top-5 md:p-6"
          >
            <p className="font-title text-[9px] uppercase tracking-[.24em] text-bege-medio">
              Escolha de destino aberta pelo Mestre
            </p>
            <h2
              id="map-room-choice-title"
              className="mt-1 font-title text-lg uppercase tracking-widest"
            >
              {roomChoice.title}
            </h2>
            <p className="mt-1 text-xs text-bege-claro/70">
              {masterPreview
                ? "Prévia: selecione para navegar sem mover o grupo."
                : "Escolham uma sala deste mapa; a primeira escolha move o grupo."}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {roomChoice.options.map((option) => (
                <PrimaryButton
                  key={option.id}
                  disabled={busy}
                  onClick={() => onSelectRoom(option.targetRoomId)}
                  className="h-auto min-h-12 max-w-none whitespace-normal py-3 text-left text-sm leading-snug tracking-[.08em] text-bege-claro sm:h-auto sm:text-sm sm:tracking-[.08em] disabled:opacity-50"
                >
                  {option.label}
                </PrimaryButton>
              ))}
            </div>
          </article>
        )}
    </>
  );
}
