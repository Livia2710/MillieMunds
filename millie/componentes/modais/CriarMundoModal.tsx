"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import MillieImageUpload from "@/componentes/ui/MillieImageUpload";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import ChapterEditor from "@/componentes/modais/ChapterEditor";
import ModalFormActions from "@/componentes/modais/ModalFormActions";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import MillieSelect from "@/componentes/ui/MillieSelect";
import { WORLD_COVER_COLORS, DEFAULT_WORLD_COVER_COLOR } from "@/lib/types/world";
import { createWorld } from "@/app/actions/world";
import { useToast } from "@/componentes/ui/ToastProvider";

type Props = { isOpen: boolean; onClose: () => void }
type ChapterDraft = { title: string; content: string }

const colorOptions = WORLD_COVER_COLORS.map((c) => ({ value: c.value, label: c.label }))

export default function CriarMundoModal({ isOpen, onClose }: Props) {
  const router = useRouter()
  const toast = useToast()
  const [isPending, startTransition] = useTransition()
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [coverColor, setCoverColor] = useState(DEFAULT_WORLD_COVER_COLOR)
  const [coverImage, setCoverImage] = useState("")
  const [chapters, setChapters] = useState<ChapterDraft[]>([{ title: "Introdução", content: "" }])
  const [error, setError] = useState("")



  function handleClose() {
    setName(""); setDescription(""); setCoverColor(DEFAULT_WORLD_COVER_COLOR)
    setCoverImage(""); setChapters([{ title: "Introdução", content: "" }]); setError(""); onClose()
  }

  function handleSubmit(openEditor = false) {
    if (!name.trim()) { setError("Nome é obrigatório."); return }
    const editorTab = openEditor ? window.open("about:blank", "_blank") : null
    setError("")
    startTransition(async () => {
      try {
        const worldId = await createWorld({ name: name.trim(), description: description.trim(), coverColor, coverImage, chapters, isDraft: openEditor })
        if (editorTab) editorTab.location.href = `/mestre/editor/world/${worldId}`
        router.refresh()
        toast.success("Mundo criado com sucesso.")
        handleClose()
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Erro ao criar mundo."
        setError(message)
        toast.error(message)
      }
    })
  }

  return (
    <MillieModal isOpen={isOpen} onClose={handleClose} title="Criar Mundo" maxWidth="max-w-2xl">
      <div className="space-y-5">
        <MillieInput label="Nome do Mundo" placeholder="Ex: Aethelgard" value={name} onChange={(e) => setName(e.target.value)} />
        <MillieTextarea label="Descrição" placeholder="Uma breve descrição..." rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />

        <div className="flex items-end gap-3">
          <div className="flex-1">
            <MillieSelect label="Cor da Capa" options={colorOptions} value={coverColor}
              onChange={(e) => setCoverColor(e.target.value as typeof coverColor)} />
          </div>
          <div className="mb-0.5 h-10 w-10 shrink-0 border border-bege-escuro/40" style={{ backgroundColor: coverColor }} />
        </div>

        <MillieImageUpload label="Imagem de capa (opcional)" value={coverImage} onChange={setCoverImage} aspectRatio="card" />

        <ChapterEditor chapters={chapters} onChange={setChapters} maxHeight="max-h-64" />

        {error && <p className="text-xs text-red-500">{error}</p>}

        <ModalFormActions onCancel={handleClose} busy={isPending} primaryLabel="Criar rapidamente" pendingPrimaryLabel="Criando..." onPrimary={() => handleSubmit(false)} secondary={{ label: "Criar e abrir editor", pendingLabel: "Salvando...", onClick: () => handleSubmit(true) }} />
      </div>
    </MillieModal>
  )
}
