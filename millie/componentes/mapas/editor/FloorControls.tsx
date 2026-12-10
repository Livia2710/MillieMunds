"use client";

import type { MapFloor, MapRoom } from "@/lib/types/exploration";
import type { getExplorationPresence } from "@/app/actions/exploration/presence";

type FloorModal = { mode: "create" } | { mode: "rename"; floorId: string } | null;

export function FloorTabs({
  floors,
  floorId,
  rooms,
  editing,
  setFloorName,
  setFloorModal,
  setFloorId,
  setSelected,
}: {
  floors: MapFloor[];
  floorId: string;
  rooms: MapRoom[];
  editing: boolean;
  setFloorName: (name: string) => void;
  setFloorModal: (modal: FloorModal) => void;
  setFloorId: (id: string) => void;
  setSelected: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      {floors.map((f) => (
        <button
          key={f.id}
          onDoubleClick={() => {
            setFloorName(f.name);
            setFloorModal({ mode: "rename", floorId: f.id });
          }}
          onClick={() => {
            setFloorId(f.id);
            setSelected(rooms.find((r) => r.floorId === f.id)?.id ?? "");
          }}
          className={`border border-dourado/50 px-3 py-2 text-left text-xs ${floorId === f.id ? "bg-dourado/10 text-bege-claro" : "text-bege-medio"}`}
          title="Clique para abrir, duplo clique para renomear"
        >
          {f.name}
        </button>
      ))}
      {editing && (
        <button
          onClick={() => {
            setFloorName("");
            setFloorModal({ mode: "create" });
          }}
          className="border border-bege-escuro/30 px-3 py-2 text-xs uppercase"
        >
          + Andar
        </button>
      )}
    </div>
  );
}

export function FloorDialog({
  floorModal,
  floorName,
  setFloorName,
  setFloorModal,
  submitFloor,
}: {
  floorModal: FloorModal;
  floorName: string;
  setFloorName: (name: string) => void;
  setFloorModal: (modal: FloorModal) => void;
  submitFloor: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  if (!floorModal) return null;

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-black/75 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setFloorModal(null);
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="floor-modal-title"
        onSubmit={submitFloor}
        className="w-full max-w-md border border-bege-medio/50 bg-[#1d1020] p-6 text-bege-claro shadow-2xl"
      >
        <h2
          id="floor-modal-title"
          className="font-title text-lg uppercase tracking-widest"
        >
          {floorModal.mode === "create" ? "Novo andar" : "Renomear andar"}
        </h2>
        <label className="mt-5 block text-xs uppercase tracking-widest">
          Nome do andar
          <input
            autoFocus
            maxLength={60}
            value={floorName}
            onChange={(event) => setFloorName(event.target.value)}
            placeholder="Ex.: Porão, 2º andar"
            className="mt-2 w-full border border-bege-escuro/40 bg-black/20 px-3 py-3 text-sm normal-case tracking-normal outline-none focus:border-bege-medio"
          />
        </label>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setFloorModal(null)}
            className="border border-bege-escuro/40 px-4 py-2 text-xs uppercase tracking-widest"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!floorName.trim()}
            className="border border-bege-medio/50 bg-roxo px-4 py-2 text-xs uppercase tracking-widest disabled:opacity-50"
          >
            {floorModal.mode === "create" ? "Adicionar andar" : "Salvar nome"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function MapPresenceList({
  presence,
  rooms,
}: {
  presence: Awaited<ReturnType<typeof getExplorationPresence>>;
  rooms: MapRoom[];
}) {
  if (presence.length === 0) return null;

  return (
    <section className="space-y-2 border-b border-bege-escuro/20 pb-3">
      <h3 className="text-[10px] uppercase tracking-widest text-bege-medio">
        Jogadores neste mapa ({presence.length})
      </h3>
      {presence.map((player) => (
        <div key={player.userId} className="flex items-center gap-2 text-xs">
          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-bege-escuro/30 bg-roxo-escuro">
            {player.playerImage ? (
              <img
                src={player.playerImage}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              player.playerName.slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="min-w-0">
            <strong className="block truncate">
              {player.characterName ?? player.playerName}
            </strong>
            <span className="text-[9px] text-bege-escuro/60">
              {player.playerName}
              {player.characterName ? ` · ${player.characterName}` : ""} ·{" "}
              {rooms.find((r) => r.id === player.roomId)?.name ?? "Sala atual"}
            </span>
          </span>
        </div>
      ))}
    </section>
  );
}
