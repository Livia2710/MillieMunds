"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import ChapterEditor from "@/componentes/modais/ChapterEditor";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import MillieSelect from "@/componentes/ui/MillieSelect";
import MillieImageUpload from "@/componentes/ui/MillieImageUpload";
import { WORLD_COVER_COLORS, DEFAULT_WORLD_COVER_COLOR } from "@/lib/types/world";
import { getWorldForEditor, updateWorld } from "@/app/actions/world";
import { useToast } from "@/componentes/ui/ToastProvider";
import ModalFormActions from "@/componentes/modais/ModalFormActions";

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

        <ChapterEditor chapters={chapters} onChange={setChapters} maxHeight="max-h-64" />

        {error && <p className="text-xs text-red-500">{error}</p>}

        <ModalFormActions onCancel={handleClose} busy={isPending || isLoadingChapters} primaryLabel="Salvar Alterações" pendingPrimaryLabel="Salvando..." onPrimary={handleSubmit} />
      </div>
    </MillieModal>
  );
}
