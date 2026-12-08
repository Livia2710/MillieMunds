"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import MillieSelect from "@/componentes/ui/MillieSelect";
import MillieImageUpload from "@/componentes/ui/MillieImageUpload";
import { PrimaryButton } from "@/componentes/PrimaryButton";
import { WORLD_COVER_COLORS, DEFAULT_WORLD_COVER_COLOR } from "@/lib/types/world";
import { getWorldForEditor, updateWorld } from "@/app/actions/world";
import { useToast } from "@/componentes/ui/ToastProvider";

type ChapterDraft = { title: string; content: string };

type WorldToEdit = {
  id: string;
  name: string;
  description: string | null;
  coverColor: string | null;
  coverImage?: string | null;
  chapters?: { title: string; content: string }[];
};

type Props = { isOpen: boolean; onClose: () => void; world: WorldToEdit | null };

const colorOptions = WORLD_COVER_COLORS.map((c) => ({ value: c.value, label: c.label }));

export default function EditarMundoModal({ isOpen, onClose, world }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(world?.name ?? "");
  const [description, setDescription] = useState(world?.description ?? "");
  const [coverColor, setCoverColor] = useState((world?.coverColor as typeof DEFAULT_WORLD_COVER_COLOR) ?? DEFAULT_WORLD_COVER_COLOR);
  const [coverImage, setCoverImage] = useState(world?.coverImage ?? "");
  const [chapters, setChapters] = useState<ChapterDraft[]>(world?.chapters?.length ? world.chapters : [{ title: "", content: "" }]);
  const [error, setError] = useState("");
  const [isLoadingChapters, setIsLoadingChapters] = useState(false);

  useEffect(() => {
    if (!isOpen || !world) return;
    let cancelled = false;
    setIsLoadingChapters(true);
    getWorldForEditor(world.id).then((fullWorld) => {
      if (!cancelled && fullWorld) setChapters(fullWorld.chapters.map(({ title, content }) => ({ title, content })));
    }).catch(() => {
      if (!cancelled) setError("Não foi possível carregar os capítulos do mundo.");
    }).finally(() => {
      if (!cancelled) setIsLoadingChapters(false);
    });
    return () => { cancelled = true; };
  }, [isOpen, world]);



  function addChapter() { setChapters((p) => [...p, { title: "", content: "" }]); }
  function removeChapter(i: number) { setChapters((p) => p.filter((_, idx) => idx !== i)); }
  function updateChapter(i: number, field: keyof ChapterDraft, value: string) {
    setChapters((p) => p.map((ch, idx) => (idx === i ? { ...ch, [field]: value } : ch)));
  }

  function handleClose() { setError(""); onClose(); }

  function handleSubmit() {
    if (!world || isLoadingChapters) return;
    if (!name.trim()) { setError("Nome é obrigatório."); return; }
    setError("");
    startTransition(async () => {
      try {
        await updateWorld(world.id, { name: name.trim(), description: description.trim(), coverColor, coverImage, chapters });
        router.refresh();
        toast.success("Mundo atualizado com sucesso.");
        handleClose();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Erro ao editar mundo.";
        setError(message);
        toast.error(message);
      }
    });
  }

  return (
    <MillieModal isOpen={isOpen} onClose={handleClose} title="Editar Mundo" maxWidth="max-w-2xl">
      <div className="space-y-5">
        <MillieInput label="Nome do Mundo" value={name} onChange={(e) => setName(e.target.value)} />
        <MillieTextarea label="Descrição" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />

        <div className="flex items-end gap-3">
          <div className="flex-1">
            <MillieSelect label="Cor da Capa" options={colorOptions} value={coverColor}
              onChange={(e) => setCoverColor(e.target.value as typeof coverColor)} />
          </div>
          <div className="mb-0.5 h-10 w-10 shrink-0 border border-bege-escuro/40" style={{ backgroundColor: coverColor }} />
        </div>

        <MillieImageUpload label="Imagem de capa (opcional)" value={coverImage} onChange={setCoverImage} aspectRatio="card" />

        <div>
          <div className="mb-3 flex items-center justify-between">
            <span className="font-title text-[10px] uppercase tracking-[0.2em] text-bege-escuro">Capítulos</span>
            <button onClick={addChapter} className="flex items-center gap-1.5 font-title text-[10px] uppercase tracking-widest text-bege-medio/60 hover:text-bege-claro">
              <Plus size={12} /> Adicionar
            </button>
          </div>
          <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
            {chapters.map((ch, i) => (
              <div key={i} className="border border-bege-escuro/20 bg-roxo-escuro/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-title text-[10px] uppercase tracking-widest text-bege-medio/50">Capítulo {i + 1}</span>
                  {chapters.length > 1 && (
                    <button onClick={() => removeChapter(i)} className="text-bege-medio/40 hover:text-red-400"><Trash2 size={12} /></button>
                  )}
                </div>
                <div className="space-y-3">
                  <MillieInput placeholder="Título" value={ch.title} onChange={(e) => updateChapter(i, "title", e.target.value)} />
                  <MillieTextarea placeholder="Conteúdo..." rows={3} value={ch.content} onChange={(e) => updateChapter(i, "content", e.target.value)} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex justify-end gap-3 border-t border-bege-escuro/20 pt-4">
          <button onClick={handleClose} className="font-title text-xs uppercase tracking-widest text-bege-medio/50 hover:text-bege-claro">Cancelar</button>
          <PrimaryButton onClick={handleSubmit} disabled={isPending}>{isPending ? "Salvando..." : "Salvar Alterações"}</PrimaryButton>
        </div>
      </div>
    </MillieModal>
  );
}
