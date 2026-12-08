import { PageCorner } from '@/componentes/ui/PageCorners'
import Image from 'next/image'
import type { GrimoireAffinity } from '@/lib/types/grimoire'
import { AFFINITY_STAGES } from '@/lib/types/grimoire'
import { ELEMENT_BAR_COLORS, ELEMENT_ICON_PATHS, ELEMENT_NAMES, ELEMENT_TEXT_COLORS } from '@/lib/catalogs'

const normalizeElement = (element: string) => element.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

export function AffinityPanel({ affinities }: { affinities: GrimoireAffinity[] }) {
  return <details open className="relative self-start overflow-hidden rounded-xl border border-bege-medio/30 bg-roxo-escuro/75 p-7 2xl:sticky 2xl:top-24">
    <summary className="relative z-10 mb-4 cursor-pointer list-none border-b border-bege-medio/25 pb-3 font-title text-xl">Afinidades</summary>
    <PageCorner position="top-left" className="z-0 h-14 w-14 opacity-80 md:h-19 md:w-19" />
    <PageCorner position="top-right" className="z-0 h-14 w-14 opacity-80 md:h-19 md:w-19" />
    <PageCorner position="bottom-left" className="z-0 h-14 w-14 opacity-80 md:h-19 md:w-19" />
    <PageCorner position="bottom-right" className="z-0 h-14 w-14 opacity-80 md:h-19 md:w-19" />
    {affinities.length === 0 ? <p className="relative z-10 text-sm text-bege-medio/75">Nenhuma afinidade registrada ainda.</p> : <ul className="relative z-10 space-y-3">
      {affinities.map(affinity => {
        const elementKey = normalizeElement(affinity.element)
        const icon = ELEMENT_ICON_PATHS[elementKey]
        const progress = Math.min(100, Math.max(0, affinity.stageXp / 10))
        const level = Math.min(10, Math.floor(Math.max(0, affinity.stageXp) / 100) || 1)
        return <li key={affinity.id} className="rounded-lg bg-[#24162d]/75 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1">
<div className="flex items-center gap-2">
 
  {icon && <Image src={icon} alt="" width={28} height={28} className="object-contain" />}

  <span className={`font-title text-lg ${ELEMENT_TEXT_COLORS[elementKey] ?? 'text-bege-claro'}`}>
    {ELEMENT_NAMES[elementKey] ?? affinity.element}
  </span>
</div>
            <span className="text-[10px] uppercase tracking-widest text-bege-medio">{AFFINITY_STAGES[affinity.stage - 1] ?? 'Estágio não definido'}</span></div>
          <p className="mt-1 text-xs text-bege-claro/65">Nível {level} · Rank racial {affinity.racialRank ?? '—'}</p>
          <div className="mt-2 flex justify-between gap-2 text-[11px] text-bege-medio"><span>{Math.max(0, affinity.stageXp)} / 1.000 XP</span><span>{Math.max(0, 1_000 - affinity.stageXp)} para avançar</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/40"><div className={`h-full rounded-full ${ELEMENT_BAR_COLORS[elementKey] ?? 'bg-bege-medio'}`} style={{ width: `${progress}%` }}/></div>
        </li>
      })}
    </ul>}
  </details>
}
