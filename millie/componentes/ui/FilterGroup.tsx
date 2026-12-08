import type { ReactNode } from "react"

type Props = { title: string; children: ReactNode; compact?: boolean }

export default function FilterGroup({ title, children, compact = false }: Props) {
  return (
    <div className={compact ? "mb-5" : "mb-6"}>
      <h2 className="mb-3 flex items-center gap-2 font-title text-sm uppercase tracking-[0.16em] text-bege-medio">
        <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-r from-transparent to-bege-medio/40" />
        <span aria-hidden="true" className="text-[9px]">✦</span>{title}<span aria-hidden="true" className="text-[9px]">✦</span>
        <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-l from-transparent to-bege-medio/40" />
      </h2>
      <div className={compact ? "grid grid-cols-2 gap-2 text-bege-medio" : "flex flex-col gap-2 text-bege-medio"}>{children}</div>
    </div>
  )
}
