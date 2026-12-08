"use client";

import { INVENTORY_RARITIES as RARITY_OPTIONS } from "@/lib/catalogs";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import ChapterEditor from "@/componentes/modais/ChapterEditor";
import ModalFormActions from "@/componentes/modais/ModalFormActions";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import MillieSelect from "@/componentes/ui/MillieSelect";
import { WORLD_COVER_COLORS, DEFAULT_WORLD_COVER_COLOR } from "@/lib/types/world";
import type { InventoryRarity } from "@/lib/types/inventory";
import { createInventoryItem } from "@/app/actions/inventory";
import MillieImageUpload from "../ui/MillieImageUpload";
import { useToast } from "@/componentes/ui/ToastProvider";

type Props = { isOpen: boolean; onClose: () => void }
type ChapterDraft = { title: string; content: string }

const COVER_TYPE_OPTIONS = [{ value: "color", label: "Cor sólida" }, { value: "image", label: "Imagem" }]
const colorOptions = WORLD_COVER_COLORS.map((c) => ({ value: c.value, label: c.label }))

export default function CriarLivroModal({ isOpen, onClose }: Props) {
  const router = useRouter()
  const toast = useToast()
  const [isPending, startTransition] = useTransition()
  const [name, setName] = useState("")
  const [author, setAuthor] = useState("")
  const [rarity, setRarity] = useState<InventoryRarity>("comum")
  const [worldSlug, setWorldSlug] = useState("")
  const [coverType, setCoverType] = useState<"color" | "image">("color")
  const [coverColor, setCoverColor] = useState(DEFAULT_WORLD_COVER_COLOR)
  const [coverImage, setCoverImage] = useState("")
  const [chapters, setChapters] = useState<ChapterDraft[]>([{ title: "Introdução", content: "" }])
  const [error, setError] = useState("")



  function handleClose() {
    setName(""); setAuthor(""); setRarity("comum"); setWorldSlug("")
    setCoverType("color"); setCoverColor(DEFAULT_WORLD_COVER_COLOR)
    setCoverImage(""); setChapters([{ title: "Introdução", content: "" }]); setError(""); onClose()
  }

  function handleSubmit(openEditor = false) {
    if (!name.trim()) { setError("Nome é obrigatório."); return }
    const editorTab = openEditor ? window.open("about:blank", "_blank") : null
    setError("")
    startTransition(async () => {
      try {
        const itemId = await createInventoryItem({
          name: name.trim(), category: "livro", rarity, isDraft: openEditor,
          quantity: 1, worldSlug, author,
          coverType, coverColor: coverType === "color" ? coverColor : undefined,
          coverImage: coverType === "image" ? coverImage : undefined,
          chapters,
        })
        if (editorTab) editorTab.location.href = `/mestre/editor/book/${itemId}`
        router.refresh()
        toast.success("Livro criado com sucesso.")
        handleClose()
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Erro ao criar livro."
        setError(message)
        toast.error(message)
      }
    })
  }

  return (
    <MillieModal isOpen={isOpen} onClose={handleClose} title="Criar Livro" maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <MillieInput label="Título" placeholder="Ex: O Grimório das Sombras" value={name} onChange={(e) => setName(e.target.value)} />
          <MillieInput label="Autor (opcional)" placeholder="Ex: Arquimago Valdris" value={author} onChange={(e) => setAuthor(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MillieSelect label="Raridade" options={RARITY_OPTIONS} value={rarity} onChange={(e) => setRarity(e.target.value as InventoryRarity)} />
          <MillieInput label="Mundo de Origem" placeholder="Ex: Umbra" value={worldSlug} onChange={(e) => setWorldSlug(e.target.value)} />
        </div>

        <div className="space-y-3 border border-bege-escuro/20 bg-roxo-escuro/30 p-4">
          <MillieSelect label="Tipo de Capa" options={COVER_TYPE_OPTIONS} value={coverType} onChange={(e) => setCoverType(e.target.value as "color" | "image")} />
          {coverType === "color" ? (
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <MillieSelect label="Cor da Capa" options={colorOptions} value={coverColor} onChange={(e) => setCoverColor(e.target.value as typeof coverColor)} />
              </div>
              <div className="mb-0.5 h-10 w-10 shrink-0 border border-bege-escuro/40" style={{ backgroundColor: coverColor }} />
            </div>
          ) : (
            <MillieImageUpload label="Imagem da Capa" value={coverImage} onChange={setCoverImage} aspectRatio="card"/>
          )}
        </div>

        <ChapterEditor chapters={chapters} onChange={setChapters} maxHeight="max-h-56" />

        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalFormActions onCancel={handleClose} busy={isPending} primaryLabel="Criar rapidamente" pendingPrimaryLabel="Criando..." onPrimary={() => handleSubmit(false)} secondary={{ label: "Criar e abrir editor", pendingLabel: "Salvando...", onClick: () => handleSubmit(true) }} />
      </div>
    </MillieModal>
  )
}
