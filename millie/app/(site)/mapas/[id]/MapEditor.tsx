"use client";
/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @next/next/no-img-element */

import { Fragment, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Plus,
  Save,
  X,
  Trash2,
  LoaderCircle,
} from "lucide-react";
import { beginExplorationMapEdit, finishExplorationMap, resetExplorationMap, saveExplorationMap } from "@/app/actions/exploration/maps";
import { getExplorationAssets, getExplorationMap, getExplorationProgress } from "@/app/actions/exploration/queries";
import { getExplorationPresence } from "@/app/actions/exploration/presence";
import MillieImageUpload from "@/componentes/ui/MillieImageUpload";
import { useMapDialog } from "@/componentes/mapas/useMapDialog";
import { useVisiblePolling } from "@/lib/hooks/useVisiblePolling";
import { useToast } from "@/componentes/ui/ToastProvider";
import { normalizeAccess } from "@/lib/utils/exploration";
import type {
  MapAccess,
  MapFloor,
  MapObject,
  MapRoom,
} from "@/lib/types/exploration";

const TYPE_NAMES = {
  scene: "Cena",
  item: "Item",
  character: "Personagem",
  portal: "Portal",
  mission: "Missão",
} as const;
const GRID = { cols: 8, rows: 6 },
  GAP = 0.8;
const SIZES = [
  { id: "1x1", w: 1, h: 1 },
  { id: "2x1", w: 2, h: 1 },
  { id: "1x2", w: 1, h: 2 },
  { id: "2x2", w: 2, h: 2 },
  { id: "3x2", w: 3, h: 2 },
  { id: "4x3", w: 4, h: 3 },
];
const CW = 100 / GRID.cols,
  CH = 100 / GRID.rows;
const place = (col: number, row: number, w: number, h: number) => ({
  x: +(col * CW + GAP).toFixed(2),
  y: +(row * CH + GAP).toFixed(2),
  width: +(w * CW - GAP * 2).toFixed(2),
  height: +(h * CH - GAP * 2).toFixed(2),
});
const gridOf = (r: MapRoom) => ({
  col: Math.round((r.x - GAP) / CW),
  row: Math.round((r.y - GAP) / CH),
  size:
    SIZES.find(
      (s) =>
        Math.abs(s.w * CW - GAP * 2 - r.width) < 0.6 &&
        Math.abs(s.h * CH - GAP * 2 - r.height) < 0.6,
    )?.id ?? "1x1",
});
function freeCell(rooms: MapRoom[]) {
  for (let r = 0; r < GRID.rows; r++)
    for (let c = 0; c < GRID.cols; c++)
      if (
        !rooms.some(
          (o) =>
            o.x < (c + 1) * CW &&
            o.x + o.width > c * CW &&
            o.y < (r + 1) * CH &&
            o.y + o.height > r * CH,
        )
      )
        return { c, r };
  return null;
}
const makeRoom = (n: number, c = 0, r = 0): MapRoom => ({
  id: crypto.randomUUID(),
  name: `Sala ${n}`,
  ...place(c, r, 1, 1),
  connections: [],
  objects: [],
});

