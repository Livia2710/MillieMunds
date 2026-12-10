"use client";

import type { MapRoom, MapObject } from "@/lib/types/exploration";

export const TYPE_NAMES = {
  scene: "Cena",
  item: "Item",
  character: "Personagem",
  portal: "Portal",
  mission: "Missão",
} as const;

export function RoomConnectionLines({
  rooms,
  floorId,
}: {
  rooms: MapRoom[];
  floorId: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
    >
      {rooms
        .filter((r) => (r.floorId ?? "ground") === floorId)
        .flatMap((r) =>
          r.connections
            .filter(
              (c) =>
                rooms.find((other) => other.id === c.roomId)?.floorId ===
                  floorId && r.id < c.roomId,
            )
            .map((c) => {
              const other = rooms.find((candidate) => candidate.id === c.roomId)!;
              return (
                <line
                  key={`${r.id}-${other.id}`}
                  x1={`${r.x + r.width / 2}%`}
                  y1={`${r.y + r.height / 2}%`}
                  x2={`${other.x + other.width / 2}%`}
                  y2={`${other.y + other.height / 2}%`}
                  stroke="#d8b77a"
                  strokeWidth="2"
                />
              );
            }),
        )}
    </svg>
  );
}

export function ObjectTypeButtons({
  onAdd,
}: {
  onAdd: (type: MapObject["type"]) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {(["scene", "item", "character", "portal"] as const).map((type) => (
        <button
          key={type}
          type="button"
          onClick={() => onAdd(type)}
          className="border border-bege-escuro/25 py-2 text-[10px] uppercase"
        >
          + {TYPE_NAMES[type]}
        </button>
      ))}
    </div>
  );
}
