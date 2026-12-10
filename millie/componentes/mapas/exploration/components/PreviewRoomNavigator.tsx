"use client";

import type { Snapshot } from "../types";

export function PreviewRoomNavigator({
  previewMaps,
  previewMapId,
  previewRoomId,
  onSelectMap,
  onSelectRoom,
}: {
  previewMaps: Snapshot["previewMaps"];
  previewMapId: string;
  previewRoomId: string;
  onSelectMap: (mapId: string) => void;
  onSelectRoom: (roomId: string) => void;
}) {
  const selectedMap =
    previewMaps.find((map) => map.id === previewMapId) ?? previewMaps[0];
  if (!selectedMap) return null;

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 border-b border-bege-escuro/30 pb-4">
      <label className="text-[10px] uppercase tracking-widest">
        Mapa
        <select
          value={selectedMap.id}
          onChange={(event) => onSelectMap(event.target.value)}
          className="mt-1 block border border-bege-escuro/40 bg-[#1d1020] px-3 py-2 text-sm normal-case"
        >
          {previewMaps.map((map) => (
            <option key={map.id} value={map.id}>
              {map.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-[10px] uppercase tracking-widest">
        Sala
        <select
          value={previewRoomId}
          onChange={(event) => onSelectRoom(event.target.value)}
          className="mt-1 block border border-bege-escuro/40 bg-[#1d1020] px-3 py-2 text-sm normal-case"
        >
          {selectedMap.rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name} · {room.floorName}
            </option>
          ))}
        </select>
      </label>
      <span className="ml-auto text-xs text-bege-escuro/60">
        Prévia do Mestre · somente leitura
      </span>
    </div>
  );
}