export default function MapEditor() {
  const mapDialog = useMapDialog();
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [name, setName] = useState("");
  const [assets, setAssets] = useState<{
    maps: Array<{
      id: string;
      name: string;
      rooms: MapRoom[];
      isEditing: boolean;
      isPublished: boolean;
    }>;
    items: Array<{
      id: string;
      name: string;
      category: string;
      image: string | null;
    }>;
    allItems: Array<{ id: string; name: string }>;
    characters: Array<{
      id: string;
      name: string;
      image: string | null;
      portraitImage: string | null;
      category: string;
    }>;
  }>({ maps: [], items: [], allItems: [], characters: [] });
  const [rooms, setRooms] = useState<MapRoom[]>([]);
  const [floors, setFloors] = useState<MapFloor[]>([
    { id: "ground", name: "Térreo" },
  ]);
  const [floorId, setFloorId] = useState("ground");
  const [selected, setSelected] = useState("");
  const [selectedObjectId, setSelectedObjectId] = useState("");
  const [speakerCropRequest, setSpeakerCropRequest] = useState(0);
  const [preview, setPreview] = useState(false);
  const [editing, setEditing] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [discoveries, setDiscoveries] = useState<
    Array<{
      mapId: string;
      objectId: string;
      type: string;
      title: string;
      itemName: string | null;
      foundBy: string | null;
      createdAt: Date;
    }>
  >([]);
  const [presence, setPresence] = useState<
    Array<{
      userId: string;
      playerName: string;
      playerImage: string | null;
      characterName: string | null;
      mapId: string;
      roomId: string;
      updatedAt: Date;
    }>
  >([]);
  const [floorModal, setFloorModal] = useState<
    { mode: "create" } | { mode: "rename"; floorId: string } | null
  >(null);
  const [floorName, setFloorName] = useState("");
  const [roomChoiceSearch, setRoomChoiceSearch] = useState("");
  const room =
    rooms.find(
      (r) => r.id === selected && (r.floorId ?? "ground") === floorId,
    ) ?? rooms.find((r) => (r.floorId ?? "ground") === floorId);
  const load = useCallback(async () => {
    const [m, a, p] = await Promise.all([
      getExplorationMap(id),
      getExplorationAssets(),
      getExplorationProgress(),
    ]);
    setAssets(a);
    setDiscoveries(p.found.filter((f) => f.mapId === id));
    if (!m) {
      setError("Mapa não encontrado");
      return;
    }
    setName(m.name);
    setRooms(m.rooms);
    setFloors(m.floors?.length ? m.floors : [{ id: "ground", name: "Térreo" }]);
    setFloorId(m.floors?.[0]?.id ?? "ground");
    setSelected(m.rooms[0]?.id ?? "");
    setEditing(m.isEditing);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    void load().catch((e) =>
      setError(e instanceof Error ? e.message : "Falha ao carregar"),
    );
  }, [load]);
  const refreshPresence = useCallback(async () => {
    try {
      setPresence(await getExplorationPresence(id));
    } catch {
      setPresence([]);
    }
  }, [id]);
  useVisiblePolling(refreshPresence, 8000);
  const editRoom = (rid: string, fn: (r: MapRoom) => MapRoom) =>
    setRooms((prev) => prev.map((r) => (r.id === rid ? fn(r) : r)));
  const updateClass = (patch: Partial<NonNullable<MapRoom["class"]>>) => {
    if (room)
      editRoom(room.id, (r) => ({
        ...r,
        class: {
          prompt: "",
          options: [],
          favorReward: 1,
          ...r.class,
          ...patch,
        },
      }));
  };
  const editObject = (
    rid: string,
    oid: string,
    fn: (o: MapObject) => MapObject,
  ) =>
    editRoom(rid, (r) => ({
      ...r,
      objects: r.objects.map((o) => (o.id === oid ? fn(o) : o)),
    }));
  function submitFloor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = floorName.trim();
    if (!clean) return;
    if (floorModal?.mode === "rename") {
      setFloors((v) =>
        v.map((f) => (f.id === floorModal.floorId ? { ...f, name: clean } : f)),
      );
    } else {
      const f = { id: crypto.randomUUID(), name: clean };
      setFloors((v) => [...v, f]);
      setFloorId(f.id);
      setSelected("");
    }
    setFloorModal(null);
  }
  function addObject(type: MapObject["type"]) {
    if (!room) return;
    const objectId = crypto.randomUUID();
    editRoom(room.id, (r) => ({
      ...r,
      objects: [
        ...r.objects,
        {
          id: objectId,
          title: TYPE_NAMES[type],
          type,
          x: 50,
          y: 50,
          description: "",
          discoveredOnce:
            type === "portal" || type === "scene" || type === "character"
              ? false
              : true,
          ...(type === "portal"
            ? { portalState: "active" as const, portalStyle: "arch" as const }
            : {}),
          ...(type === "character"
            ? {
                width: 12,
                height: 28,
                options: [
                  { id: crypto.randomUUID(), label: "Conversar" },
                  { id: crypto.randomUUID(), label: "Fazer uma pergunta" },
                ],
              }
            : {}),
        },
      ],
    }));
    setSelectedObjectId(objectId);
  }

  async function save(publish = false) {
    setSaving(true);
    setError("");
    try {
      await saveExplorationMap(id, name, rooms, floors);
      if (publish) {
        await finishExplorationMap(id);
        setEditing(false);
        toast.success("Mapa salvo e publicado!");
      } else toast.success("Alterações salvas com sucesso!");
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Não foi possível salvar";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }
  async function reopen() {
    setSaving(true);
    try {
      await beginExplorationMapEdit(id);
      setEditing(true);
      setPreview(false);
      toast.success("Edição do mapa iniciada.");
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Não foi possível editar";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function resetDiscoveries() {
    const choice = await mapDialog.choose(
      "Redefinir descobertas",
      "Escolha o que fazer com os itens coletados antes de limpar as descobertas do mapa.",
      [
        { value: "return", label: "Devolver itens" },
        { value: "keep", label: "Manter itens" },
      ],
    );
    if (!choice) return;
    try {
      await resetExplorationMap(id, choice === "return");
      setDiscoveries([]);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Falha ao redefinir descobertas",
      );
    }
  }

  if (!loaded)
    return (
      <div className="py-24 text-center">
        {error || <LoaderCircle className="mx-auto animate-spin" />}
      </div>
    );
  return (
    <main className="mx-auto min-h-[75vh] max-w-[1450px] px-3 py-6 text-bege-claro md:px-8">
      {mapDialog.dialog}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-bege-escuro/30 pb-4">
        <div className="flex flex-col gap-3">
          <Link
            href="/mapas"
            className="flex items-center gap-2 text-xs uppercase tracking-widest"
          >
            <ArrowLeft size={15} /> Mapas
          </Link>
          <label className="text-[10px] uppercase tracking-[.2em] text-bege-medio">
            Nome do mapa
            <input
              value={name}
              disabled={!editing}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dê um nome ao mapa"
              className="mt-1 block w-64 border border-bege-escuro/30 bg-[#1d1020] px-3 py-2 text-sm normal-case tracking-normal text-bege-claro"
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              const next = !preview;
              setPreview(next);
              setSelectedObjectId("");
              toast.success(
                next ? "Prévia do jogador aberta." : "Modo de edição aberto.",
              );
            }}
            className="flex items-center gap-2 border border-bege-escuro/30 px-3 py-2 text-xs uppercase"
          >
            {preview ? <EyeOff size={15} /> : <Eye size={15} />}{" "}
            {preview ? "Editar" : "Prévia do jogador"}
          </button>
          {editing ? (
            <>
              <button
                disabled={saving}
                onClick={() => void save()}
                className="flex items-center gap-2 border border-bege-escuro/30 px-3 py-2 text-xs uppercase"
              >
                <Save size={15} /> Salvar
              </button>
              <button
                disabled={saving}
                onClick={() => void save(true)}
                className="border border-bege-medio/50 px-3 py-2 text-xs uppercase"
              >
                Salvar e liberar
              </button>
            </>
          ) : (
            <button
              onClick={() => void reopen()}
              className="border border-bege-medio/50 px-3 py-2 text-xs uppercase"
            >
              Editar mapa
            </button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 border border-red-400/30 bg-red-950/20 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}

      <div className="grid gap-5 lg:h-[calc(100dvh-12rem)] lg:min-h-[560px] lg:grid-cols-[minmax(0,1fr)_340px] lg:overflow-hidden">
        <section className="min-h-[540px] border border-bege-escuro/30 bg-[#1d1020] p-4 lg:h-full lg:min-h-0 lg:overflow-hidden">
          <div className="mb-4 flex justify-between gap-3">
            <h1 className="font-title text-lg uppercase tracking-widest">
              {name || "Mapa sem nome"}
            </h1>
            {editing && (
              <button
                onClick={() => {
                  const f = freeCell(
                    rooms.filter((r) => r.floorId === floorId),
                  );
                  if (!f) {
                    setError("A grade está cheia");
                    return;
                  }
                  const r = {
                    ...makeRoom(rooms.length + 1, f.c, f.r),
                    floorId,
                  };
                  setRooms((v) => [...v, r]);
                  setSelected(r.id);
                  setPreview(false);
                }}
                className="flex items-center gap-1 border border-bege-escuro/30 px-3 py-2 text-xs uppercase"
              >
                <Plus size={14} /> Sala
              </button>
            )}
          </div>

          <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 lg:h-[calc(100%-3rem)]">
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
                    setSelected(
                      rooms.find((r) => r.floorId === f.id)?.id ?? "",
                    );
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
            <div className="relative mx-auto aspect-[4/3] max-h-[min(54vh,560px)] w-full max-w-5xl overflow-hidden border border-bege-medio/50 bg-[#25172a] lg:h-full lg:aspect-auto">
              {!preview && (
                <div
                  className="pointer-events-none absolute inset-0 opacity-[.13]"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right,#d8b77a 1px,transparent 1px),linear-gradient(to bottom,#d8b77a 1px,transparent 1px)",
                    backgroundSize: `${CW}% ${CH}%`,
                  }}
                />
              )}
              {!preview && (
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
                            rooms.find((other) => other.id === c.roomId)
                              ?.floorId === floorId && r.id < c.roomId,
                        )
                        .map((c) => {
                          const other = rooms.find(
                            (other) => other.id === c.roomId,
                          )!;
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
              )}
              {rooms
                .filter(
                  (r) =>
                    (r.floorId ?? "ground") === floorId &&
                    (!preview || r.id === room?.id),
                )
                .map((r) => {
                  const roomPlayers = presence.filter(
                    (player) => player.mapId === id && player.roomId === r.id,
                  );
                  return (
                    <button
                      key={r.id}
                      onClick={() => {
                        setSelected(r.id);
                        setSelectedObjectId("");
                      }}
                      onPointerDown={(e) => {
                        if (!editing || preview || e.target !== e.currentTarget)
                          return;
                        const element = e.currentTarget,
                          startX = e.clientX,
                          startY = e.clientY,
                          rect = element.parentElement!.getBoundingClientRect(),
                          origin = { x: r.x, y: r.y };
                        element.setPointerCapture(e.pointerId);
                        const move = (ev: PointerEvent) => {
                          const dx = ((ev.clientX - startX) / rect.width) * 100,
                            dy = ((ev.clientY - startY) / rect.height) * 100;
                          editRoom(r.id, (current) => {
                            const g = gridOf(current),
                              size = SIZES.find((a) => a.id === g.size)!,
                              col = Math.max(
                                0,
                                Math.min(
                                  GRID.cols - size.w,
                                  Math.round((origin.x + dx - GAP) / CW),
                                ),
                              ),
                              row = Math.max(
                                0,
                                Math.min(
                                  GRID.rows - size.h,
                                  Math.round((origin.y + dy - GAP) / CH),
                                ),
                              ),
                              next = place(col, row, size.w, size.h);
                            if (
                              rooms.some(
                                (other) =>
                                  other.id !== r.id &&
                                  (other.floorId ?? "ground") === floorId &&
                                  next.x < other.x + other.width &&
                                  next.x + next.width > other.x &&
                                  next.y < other.y + other.height &&
                                  next.y + next.height > other.y,
                              )
                            )
                              return current;
                            return { ...current, ...next };
                          });
                        };
                        element.addEventListener("pointermove", move);
                        const cleanup = () => {
                          element.removeEventListener("pointermove", move);
                          element.removeEventListener("pointerup", cleanup);
                          element.removeEventListener("pointercancel", cleanup);
                        };
                        element.addEventListener("pointerup", cleanup, {
                          once: true,
                        });
                        element.addEventListener("pointercancel", cleanup, {
                          once: true,
                        });
                      }}
                      className={`absolute flex flex-col items-center justify-center overflow-hidden border border-dourado/70 text-center ${r.id === selected ? "ring-1 ring-dourado" : ""} bg-transparent`}
                      style={
                        preview
                          ? {
                              left: "0%",
                              top: "0%",
                              width: "100%",
                              height: "100%",
                              backgroundImage: r.background
                                ? `url(${r.background})`
                                : undefined,
                              backgroundSize: "contain",
                              backgroundRepeat: "no-repeat",
                              backgroundPosition: "center",
                            }
                          : {
                              left: `${r.x}%`,
                              top: `${r.y}%`,
                              width: `${r.width}%`,
                              height: `${r.height}%`,
                            }
                      }
                    >
                      <span className="z-10 bg-black/50 px-2 py-1 font-title text-[10px] uppercase md:text-sm">
                        {!preview && r.name}
                      </span>
                      {!preview &&
                        r.connections.some((c) =>
                          rooms.some(
                            (other) =>
                              other.id === c.roomId &&
                              (other.floorId ?? "ground") !==
                                (r.floorId ?? "ground"),
                          ),
                        ) && (
                          <span
                            title="Conectada por escada a outro andar"
                            className="absolute right-1 top-1 z-20 grid h-6 w-6 place-items-center rounded-full border border-amber-200 bg-[#24152b]/90 text-amber-100 shadow-[0_0_10px_#d8b77a99]"
                          >
                            ↕
                          </span>
                        )}
                      {r.objects
                        .filter((o) => o.type !== "scene")
                        .map((o) => (
                          <span
                            key={o.id}
                            title={o.title}
                            onClick={(event) => {
                              if (editing) {
                                event.stopPropagation();
                                setSelected(r.id);
                                setSelectedObjectId(o.id);
                              }
                            }}
                            onPointerDown={(e) => {
                              if (!editing) return;
                              e.stopPropagation();
                              setSelected(r.id);
                              setSelectedObjectId(o.id);
                              if (preview) return;
                              const el = e.currentTarget,
                                parent = el.parentElement!,
                                rect = parent.getBoundingClientRect(),
                                sx = e.clientX,
                                sy = e.clientY,
                                ox = o.x,
                                oy = o.y;
                              el.setPointerCapture(e.pointerId);
                              const move = (ev: PointerEvent) =>
                                editObject(r.id, o.id, (current) => ({
                                  ...current,
                                  x: Math.min(
                                    100,
                                    Math.max(
                                      0,
                                      ox +
                                        ((ev.clientX - sx) / rect.width) * 100,
                                    ),
                                  ),
                                  y: Math.min(
                                    100,
                                    Math.max(
                                      0,
                                      oy +
                                        ((ev.clientY - sy) / rect.height) * 100,
                                    ),
                                  ),
                                }));
                              el.addEventListener("pointermove", move);
                              el.addEventListener(
                                "pointerup",
                                () =>
                                  el.removeEventListener("pointermove", move),
                                { once: true },
                              );
                            }}
                            className={`absolute z-20 grid -translate-x-1/2 -translate-y-1/2 place-items-center text-xs ${o.type === "character" ? "overflow-visible drop-shadow-[0_2px_5px_rgba(0,0,0,.8)]" : o.type === "item" ? "h-7 w-7 overflow-hidden rounded-none border-0 bg-transparent shadow-none" : o.type === "portal" ? "h-7 w-7 overflow-hidden " + (o.portalState === "blocked" ? "rounded-[45%_45%_50%_50%] border-2 border-red-400 bg-red-950/70 text-red-100 shadow-[0_0_10px_#ef4444]" : o.portalState === "inactive" ? "rounded-[45%_45%_50%_50%] border-2 border-slate-400 bg-slate-900/80 text-slate-300 grayscale" : "rounded-[45%_45%_50%_50%] border-2 border-violet-200 bg-[radial-gradient(ellipse,#c4a6ff88,#24152b_72%)] text-violet-50 shadow-[0_0_10px_#a78bfa]") : "h-7 w-7 overflow-hidden rounded-full border border-bege-medio bg-roxo-escuro/80"} ${editing && !preview ? "cursor-grab touch-none" : ""} ${o.type === "character" ? "hover:drop-shadow-[0_0_12px_rgba(216,180,254,.95)]" : ""}`}
                            style={{
                              left: `${o.x}%`,
                              top: `${o.y}%`,
                              width:
                                o.type === "character"
                                  ? `${o.width ?? 12}%`
                                  : undefined,
                              height:
                                o.type === "character"
                                  ? `${o.height ?? 28}%`
                                  : undefined,
                              backgroundImage:
                                o.image && o.type !== "character"
                                  ? `url(${o.image})`
                                  : undefined,
                              backgroundSize:
                                o.type === "item" || o.type === "character"
                                  ? "contain"
                                  : "cover",
                              borderRadius:
                                o.type === "portal"
                                  ? o.portalStyle === "rune-circle"
                                    ? "50%"
                                    : o.portalStyle === "mirror"
                                      ? "50% / 60%"
                                      : o.portalStyle === "rift"
                                        ? "50% 12% 50% 12%"
                                        : "50% 50% 6% 6%"
                                  : undefined,
                            }}
                          >
                            {o.type === "character" && o.image ? (
                              <img
                                src={o.image}
                                alt=""
                                draggable={false}
                                className="pointer-events-none h-full w-full object-contain"
                              />
                            ) : o.type === "portal" ? (
                              o.portalState === "blocked" ? (
                                "🔒"
                              ) : o.portalState === "inactive" ? (
                                "◌"
                              ) : (
                                "✧"
                              )
                            ) : o.image ? (
                              ""
                            ) : o.type === "item" ? (
                              "\u2726"
                            ) : o.type === "character" ? (
                              "\u265f"
                            ) : (
                              "?"
                            )}
                          </span>
                        ))}
                      {roomPlayers.length > 0 && (
                        <div
                          className={`pointer-events-none absolute z-30 flex items-center ${preview ? "right-3 top-3 gap-2 rounded border border-bege-medio/40 bg-black/75 p-2" : "bottom-1 left-1 -space-x-2"}`}
                          title={roomPlayers
                            .map((player) =>
                              player.characterName
                                ? `${player.playerName} · ${player.characterName}`
                                : player.playerName,
                            )
                            .join(", ")}
                        >
                          {roomPlayers
                            .slice(0, preview ? 8 : 3)
                            .map((player) => (
                              <span
                                key={player.userId}
                                className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full border border-bege-medio bg-roxo-escuro text-[10px]"
                              >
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
                            ))}
                          {!preview && roomPlayers.length > 3 && (
                            <span className="grid h-7 w-7 place-items-center rounded-full border border-bege-medio bg-roxo-escuro text-[9px]">
                              +{roomPlayers.length - 3}
                            </span>
                          )}
                          {preview && (
                            <span className="text-[10px] uppercase">
                              {roomPlayers.length} jogador
                              {roomPlayers.length === 1 ? "" : "es"} nesta sala
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
            </div>
            <p className="mt-2 text-center text-[10px] text-bege-escuro/50">
              Planta do Mestre · no modo jogador aparece apenas a sala atual
            </p>
          </div>
        </section>

        {floorModal && (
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
                  {floorModal.mode === "create"
                    ? "Adicionar andar"
                    : "Salvar nome"}
                </button>
              </div>
            </form>
          </div>
        )}

        <aside className="space-y-4 border border-bege-escuro/25 bg-roxo-escuro/30 p-4 lg:sticky lg:top-24 lg:h-[calc(100dvh-12rem)] lg:overflow-y-auto">
          <h2 className="font-title text-sm uppercase tracking-widest">
            {room?.objects.find((o) => o.id === selectedObjectId)?.title ??
              room?.name ??
              "Sala"}
          </h2>
          {presence.length > 0 && (
            <section className="space-y-2 border-b border-bege-escuro/20 pb-3">
              <h3 className="text-[10px] uppercase tracking-widest text-bege-medio">
                Jogadores neste mapa ({presence.length})
              </h3>
              {presence.map((player) => (
                <div
                  key={player.userId}
                  className="flex items-center gap-2 text-xs"
                >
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
                      {player.characterName
                        ? ` · ${player.characterName}`
                        : ""}{" "}
                      ·{" "}
                      {rooms.find((r) => r.id === player.roomId)?.name ??
                        "Sala atual"}
                    </span>
                  </span>
                </div>
              ))}
            </section>
          )}
          {editing && room && (
            <>
              <section className="space-y-2">
                <p className="text-[10px] uppercase tracking-widest text-bege-medio">
                  Elementos da sala
                </p>
                {room.objects.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedObjectId(o.id)}
                    className={`block w-full border px-2 py-1.5 text-left text-xs ${selectedObjectId === o.id ? "border-dourado/70 bg-dourado/10 text-bege-claro" : "border-bege-escuro/20 text-bege-medio"}`}
                  >
                    {TYPE_NAMES[o.type]} · {o.title}
                  </button>
                ))}
                <div className="grid grid-cols-2 gap-1.5">
                  {(["scene", "item", "character", "portal"] as const).map(
                    (t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => addObject(t)}
                        className="border border-bege-escuro/25 py-2 text-[10px] uppercase"
                      >
                        + {TYPE_NAMES[t]}
                      </button>
                    ),
                  )}
                </div>
              </section>
            </>
          )}
          {editing && room && (
            <>
              {!selectedObjectId && (
                <>
                  <label className="block text-[10px] uppercase">
                    Nome
                    <input
                      value={room.name}
                      onChange={(e) =>
                        editRoom(room.id, (r) => ({
                          ...r,
                          name: e.target.value,
                        }))
                      }
                      className="mt-1 w-full border border-bege-escuro/25 bg-[#1d1020] p-2 text-sm normal-case"
                    />
                  </label>
                  {(() => {
                    const g = gridOf(room);
                    const sz = SIZES.find((s) => s.id === g.size)!;
                    const set = (col: number, row: number, size: string) => {
                      const s = SIZES.find((a) => a.id === size)!;
                      editRoom(room.id, (r) => ({
                        ...r,
                        ...place(
                          Math.min(col, GRID.cols - s.w),
                          Math.min(row, GRID.rows - s.h),
                          s.w,
                          s.h,
                        ),
                      }));
                    };
                    return (
                      <div className="grid grid-cols-3 gap-2 text-[10px] uppercase">
                        <label>
                          Tamanho
                          <select
                            value={g.size}
                            onChange={(e) => set(g.col, g.row, e.target.value)}
                            className="mt-1 w-full border border-bege-escuro/25 bg-[#1d1020] p-2"
                          >
                            {SIZES.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.id}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Coluna
                          <select
                            value={g.col}
                            onChange={(e) =>
                              set(Number(e.target.value), g.row, g.size)
                            }
                            className="mt-1 w-full border border-bege-escuro/25 bg-[#1d1020] p-2"
                          >
                            {Array.from(
                              { length: GRID.cols - sz.w + 1 },
                              (_, i) => (
                                <option key={i} value={i}>
                                  {i + 1}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                        <label>
                          Linha
                          <select
                            value={g.row}
                            onChange={(e) =>
                              set(g.col, Number(e.target.value), g.size)
                            }
                            className="mt-1 w-full border border-bege-escuro/25 bg-[#1d1020] p-2"
                          >
                            {Array.from(
                              { length: GRID.rows - sz.h + 1 },
                              (_, i) => (
                                <option key={i} value={i}>
                                  {i + 1}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                      </div>
                    );
                  })()}

                  <label className="flex items-center gap-2 border border-bege-escuro/20 p-2 text-xs uppercase">
                    <input
                      type="checkbox"
                      checked={!!room.class}
                      onChange={(e) =>
                        editRoom(room.id, (r) => ({
                          ...r,
                          class: e.target.checked
                            ? {
                                prompt: "",
                                options: [
                                  { id: crypto.randomUUID(), label: "Opção 1" },
                                  { id: crypto.randomUUID(), label: "Opção 2" },
                                ],
                                favorReward: 1,
                              }
                            : undefined,
                        }))
                      }
                    />{" "}
                    Esta sala tem função de aula
                  </label>
                  {room.class && (
                    <section className="space-y-2 border border-amber-200/30 bg-amber-950/10 p-3">
                      <h3 className="font-title text-xs uppercase tracking-widest">
                        Quadro da aula
                      </h3>
                      <select
                        value={room.class.teacherCharacterId ?? ""}
                        onChange={(e) =>
                          updateClass({
                            teacherCharacterId: e.target.value || undefined,
                          })
                        }
                        className="w-full bg-[#1d1020] p-2 text-xs"
                      >
                        <option value="">Professor responsável</option>
                        {assets.characters
                          .filter((c) => c.category === "professor")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                      <textarea
                        value={room.class.prompt}
                        onChange={(e) =>
                          updateClass({ prompt: e.target.value })
                        }
                        placeholder="Pergunta ou instrução mostrada no quadro"
                        className="min-h-20 w-full bg-[#1d1020] p-2 text-xs"
                      />
                      <MillieImageUpload
                        label="Imagem da pergunta (opcional)"
                        value={room.class.image}
                        onChange={(url) =>
                          updateClass({ image: url || undefined })
                        }
                      />
                      <input
                        value={room.class.ritualSymbol ?? ""}
                        onChange={(e) =>
                          updateClass({ ritualSymbol: e.target.value })
                        }
                        placeholder="Símbolo ritual (opcional)"
                        className="w-full bg-[#1d1020] p-2 text-xs"
                      />
                      <label className="block text-[10px] uppercase">
                        Favor ao acertar
                        <select
                          value={room.class.favorReward ?? 1}
                          onChange={(e) =>
                            updateClass({ favorReward: Number(e.target.value) })
                          }
                          className="ml-2 bg-[#1d1020] p-1"
                        >
                          <option value={1}>+1</option>
                          <option value={2}>+2</option>
                          <option value={3}>+3</option>
                        </select>
                      </label>
                      <p className="text-[9px] uppercase text-bege-escuro/70">
                        Respostas (marque a correta)
                      </p>
                      {room.class.options.map((option, index) => (
                        <div key={option.id} className="flex gap-1">
                          <input
                            value={option.label}
                            onChange={(e) =>
                              updateClass({
                                options: room.class!.options.map((item, i) =>
                                  i === index
                                    ? { ...item, label: e.target.value }
                                    : item,
                                ),
                              })
                            }
                            placeholder={`Resposta ${index + 1}`}
                            className="min-w-0 flex-1 bg-[#1d1020] p-2 text-xs"
                          />
                          <input
                            type="radio"
                            aria-label="Resposta correta"
                            checked={room.class!.correctOptionId === option.id}
                            onChange={() =>
                              updateClass({ correctOptionId: option.id })
                            }
                          />
                          <button
                            type="button"
                            aria-label="Remover resposta"
                            disabled={room.class!.options.length <= 2}
                            onClick={() =>
                              updateClass({
                                options: room.class!.options.filter(
                                  (item) => item.id !== option.id,
                                ),
                                correctOptionId:
                                  room.class?.correctOptionId === option.id
                                    ? undefined
                                    : room.class?.correctOptionId,
                              })
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      {room.class.options.length < 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateClass({
                              options: [
                                ...room.class!.options,
                                {
                                  id: crypto.randomUUID(),
                                  label: `Opção ${room.class!.options.length + 1}`,
                                },
                              ],
                            })
                          }
                          className="border border-bege-escuro/25 px-2 py-1 text-[9px] uppercase"
                        >
                          + Resposta
                        </button>
                      )}
                    </section>
                  )}
                  <MillieImageUpload
                    label="Fundo da sala"
                    value={room.background}
                    onChange={(url) =>
                      editRoom(room.id, (r) => ({
                        ...r,
                        background: url || undefined,
                      }))
                    }
                    aspectRatio="square"
                  />
                  <div>
                    <p className="mb-2 text-[10px] uppercase">Conectar sala</p>
                    {rooms
                      .filter((r) => r.id !== room.id)
                      .map((other) => (
                        <Fragment key={other.id}>
                          <label className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={room.connections.some(
                                (c) => c.roomId === other.id,
                              )}
                              onChange={(e) =>
                                editRoom(room.id, (r) => ({
                                  ...r,
                                  connections: e.target.checked
                                    ? [
                                        ...r.connections,
                                        {
                                          roomId: other.id,
                                          label:
                                            (other.floorId ?? "ground") !==
                                            (room.floorId ?? "ground")
                                              ? "Escada"
                                              : other.name,
                                          access: { type: "open" },
                                        },
                                      ]
                                    : r.connections.filter(
                                        (c) => c.roomId !== other.id,
                                      ),
                                }))
                              }
                            />
                            {(other.floorId ?? "ground") !==
                            (room.floorId ?? "ground")
                              ? "↕ "
                              : ""}
                            {other.name}
                          </label>
                          {room.connections.some(
                            (c) => c.roomId === other.id,
                          ) &&
                            (() => {
                              const conn = room.connections.find(
                                (c) => c.roomId === other.id,
                              )!;
                              const acc = normalizeAccess(conn.access);
                              const setAcc = (patch: Partial<MapAccess>) =>
                                editRoom(room.id, (r) => ({
                                  ...r,
                                  connections: r.connections.map((c) =>
                                    c.roomId === other.id
                                      ? {
                                          ...c,
                                          access: {
                                            ...normalizeAccess(c.access),
                                            ...patch,
                                          },
                                        }
                                      : c,
                                  ),
                                }));
                              const setAccessMode = (
                                mode: "open" | "restricted",
                              ) =>
                                editRoom(room.id, (r) => ({
                                  ...r,
                                  connections: r.connections.map((c) =>
                                    c.roomId === other.id
                                      ? {
                                          ...c,
                                          accessMode: mode,
                                          ...(mode === "open"
                                            ? { access: {} }
                                            : {}),
                                        }
                                      : c,
                                  ),
                                }));
                              const free =
                                conn.accessMode === "open" ||
                                (!conn.accessMode &&
                                  !Object.values(acc).some(Boolean));
                              return (
                                <div className="mb-2 ml-6 space-y-2">
                                  <label className="flex items-center gap-2 text-[9px] uppercase">
                                    <input
                                      type="checkbox"
                                      checked={conn.autoConnect !== false}
                                      onChange={(e) =>
                                        editRoom(room.id, (r) => ({
                                          ...r,
                                          connections: r.connections.map((c) =>
                                            c.roomId === other.id
                                              ? {
                                                  ...c,
                                                  autoConnect: e.target.checked,
                                                }
                                              : c,
                                          ),
                                        }))
                                      }
                                    />{" "}
                                    Conectar automaticamente nos dois sentidos
                                  </label>
                                  <label className="flex items-center gap-2 text-[9px] uppercase">
                                    <input
                                      type="checkbox"
                                      checked={free}
                                      onChange={(e) =>
                                        setAccessMode(
                                          e.target.checked
                                            ? "open"
                                            : "restricted",
                                        )
                                      }
                                    />{" "}
                                    Sem requisito de acesso
                                  </label>
                                  <div
                                    className={`grid grid-cols-3 gap-1 text-[9px] uppercase ${free ? "opacity-45" : ""}`}
                                  >
                                    <input
                                      disabled={free}
                                      type="number"
                                      min="0"
                                      placeholder="Nível mín."
                                      value={acc.level ?? ""}
                                      onChange={(e) =>
                                        setAcc({
                                          level: e.target.value
                                            ? Number(e.target.value)
                                            : undefined,
                                        })
                                      }
                                      className="bg-[#1d1020] p-1"
                                    />
                                    <input
                                      disabled={free}
                                      placeholder="Código"
                                      value={acc.code ?? ""}
                                      onChange={(e) =>
                                        setAcc({
                                          code: e.target.value || undefined,
                                        })
                                      }
                                      className="bg-[#1d1020] p-1"
                                    />
                                    <select
                                      disabled={free}
                                      value={acc.itemId ?? ""}
                                      onChange={(e) =>
                                        setAcc({
                                          itemId: e.target.value || undefined,
                                        })
                                      }
                                      className="bg-[#1d1020] p-1"
                                    >
                                      <option value="">Item exigido</option>
                                      {assets.allItems.map((i) => (
                                        <option key={i.id} value={i.id}>
                                          {i.name}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      disabled={free}
                                      value={acc.affinityCharacterId ?? ""}
                                      onChange={(e) =>
                                        setAcc({
                                          affinityCharacterId:
                                            e.target.value || undefined,
                                          affinity: e.target.value
                                            ? (acc.affinity ?? 1)
                                            : undefined,
                                        })
                                      }
                                      className="bg-[#1d1020] p-1"
                                    >
                                      <option value="">
                                        Afinidade com personagem
                                      </option>
                                      {assets.characters.map((c) => (
                                        <option key={c.id} value={c.id}>
                                          {c.name}
                                        </option>
                                      ))}
                                    </select>
                                    {acc.affinityCharacterId && (
                                      <input
                                        disabled={free}
                                        type="number"
                                        min="1"
                                        placeholder="Afinidade mínima"
                                        value={acc.affinity ?? ""}
                                        onChange={(e) =>
                                          setAcc({
                                            affinity: e.target.value
                                              ? Number(e.target.value)
                                              : undefined,
                                          })
                                        }
                                        className="bg-[#1d1020] p-1"
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                        </Fragment>
                      ))}
                  </div>

                  <section className="space-y-2 border-t border-bege-escuro/20 pt-3">
                    <h3 className="font-title text-xs uppercase tracking-widest">
                      Destinos da escolha pelo Campaign Orb
                    </h3>
                    <p className="text-[10px] leading-relaxed text-bege-escuro/70">
                      Marque os destinos que aparecerão quando o Mestre abrir
                      uma escolha pelo Orb nesta sala. Todas começam
                      desmarcadas. Isso não cria setas nem exige conexão física.
                    </p>
                    <input
                      type="search"
                      value={roomChoiceSearch}
                      onChange={(event) =>
                        setRoomChoiceSearch(event.target.value)
                      }
                      placeholder="Buscar sala ou andar…"
                      aria-label="Buscar destinos por sala ou andar"
                      className="w-full border border-bege-escuro/25 bg-[#1d1020] px-2 py-1.5 text-xs"
                    />
                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {rooms
                        .filter((target) => target.id !== room.id)
                        .filter((target) => {
                          const floorName =
                            floors.find(
                              (f) => f.id === (target.floorId ?? "ground"),
                            )?.name ?? "";
                          return `${target.name} ${floorName}`
                            .toLocaleLowerCase()
                            .includes(
                              roomChoiceSearch.trim().toLocaleLowerCase(),
                            );
                        })
                        .map((target) => {
                          const selected = room.roomChoiceTargets ?? [];
                          const floorName = floors.find(
                            (f) => f.id === (target.floorId ?? "ground"),
                          )?.name;
                          return (
                            <label
                              key={target.id}
                              className="flex items-center gap-2 text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={selected.includes(target.id)}
                                onChange={(event) =>
                                  editRoom(room.id, (current) => {
                                    const currentSelected =
                                      current.roomChoiceTargets ?? [];
                                    return {
                                      ...current,
                                      roomChoiceTargets: event.target.checked
                                        ? [...currentSelected, target.id]
                                        : currentSelected.filter(
                                            (id) => id !== target.id,
                                          ),
                                    };
                                  })
                                }
                              />
                              <span>
                                {target.name}
                                {floorName ? ` · ${floorName}` : ""}
                              </span>
                            </label>
                          );
                        })}
                      {rooms.length <= 1 && (
                        <p className="text-[10px] text-bege-escuro/55">
                          Adicione outra sala ao mapa para configurar destinos.
                        </p>
                      )}
                      {rooms.length > 1 &&
                        !rooms
                          .filter((target) => target.id !== room.id)
                          .some((target) => {
                            const floorName =
                              floors.find(
                                (f) => f.id === (target.floorId ?? "ground"),
                              )?.name ?? "";
                            return `${target.name} ${floorName}`
                              .toLocaleLowerCase()
                              .includes(
                                roomChoiceSearch.trim().toLocaleLowerCase(),
                              );
                          }) && (
                          <p className="text-[10px] text-bege-escuro/55">
                            Nenhuma sala encontrada.
                          </p>
                        )}
                    </div>
                  </section>
                </>
              )}
              {selectedObjectId && (
                <button
                  type="button"
                  onClick={() => setSelectedObjectId("")}
                  className="border border-bege-escuro/25 px-2 py-1 text-[9px] uppercase"
                >
                  ← Propriedades da sala
                </button>
              )}
              {selectedObjectId &&
                !room.objects.some((o) => o.id === selectedObjectId) && (
                  <p className="text-xs text-bege-escuro/60">
                    Selecione um elemento no mapa para editar.
                  </p>
                )}
              {room.objects
                .filter((o) => o.id === selectedObjectId)
                .map((o) => (
                  <div
                    key={o.id}
                    className="space-y-2 border border-bege-escuro/20 p-2"
                  >
                    <div className="flex justify-between text-[10px] uppercase">
                      <span>{TYPE_NAMES[o.type]}</span>
                      <button
                        onClick={() => {
                          editRoom(room.id, (r) => ({
                            ...r,
                            objects: r.objects.filter((a) => a.id !== o.id),
                          }));
                          setSelectedObjectId("");
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <input
                      value={o.title}
                      onChange={(e) =>
                        editObject(room.id, o.id, (a) => ({
                          ...a,
                          title: e.target.value,
                        }))
                      }
                      className="w-full border border-bege-escuro/20 bg-[#1d1020] p-2 text-xs"
                      placeholder="Título"
                    />
                    <div className="space-y-2 border border-bege-escuro/20 bg-[#1d1020]/50 p-2">
                      <p className="text-[9px] uppercase tracking-widest text-bege-escuro/70">
                        Imagem e posição
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {(["x", "y"] as const).map((f) => (
                          <label key={f} className="text-[9px]">
                            {f.toUpperCase()}%
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={o[f]}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  [f]: Number(e.target.value),
                                }))
                              }
                              className="w-full bg-[#1d1020] p-1"
                            />
                          </label>
                        ))}
                      </div>
                      {o.type === "character" && (
                        <>
                          <p className="text-[9px] text-bege-escuro/60">
                            Também pode arrastar a imagem diretamente no mapa.
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {(["width", "height"] as const).map((field) => (
                              <label key={field} className="text-[9px]">
                                {field === "width" ? "Largura" : "Altura"} (%)
                                <input
                                  type="number"
                                  min="1"
                                  max="100"
                                  value={
                                    o[field] ?? (field === "width" ? 12 : 28)
                                  }
                                  onChange={(e) =>
                                    editObject(room.id, o.id, (a) => ({
                                      ...a,
                                      [field]: Number(e.target.value),
                                    }))
                                  }
                                  className="w-full bg-[#1d1020] p-1"
                                />
                              </label>
                            ))}
                          </div>
                        </>
                      )}
                      <MillieImageUpload
                        label={
                          o.type === "portal"
                            ? "Imagem do portal (opcional)"
                            : o.type === "character"
                              ? "Imagem de corpo inteiro"
                              : "Imagem"
                        }
                        value={o.image}
                        onChange={(url) =>
                          editObject(room.id, o.id, (a) => ({
                            ...a,
                            image: url || undefined,
                          }))
                        }
                        aspectRatio={
                          o.type === "character" ? "portrait" : "square"
                        }
                      />
                      {o.type === "character" && (
                        <MillieImageUpload
                          label="Retrato do diálogo · rosto e tronco"
                          value={o.speakerImage}
                          onChange={() => {}}
                          aspectRatio="portrait"
                          portraitCrop={{
                            value: o.speakerImage,
                            onChange: (url) =>
                              editObject(room.id, o.id, (a) => ({
                                ...a,
                                speakerImage: url || undefined,
                              })),
                            shape: "rectangle",
                            cropRatio: "portrait",
                            saveOriginal: false,
                            sourceImage:
                              assets.characters.find(
                                (c) => c.id === o.characterId,
                              )?.image ?? o.image,
                            cropRequestId: speakerCropRequest,
                          }}
                        />
                      )}
                    </div>
                    <textarea
                      value={o.description ?? ""}
                      onChange={(e) =>
                        editObject(room.id, o.id, (a) => ({
                          ...a,
                          description: e.target.value,
                        }))
                      }
                      className="min-h-16 w-full border border-bege-escuro/20 bg-[#1d1020] p-2 text-xs"
                      placeholder={
                        o.type === "scene"
                          ? "Narração mostrada automaticamente na primeira entrada na sala"
                          : "Texto ao encontrar"
                      }
                    />
                    {o.type === "character" && (
                      <div className="space-y-2">
                        <p className="text-[9px] uppercase tracking-widest text-bege-escuro/60">
                          Opções de conversa e afinidade
                        </p>
                        {(o.options ?? []).map((option, index) => (
                          <div
                            key={option.id}
                            className="space-y-1 border border-bege-escuro/15 p-2"
                          >
                            <input
                              value={option.label}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  options: a.options?.map((item, i) =>
                                    i === index
                                      ? { ...item, label: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="O que o jogador pode dizer/fazer"
                              className="w-full bg-[#1d1020] p-2 text-xs"
                            />
                            <textarea
                              value={option.resultText ?? ""}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  options: a.options?.map((item, i) =>
                                    i === index
                                      ? { ...item, resultText: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="Resposta do personagem (opcional)"
                              className="w-full bg-[#1d1020] p-2 text-xs"
                            />
                            <div className="grid grid-cols-2 gap-1">
                              <select
                                value={option.affinityCharacterId ?? ""}
                                onChange={(e) =>
                                  editObject(room.id, o.id, (a) => ({
                                    ...a,
                                    options: a.options?.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            affinityCharacterId:
                                              e.target.value || undefined,
                                          }
                                        : item,
                                    ),
                                  }))
                                }
                                className="w-full bg-[#1d1020] p-2 text-xs"
                              >
                                <option value="">
                                  Sem mudança de afinidade
                                </option>
                                {assets.characters.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    Afinidade com {c.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                placeholder="Alteração (+ ou -)"
                                value={option.affinityDelta ?? ""}
                                onChange={(e) =>
                                  editObject(room.id, o.id, (a) => ({
                                    ...a,
                                    options: a.options?.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            affinityDelta: e.target.value
                                              ? Number(e.target.value)
                                              : undefined,
                                          }
                                        : item,
                                    ),
                                  }))
                                }
                                className="bg-[#1d1020] p-2 text-xs"
                              />
                            </div>
                          </div>
                        ))}
                        <button
                          onClick={() =>
                            editObject(room.id, o.id, (a) => ({
                              ...a,
                              options: [
                                ...(a.options ?? []),
                                {
                                  id: crypto.randomUUID(),
                                  label: "Nova escolha",
                                },
                              ],
                            }))
                          }
                          className="border border-bege-escuro/20 px-2 py-1 text-[9px] uppercase"
                        >
                          + Escolha de conversa
                        </button>
                      </div>
                    )}
                    {o.type === "scene" ? (
                      <p className="text-[9px] text-bege-escuro/60">
                        A narração aparece automaticamente na primeira entrada
                        do grupo nesta sala.
                      </p>
                    ) : (
                      <label className="flex items-center gap-2 text-[10px]">
                        <input
                          type="checkbox"
                          disabled={o.type === "item"}
                          checked={
                            o.type === "item" || o.discoveredOnce !== false
                          }
                          onChange={(e) =>
                            editObject(room.id, o.id, (a) => ({
                              ...a,
                              discoveredOnce: e.target.checked,
                            }))
                          }
                        />{" "}
                        Sumir após descoberta
                      </label>
                    )}
                    {o.type === "character" && (
                      <select
                        value={o.characterId ?? ""}
                        onChange={(e) => {
                          const c = assets.characters.find(
                            (a) => a.id === e.target.value,
                          );
                          editObject(room.id, o.id, (a) => ({
                            ...a,
                            characterId: c?.id,
                            image: c?.image ?? a.image,
                            speakerImage: c?.portraitImage ?? undefined,
                            title: c?.name ?? a.title,
                          }));
                          if (c?.image)
                            setSpeakerCropRequest((request) => request + 1);
                        }}
                        className="w-full bg-[#1d1020] p-2 text-xs"
                      >
                        <option value="">
                          Personagem da campanha (ou envie imagem)
                        </option>
                        {assets.characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} · {c.category}
                          </option>
                        ))}
                      </select>
                    )}
                    {o.type === "item" && (
                      <select
                        value={o.inventoryItemId ?? ""}
                        onChange={(e) =>
                          editObject(room.id, o.id, (a) => ({
                            ...a,
                            inventoryItemId: e.target.value || undefined,
                            ...(assets.items.find(
                              (i) => i.id === e.target.value,
                            )?.image
                              ? {
                                  image:
                                    assets.items.find(
                                      (i) => i.id === e.target.value,
                                    )?.image ?? undefined,
                                }
                              : {}),
                          }))
                        }
                        className="w-full bg-[#1d1020] p-2 text-xs"
                      >
                        <option value="">
                          Selecionar item do estoque do Mestre
                        </option>
                        {assets.items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} · {i.category}
                          </option>
                        ))}
                      </select>
                    )}
                    {o.type === "portal" && (
                      <>
                        <div className="space-y-2 rounded border border-violet-300/20 bg-violet-950/15 p-2">
                          <p className="text-[9px] uppercase tracking-widest text-bege-escuro/70">
                            Estado do portal
                          </p>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { id: "active", label: "Ativo", glyph: "✧" },
                                {
                                  id: "inactive",
                                  label: "Inativo",
                                  glyph: "◌",
                                },
                                {
                                  id: "blocked",
                                  label: "Bloqueado",
                                  glyph: "🔒",
                                },
                              ] as const
                            ).map((state) => (
                              <button
                                key={state.id}
                                type="button"
                                onClick={() =>
                                  editObject(room.id, o.id, (a) => ({
                                    ...a,
                                    portalState: state.id,
                                  }))
                                }
                                className={
                                  (o.portalState ?? "active") === state.id
                                    ? "flex flex-col items-center gap-1 border border-violet-200 bg-violet-500/20 p-2 text-[9px] uppercase text-violet-100"
                                    : "flex flex-col items-center gap-1 border border-bege-escuro/20 p-2 text-[9px] uppercase text-bege-escuro/60"
                                }
                              >
                                {state.glyph}
                                <span>{state.label}</span>
                              </button>
                            ))}
                          </div>
                          <label className="block text-[9px] uppercase">
                            Forma
                            <select
                              value={o.portalStyle ?? "arch"}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  portalStyle: e.target
                                    .value as MapObject["portalStyle"],
                                }))
                              }
                              className="mt-1 w-full bg-[#1d1020] p-2 text-xs normal-case"
                            >
                              <option value="arch">Arco</option>
                              <option value="rune-circle">
                                Círculo rúnico
                              </option>
                              <option value="mirror">Espelho</option>
                              <option value="rift">Fenda</option>
                            </select>
                          </label>
                          <p className="text-[9px] text-bege-escuro/60">
                            A imagem personalizada abaixo substitui a arte
                            padrão do portal.
                          </p>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[10px]">
                          <label>
                            Nível
                            <input
                              type="number"
                              min="1"
                              value={normalizeAccess(o.access).level ?? ""}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  access: {
                                    ...normalizeAccess(a.access),
                                    level: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  },
                                }))
                              }
                              className="w-full bg-[#1d1020] p-2"
                            />
                          </label>
                          <label>
                            Código
                            <input
                              value={normalizeAccess(o.access).code ?? ""}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  access: {
                                    ...normalizeAccess(a.access),
                                    code: e.target.value || undefined,
                                  },
                                }))
                              }
                              className="w-full bg-[#1d1020] p-2"
                            />
                          </label>
                          <label>
                            Item
                            <select
                              value={normalizeAccess(o.access).itemId ?? ""}
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  access: {
                                    ...normalizeAccess(a.access),
                                    itemId: e.target.value || undefined,
                                  },
                                }))
                              }
                              className="w-full bg-[#1d1020] p-2"
                            >
                              <option value="">Nenhum</option>
                              {assets.allItems.map((i) => (
                                <option key={i.id} value={i.id}>
                                  {i.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-[10px]">
                            Afinidade
                            <select
                              value={
                                normalizeAccess(o.access).affinityCharacterId ??
                                ""
                              }
                              onChange={(e) =>
                                editObject(room.id, o.id, (a) => ({
                                  ...a,
                                  access: {
                                    ...normalizeAccess(a.access),
                                    affinityCharacterId:
                                      e.target.value || undefined,
                                    affinity: e.target.value
                                      ? (normalizeAccess(a.access).affinity ??
                                        1)
                                      : undefined,
                                  },
                                }))
                              }
                              className="w-full bg-[#1d1020] p-2"
                            >
                              <option value="">Nenhuma</option>
                              {assets.characters.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {normalizeAccess(o.access).affinityCharacterId && (
                            <label className="text-[10px]">
                              Mínimo
                              <input
                                type="number"
                                min="1"
                                value={normalizeAccess(o.access).affinity ?? ""}
                                onChange={(e) =>
                                  editObject(room.id, o.id, (a) => ({
                                    ...a,
                                    access: {
                                      ...normalizeAccess(a.access),
                                      affinity: e.target.value
                                        ? Number(e.target.value)
                                        : undefined,
                                    },
                                  }))
                                }
                                className="w-full bg-[#1d1020] p-2"
                              />
                            </label>
                          )}
                        </div>
                        <p className="text-xs text-bege-medio">
                          Conexão:{" "}
                          {assets.maps.find((m) => m.id === o.targetMapId)
                            ?.name ?? "selecione o mapa"}{" "}
                          →{" "}
                          {assets.maps
                            .find((m) => m.id === o.targetMapId)
                            ?.rooms.find((r) => r.id === o.targetRoomId)
                            ?.name ?? "selecione a sala"}
                        </p>
                        <select
                          value={o.targetMapId ?? ""}
                          onChange={(e) =>
                            editObject(room.id, o.id, (a) => ({
                              ...a,
                              targetMapId: e.target.value,
                              targetRoomId: undefined,
                            }))
                          }
                          className="w-full bg-[#1d1020] p-2 text-xs"
                        >
                          <option value="">Mapa de destino</option>
                          {assets.maps
                            .filter(
                              (m) =>
                                m.id !== id && m.isPublished && !m.isEditing,
                            )
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                        </select>
                        <select
                          value={o.targetRoomId ?? ""}
                          onChange={(e) =>
                            editObject(room.id, o.id, (a) => ({
                              ...a,
                              targetRoomId: e.target.value,
                            }))
                          }
                          className="w-full bg-[#1d1020] p-2 text-xs"
                        >
                          <option value="">Sala de destino</option>
                          {assets.maps
                            .find((m) => m.id === o.targetMapId)
                            ?.rooms.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                      </>
                    )}
                  </div>
                ))}
              <section className="border-t border-bege-escuro/20 pt-3">
                <h3 className="font-title text-xs uppercase tracking-widest">
                  Descobertas do grupo ({discoveries.length})
                </h3>
                <div className="mt-2 max-h-36 space-y-1 overflow-auto">
                  {discoveries.map((d) => (
                    <p
                      key={d.objectId}
                      className="text-[10px] text-bege-escuro/70"
                    >
                      {d.title}
                      {d.itemName ? ` · ${d.itemName}` : ""}
                      {d.foundBy ? ` · ${d.foundBy}` : ""}
                    </p>
                  ))}
                </div>
                {editing && discoveries.length > 0 && (
                  <button
                    onClick={() => void resetDiscoveries()}
                    className="mt-2 border border-bege-escuro/30 px-2 py-1 text-[10px] uppercase"
                  >
                    Redefinir descobertas
                  </button>
                )}
              </section>
              {rooms.length > 1 && (
                <button
                  onClick={() => {
                    const next = rooms
                      .filter((r) => r.id !== room.id)
                      .map((r) => ({
                        ...r,
                        connections: r.connections.filter(
                          (c) => c.roomId !== room.id,
                        ),
                      }));
                    setRooms(next);
                    setSelected(next[0]?.id ?? "");
                  }}
                  className="flex items-center gap-2 text-xs text-red-300"
                >
                  <Trash2 size={13} /> Excluir sala
                </button>
              )}
            </>
          )}
          {editing && preview && (
            <p className="text-xs text-bege-escuro/70">
              Prévia do jogador: você pode selecionar elementos e editar suas
              propriedades aqui. A aparência do mapa continua igual à do
              jogador.
            </p>
          )}
          {!editing && (
            <div>
              <p className="text-xs text-bege-escuro/70">
                {room?.class
                  ? "Aula configurada. O Mestre pode iniciar ou encerrar a sessão pelo Campaign Orb quando o grupo estiver nesta sala."
                  : "Mapa liberado para exploração."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
