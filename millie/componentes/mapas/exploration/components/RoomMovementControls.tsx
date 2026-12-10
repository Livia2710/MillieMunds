"use client";

import type { CSSProperties } from "react";
import type { PublicDoor } from "@/lib/types/exploration";
import type { FoundObject } from "../types";

const ARROW_ROTATION = { up: "-90deg", down: "90deg", left: "0deg", right: "180deg" } as const;

type Props = {
  doors: PublicDoor[];
  busy: boolean;
  scene: FoundObject | null;
  onMove: (door: PublicDoor) => void;
};

export function RoomMovementControls({
  doors,
  busy,
  scene,
  onMove,
}: Props) {
  return (
    <>
        {doors.map((door) => {
          const directionDoors = doors.filter(
            (d) => d.direction === door.direction,
          );
          const along = `${((directionDoors.indexOf(door) + 1) / (directionDoors.length + 1)) * 100}%`;
          const style = (
            door.direction === "up" || door.direction === "down"
              ? {
                  left: along,
                  [door.direction === "up" ? "top" : "bottom"]: 8,
                  transform: "translateX(-50%)",
                }
              : {
                  top: along,
                  [door.direction === "left" ? "left" : "right"]: 8,
                  transform: "translateY(-50%)",
                }
          ) as CSSProperties;
          return (
            <button
              key={door.roomId}
              disabled={busy || scene?.type === "scene"}
              onClick={() => onMove(door)}
              aria-label={`${door.isStairs ? "Escada" : "Passagem"} para ${door.label}`}
              title={`${door.isStairs ? "Escada" : "Passagem"} para ${door.label}`}
              style={style}
              className="absolute z-20 grid h-11 w-12 place-items-center bg-transparent disabled:opacity-50 md:h-14 md:w-14"
            >
              <span
                aria-hidden="true"
                className="block h-9 w-10 bg-contain bg-center bg-no-repeat"
                style={{
                  backgroundImage: "url(/assets/svgs/arrow.svg)",
                  transform: `rotate(${ARROW_ROTATION[door.direction]})`,
                  filter:
                    "brightness(0) saturate(100%) invert(81%) sepia(24%) saturate(670%) hue-rotate(355deg)",
                }}
              />
              {door.isStairs && (
                <span className="absolute -bottom-1 rounded border border-bege-medio/70 bg-roxo-escuro px-1 text-[10px] text-bege-claro">
                  ↕
                </span>
              )}
              {door.needsCode ||
              door.minLevel ||
              door.needsItem ||
              door.needsAffinity ? (
                <span className="absolute right-0 top-0 text-[10px]">🔒</span>
              ) : null}
            </button>
          );
        })}
    </>
  );
}
