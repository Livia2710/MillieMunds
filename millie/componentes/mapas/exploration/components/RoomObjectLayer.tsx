"use client";

import { Sparkles } from "lucide-react";
import type { PublicObject } from "@/lib/types/exploration";
import type { FoundObject } from "../types";

type Props = {
  objects: PublicObject[];
  busy: boolean;
  scene: FoundObject | null;
  onInteract: (object: PublicObject, replaceId?: string) => void;
};

export function RoomObjectLayer({
  objects,
  busy,
  scene,
  onInteract,
}: Props) {
  return (
    <>
        {objects.map((object) => {
          const hiddenItem = object.type === "item";
          const noImage = !object.image;
          const portalState = object.portalState ?? "active";
          const portalStyle = object.portalStyle ?? "arch";
          const portalActive = portalState === "active";
          const portalShape =
            portalStyle === "rune-circle"
              ? "rounded-full"
              : portalStyle === "mirror"
                ? "rounded-[50%]"
                : portalStyle === "rift"
                  ? "rounded-[50%_12%_50%_12%]"
                  : "rounded-t-[50%] rounded-b-sm";
          const portalColors =
            portalState === "blocked"
              ? "border-red-400 bg-red-950/70 shadow-[0_0_14px_5px_#ef444477,inset_0_0_12px_#fca5a588]"
              : portalState === "inactive"
                ? "border-slate-400/70 bg-slate-950/80 grayscale opacity-75 shadow-[0_0_8px_2px_#94a3b855]"
                : "border-violet-200/90 bg-[radial-gradient(ellipse_at_center,#c4a6ff55_0%,#593b9b99_42%,#160d24_72%)] shadow-[0_0_12px_4px_#a78bfa88,inset_0_0_10px_#e9d5ff99]";
          const portalLabel =
            portalState === "blocked"
              ? "Bloqueado"
              : portalState === "inactive"
                ? "Inativo"
                : "Ativo";
          return (
            <button
              disabled={
                busy ||
                (!!scene && scene.type === "scene") ||
                (object.type === "portal" && !portalActive)
              }
              key={object.id}
              onClick={() => void onInteract(object)}
              className={
                hiddenItem
                  ? "absolute z-10 h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-crosshair rounded-sm border-0 bg-transparent shadow-none"
                  : object.type === "portal"
                    ? `absolute z-10 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden border-2 transition md:h-16 md:w-16 ${portalShape} ${portalColors} ${portalActive ? "hover:scale-110" : ""}`
                    : object.type === "character"
                      ? "absolute z-10 grid -translate-x-1/2 -translate-y-1/2 place-items-center overflow-visible bg-transparent shadow-none transition hover:scale-[1.04] hover:drop-shadow-[0_0_14px_rgba(216,180,254,.95)] focus-visible:drop-shadow-[0_0_14px_rgba(216,180,254,.95)] disabled:opacity-50"
                      : "absolute z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden rounded-full border border-bege-medio/70 bg-roxo-escuro/75 shadow-lg transition hover:scale-110 disabled:opacity-50 md:h-14 md:w-14"
              }
              style={{
                left: `${object.x}%`,
                top: `${object.y}%`,
                width:
                  object.type === "character"
                    ? `${object.width ?? 12}%`
                    : undefined,
                height:
                  object.type === "character"
                    ? `${object.height ?? 28}%`
                    : undefined,
                backgroundImage:
                  object.image && object.type !== "character"
                    ? `url(${object.image})`
                    : undefined,
                backgroundSize: hiddenItem ? "contain" : "cover",
                backgroundPosition: "center",
                backgroundRepeat: "no-repeat",
                borderRadius:
                  object.type === "portal"
                    ? portalStyle === "rune-circle"
                      ? "50%"
                      : portalStyle === "mirror"
                        ? "50% / 60%"
                        : portalStyle === "rift"
                          ? "50% 12% 50% 12%"
                          : "50% 50% 6% 6%"
                    : undefined,
              }}
              aria-label={
                object.type === "item"
                  ? "Investigar algo neste local"
                  : object.type === "portal"
                    ? `${object.title} — ${portalLabel}`
                    : object.title
              }
              title={
                hiddenItem
                  ? ""
                  : object.type === "portal"
                    ? `${object.title} · ${portalLabel}`
                    : object.title
              }
            >
              {object.type === "portal" ? (
                <>
                  <span
                    className={
                      object.image
                        ? "absolute inset-0 bg-gradient-to-b from-black/5 via-transparent to-black/30"
                        : "grid h-[78%] w-[58%] place-items-center rounded-[50%_50%_45%_45%] border border-white/70 bg-black/25 text-violet-50 shadow-[0_0_8px_#ddd6fe]"
                    }
                    aria-hidden="true"
                  >
                    {object.image ? null : <Sparkles size={17} />}
                  </span>
                  <span
                    className={`absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-full border border-white/60 text-[9px] ${portalState === "blocked" ? "bg-red-700 text-white" : portalState === "inactive" ? "bg-slate-600 text-white" : "bg-violet-500 text-white"}`}
                    aria-hidden="true"
                  >
                    {portalState === "blocked"
                      ? "🔒"
                      : portalState === "inactive"
                        ? "◌"
                        : "✧"}
                  </span>
                  <span className="sr-only">{portalLabel}</span>
                </>
              ) : object.type === "character" && object.image ? (
                <img
                  src={object.image}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none h-full w-full object-contain"
                />
              ) : (
                !hiddenItem &&
                noImage && (
                  <span className="text-lg">
                    {object.type === "character" ? "♟" : "?"}
                  </span>
                )
              )}
            </button>
          );
        })}
    </>
  );
}
