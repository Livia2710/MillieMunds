"use client"

import { Plus, Trash2 } from "lucide-react"
import MillieInput from "@/componentes/ui/MillieInput"
import MillieTextarea from "@/componentes/ui/MillieTextarea"

export type ChapterDraft = { title: string; content: string }

type Props = { chapters: ChapterDraft[]; onChange: (chapters: ChapterDraft[]) => void; maxHeight: "max-h-56" | "max-h-64" }

export default function ChapterEditor({ chapters, onChange, maxHeight }: Props) {
  const addChapter = () => onChange([...chapters, { title: "", content: "" }])
  const removeChapter = (index: number) => onChange(chapters.filter((_, itemIndex) => itemIndex !== index))
  const updateChapter = (index: number, field: keyof ChapterDraft, value: string) => onChange(chapters.map((chapter, itemIndex) => itemIndex === index ? { ...chapter, [field]: value } : chapter))

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <span className="font-title text-[10px] uppercase tracking-[0.2em] text-bege-escuro">Capítulos</span>
        <button onClick={addChapter} className="flex items-center gap-1.5 font-title text-[10px] uppercase tracking-widest text-bege-medio/60 hover:text-bege-claro">
          <Plus size={12} /> Adicionar
        </button>
      </div>
      <div className={`${maxHeight} space-y-3 overflow-y-auto pr-1`}>
        {chapters.map((chapter, index) => (
          <div key={index} className="border border-bege-escuro/20 bg-roxo-escuro/40 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-title text-[10px] uppercase tracking-widest text-bege-medio/50">Capítulo {index + 1}</span>
              {chapters.length > 1 && <button onClick={() => removeChapter(index)} className="text-bege-medio/40 hover:text-red-400"><Trash2 size={12} /></button>}
            </div>
            <div className="space-y-3">
              <MillieInput placeholder="Título" value={chapter.title} onChange={(event) => updateChapter(index, "title", event.target.value)} />
              <MillieTextarea placeholder="Conteúdo..." rows={3} value={chapter.content} onChange={(event) => updateChapter(index, "content", event.target.value)} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
