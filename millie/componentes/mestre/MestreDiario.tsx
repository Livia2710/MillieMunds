"use client";

import { useEffect, useState } from "react";
import { getMasterCampaignEvents } from "@/app/actions/campaign-events";
import { Empty, SectionTitle } from "./MestreUI";

type DiaryData = Awaited<ReturnType<typeof getMasterCampaignEvents>>;

export default function MestreDiario({ eventVersion }: { eventVersion: string | null }) {
  const [data, setData] = useState<DiaryData | null>(null);
  const [page, setPage] = useState(1);
  const [playerId, setPlayerId] = useState("");
  const [loading, setLoading] = useState(true);
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 20)));

  useEffect(() => {
    let current = true;
    getMasterCampaignEvents(page, playerId)
      .then((result) => { if (current) setData(result) })
      .finally(() => { if (current) setLoading(false) });
    return () => { current = false };
  }, [eventVersion, page, playerId]);

  return (
    <section className="space-y-4">
      <SectionTitle icon={null} label="Diário da campanha" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-bege-escuro/60">Histórico de progressão e ações dos jogadores.</p>
        <label className="text-[10px] uppercase tracking-widest text-bege-escuro/60">
          Filtrar jogador
          <select value={playerId} onChange={(event) => { setPlayerId(event.target.value); setPage(1) }} className="ml-2 border border-bege-escuro/25 bg-roxo-escuro px-2 py-1 text-xs normal-case text-bege-claro">
            <option value="">Todos</option>
            {data?.players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
          </select>
        </label>
      </div>
      <div className="border-y border-bege-escuro/15">
        {loading && !data ? <p className="py-6 text-center text-xs text-bege-escuro/50">Carregando diário…</p>
          : !data?.events.length ? <Empty label="Ainda não há acontecimentos registrados." />
            : data.events.map((event) => <article key={event.id} className="border-b border-bege-escuro/10 px-3 py-3 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-sm text-bege-claro">{event.summary}</p>
                <time className="shrink-0 text-[10px] text-bege-escuro/50">{new Date(event.createdAt).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Sao_Paulo" })}</time>
              </div>
              <p className="mt-1 text-[10px] text-bege-escuro/50">{event.playerName}{event.characterName ? ` · ${event.characterName}` : ""}</p>
            </article>)}
      </div>
      <div className="flex items-center justify-between text-xs text-bege-escuro/60">
        <span>{data?.total ?? 0} acontecimento(s)</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="border border-bege-escuro/20 px-3 py-1 disabled:opacity-40">Anterior</button>
          <span>{page} / {pageCount}</span>
          <button type="button" disabled={page >= pageCount || loading} onClick={() => setPage((value) => value + 1)} className="border border-bege-escuro/20 px-3 py-1 disabled:opacity-40">Próxima</button>
        </div>
      </div>
    </section>
  );
}
