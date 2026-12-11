"use client";

import { useEffect, useState } from "react";
import { getCampaignAtlasChoices, type CampaignAtlasSelection } from "@/app/actions/campaign";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import { PrimaryButton } from "@/componentes/PrimaryButton";
import { useCampaign } from "@/lib/contexts/CampaignContext";
import { useToast } from "@/componentes/ui/ToastProvider";

type Props = {
  open: boolean;
  onClose: () => void;
};

export default function CriarCampanhaModal({ open, onClose }: Props) {
  const { createCampaign } = useCampaign();
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [atlasChoices, setAtlasChoices] = useState<{ templates: Array<{ id: string; name: string }>; campaigns: Array<{ id: string; name: string; archived: boolean }> }>({ templates: [], campaigns: [] });
  const [atlasMode, setAtlasMode] = useState<CampaignAtlasSelection["mode"]>("empty");
  const [templateIds, setTemplateIds] = useState<string[]>([]);
  const [sourceCampaignId, setSourceCampaignId] = useState("");

  useEffect(() => {
    if (!open) return;
    getCampaignAtlasChoices().then(setAtlasChoices).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os modelos do Atlas.");
    });
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Nome é obrigatório.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      await createCampaign(name.trim(), description.trim(), { mode: atlasMode, templateIds, sourceCampaignId });
      toast.success("Campanha criada com sucesso.");
      setName("");
      setDescription("");
      setAtlasMode("empty");
      setTemplateIds([]);
      setSourceCampaignId("");
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erro ao criar crônica.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <MillieModal isOpen={open} onClose={onClose} title="Criar Crônica">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <MillieInput
          label="Nome da campanha"
          placeholder="As Crônicas do Éter"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <MillieTextarea
          label="Descrição"
          placeholder="Conte sobre esta aventura..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <fieldset className="space-y-2 border-t border-bege-medio/20 pt-4 text-sm">
          <legend className="px-1 text-xs uppercase tracking-wider text-bege-medio">Atlas inicial</legend>
          <label className="flex items-center gap-2"><input type="radio" checked={atlasMode === "empty"} onChange={() => setAtlasMode("empty")} /> Campanha vazia</label>
          <label className="flex items-center gap-2"><input type="radio" checked={atlasMode === "templates"} onChange={() => setAtlasMode("templates")} /> Escolher modelos padrão</label>
          {atlasMode === "templates" && <div className="ml-6 max-h-36 space-y-1 overflow-y-auto text-xs">{atlasChoices.templates.map((template) => <label key={template.id} className="flex items-center gap-2"><input type="checkbox" checked={templateIds.includes(template.id)} onChange={(event) => setTemplateIds((current) => event.target.checked ? [...current, template.id] : current.filter((id) => id !== template.id))} /> {template.name}</label>)}</div>}
          <label className="flex items-center gap-2"><input type="radio" checked={atlasMode === "campaign"} onChange={() => setAtlasMode("campaign")} /> Copiar Atlas de outra campanha minha</label>
          {atlasMode === "campaign" && <select required value={sourceCampaignId} onChange={(event) => setSourceCampaignId(event.target.value)} className="ml-6 w-[calc(100%-1.5rem)] rounded border border-bege-medio/25 bg-roxo-escuro p-2 text-xs"><option value="">Selecionar campanha</option>{atlasChoices.campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}{campaign.archived ? " (arquivada)" : ""}</option>)}</select>}
        </fieldset>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Criando..." : "Criar Campanha"}
        </PrimaryButton>
      </form>
    </MillieModal>
  );
}
