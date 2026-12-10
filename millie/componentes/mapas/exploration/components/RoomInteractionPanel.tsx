"use client";

import { ArrowDown, X } from "lucide-react";
import type { MapSceneOption, PublicObject } from "@/lib/types/exploration";
import type { FoundObject, Replacement } from "../types";

type Props = {
  replacement: Replacement | null;
  scene: FoundObject | null;
  activeCharacter?: string;
  masterPreview: boolean;
  busy: boolean;
  currentText: string;
  visibleChars: number;
  dialoguePage: number;
  dialoguePageCount: number;
  speakerImage?: string | null;
  onInteract: (object: PublicObject, replaceId?: string) => void;
  onCancelReplacement: () => void;
  onClose: () => void;
  onChoose: (option: MapSceneOption) => void;
  onAnswer: (optionId: string) => void;
  onAdvanceDialogue: () => void;
};

export function RoomInteractionPanel({
  replacement,
  scene,
  activeCharacter,
  masterPreview,
  busy,
  currentText,
  visibleChars,
  dialoguePage,
  dialoguePageCount,
  speakerImage,
  onInteract,
  onCancelReplacement,
  onClose,
  onChoose,
  onAnswer,
  onAdvanceDialogue,
}: Props) {
  return (
    <>
        {replacement && (
          <article
            role="dialog"
            aria-modal="false"
            className="absolute inset-x-3 bottom-3 z-40 max-h-[48%] overflow-y-auto border-2 border-[#80633f] bg-[#d9c49d] p-4 text-[#241a18] shadow-2xl"
          >
            <h2 className="font-title text-lg uppercase">Inventário cheio</h2>
            <p className="mt-1 text-sm">
              O personagem ocupa {replacement.used}/{replacement.capacity}{" "}
              espaços. Escolha um item para devolver ao Mestre e receber{" "}
              {replacement.object.title}.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {replacement.items.map((item) => (
                <button
                  key={item.id}
                  disabled={busy}
                  onClick={() => void onInteract(replacement.object, item.id)}
                  className="border border-[#694f3a] px-3 py-2 text-sm hover:bg-[#b49a70]"
                >
                  Devolver: {item.name}
                </button>
              ))}
            </div>
            <button
              onClick={onCancelReplacement}
              className="absolute right-1 top-1 p-2"
              aria-label="Cancelar troca"
            >
              <X size={18} />
            </button>
          </article>
        )}
        {scene && !replacement && (
          <div className="absolute inset-x-2 bottom-2 z-30 max-h-[42vh] sm:inset-x-[8%] md:inset-x-[14%] md:bottom-4">
            <article
              role="dialog"
              aria-modal="false"
              aria-label={`Diálogo: ${scene.title}`}
              className="relative min-h-[25vh] max-h-[42vh] overflow-visible border-[3px] border-[#80633f] p-3 pb-12 pt-9 text-[#241a18] shadow-2xl sm:p-5 sm:pb-12 sm:pt-10"
              style={{
                backgroundColor: "#d9c49d",
                backgroundImage:
                  "radial-gradient(ellipse at top left,rgba(255,247,219,.62),transparent 55%),radial-gradient(ellipse at bottom right,rgba(155,119,70,.16),transparent 55%),repeating-linear-gradient(0deg,rgba(102,74,45,.035) 0px,rgba(102,74,45,.035) 1px,transparent 1px,transparent 4px)",
              }}
            >
              {speakerImage && (
                <div className="absolute left-3 top-0 z-10 h-32 w-24 -translate-y-1/2 overflow-hidden rounded-sm border-[3px] border-[#80633f] bg-[#d9c49d] shadow-lg sm:left-5 sm:h-[170px] sm:w-32 md:h-48 md:w-36">
                  <img
                    src={speakerImage}
                    alt={`Retrato de ${scene.choiceText ? "seu personagem" : scene.type === "class" ? (scene.teacherName ?? "professor") : scene.title}`}
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              )}
              {scene.type !== "class" && (
                <button
                  onClick={onClose}
                  className="absolute right-1 top-1 z-10 p-2"
                  aria-label="Fechar cena"
                >
                  <X size={17} />
                </button>
              )}
              {scene.type === "class" && scene.image && (
                <img
                  src={scene.image}
                  alt="Imagem do quadro da aula"
                  className="mb-3 max-h-24 w-full border border-[#80633f] object-contain sm:max-h-32"
                />
              )}
              <div
                className={`max-h-[20vh] overflow-hidden ${speakerImage ? "pl-28 sm:pl-40 md:pl-48" : ""}`}
              >
                <h2 className="font-title text-base uppercase tracking-wider md:text-lg">
                  {scene.type === "character"
                    ? `Encontro — ${scene.title}`
                    : scene.title}
                </h2>
                {scene.type === "class" && scene.teacherName && (
                  <p className="mt-1 text-xs font-semibold">
                    Professor: {scene.teacherName}
                  </p>
                )}
                {scene.type === "class" && scene.ritualSymbol && (
                  <p className="mt-2 inline-block border border-[#80633f] bg-[#ead6ae]/60 px-3 py-2 font-mono text-lg tracking-[.2em]">
                    {scene.ritualSymbol}
                  </p>
                )}
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {currentText.slice(0, visibleChars)}
                  <span className="animate-pulse">
                    {visibleChars < currentText.length ? "▍" : ""}
                  </span>
                </p>
              </div>
              {scene.type === "item" && (
                <p className="mt-3 border-t border-[#80633f]/40 pt-2 text-xs">
                  {scene.itemName
                    ? `${scene.itemName} foi adicionado ao inventário.`
                    : "Descoberta registrada para todo o grupo."}
                </p>
              )}
              {scene.preview && (
                <p className="mt-3 border-t border-[#80633f]/40 pt-2 text-xs">
                  Prévia do Mestre — nada foi registrado.
                </p>
              )}
              {scene.type === "character" &&
                (scene.options ?? []).map((option) => (
                  <button
                    key={option.id}
                    disabled={busy || !!scene.chosenOptionId}
                    onClick={() => onChoose(option)}
                    className="mr-2 mt-3 inline-flex border border-[#694f3a] px-4 py-2 text-sm hover:bg-[#b49a70] disabled:opacity-60"
                  >
                    {option.label}
                  </button>
                ))}
              {scene.type === "class" && (
                <>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(scene.options ?? []).map((option) => {
                      const answer = scene.answers?.[activeCharacter ?? ""];
                      return (
                        <button
                          key={option.id}
                          disabled={
                            busy ||
                            !!answer ||
                            masterPreview ||
                            !activeCharacter
                          }
                          onClick={() => onAnswer(option.id)}
                          className="border border-[#694f3a] px-4 py-2 text-sm hover:bg-[#b49a70] disabled:opacity-60"
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                  {scene.answers?.[activeCharacter ?? ""] && (
                    <p className="mt-3 border-t border-[#80633f]/40 pt-2 text-sm font-semibold">
                      {scene.answers[activeCharacter ?? ""].correct
                        ? scene.answers[activeCharacter ?? ""].gainedFavor
                          ? "Resposta correta! Você ganhou Favor com o professor."
                          : "Resposta correta! O limite de Favor desta sessão já foi atingido."
                        : "Resposta registrada. Tente novamente na próxima aula."}
                    </p>
                  )}
                  {masterPreview && (
                    <p className="mt-3 text-xs">
                      Prévia do Mestre — a resposta não altera Favor.
                    </p>
                  )}
                </>
              )}
              <div className="absolute bottom-2 right-2 flex items-center gap-2">
                <span aria-live="polite" className="text-[9px] tabular-nums">
                  {dialoguePage + 1}/{dialoguePageCount}
                </span>
                <button
                  type="button"
                  onClick={onAdvanceDialogue}
                  className="grid h-8 w-8 place-items-center rounded-full border border-[#80633f]/70 bg-[#ead6ae]/80 transition hover:bg-[#c8ac7c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#80633f]"
                  aria-label={
                    visibleChars < currentText.length
                      ? "Mostrar o restante desta fala"
                      : dialoguePage + 1 < dialoguePageCount
                        ? "Próxima página do diálogo"
                        : "Continuar"
                  }
                  title="Enter, Espaço ou seta para a direita"
                >
                  <ArrowDown size={17} />
                </button>
              </div>
            </article>
          </div>
        )}
    </>
  );
}
