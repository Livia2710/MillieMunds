"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import MillieModal from "@/componentes/ui/MillieModal";
import MillieInput from "@/componentes/ui/MillieInput";
import MillieImageUpload from "@/componentes/ui/MillieImageUpload";
import MillieSelect from "@/componentes/ui/MillieSelect";
import MillieTextarea from "@/componentes/ui/MillieTextarea";
import { PrimaryButton } from "@/componentes/PrimaryButton";
import { updateInventoryItem } from "@/app/actions/inventory";
import { INVENTORY_CATEGORIES, INVENTORY_RARITIES } from "@/lib/catalogs";
import {
  EQUIPMENT_TYPES,
  NATIVE_EQUIPMENT_EFFECTS,
  type ConsumableType,
  type EquipmentEffectRecord,
  type EquipmentSubtype,
  type EquipmentType,
  type InventoryCategory,
  type InventoryRarity,
} from "@/lib/types/inventory";
import { getEquipmentPropertyLimit } from "@/lib/utils/equipment";
import { useToast } from "@/componentes/ui/ToastProvider";

type ItemToEdit = {
  id: string;
  name: string;
  quantity: number;
  image?: string | null;
  category: string;
  rarity: string;
  price?: number;
  worldSlug?: string | null;
  effect?: string | null;
  origin?: string | null;
  forgedBy?: string | null;
  equipmentType?: string | null;
  equipmentSubtype?: string | null;
  equipmentEffects?: unknown;
  consumableType?: string | null;
};

type Props = { isOpen: boolean; onClose: () => void; item: ItemToEdit };
type EffectDraft = Omit<EquipmentEffectRecord, "id">;

const SUBTYPES: Record<EquipmentType, { value: EquipmentSubtype; label: string }[]> = {
  arma: [
    { value: "corpo_a_corpo", label: "Corpo a corpo" }, { value: "leve", label: "Leve" },
    { value: "distancia", label: "À distância" }, { value: "foco_magico", label: "Foco mágico" },
  ],
  armadura: [
    { value: "leve_armadura", label: "Leve" }, { value: "media_armadura", label: "Média" },
    { value: "pesada_armadura", label: "Pesada" },
  ],
  escudo: [], outro: [],
};

export default function EditarItemModal({ isOpen, onClose, item }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [category, setCategory] = useState<InventoryCategory>(item.category as InventoryCategory);
  const [rarity, setRarity] = useState<InventoryRarity>(item.rarity as InventoryRarity);
  const [price, setPrice] = useState(String(item.price ?? 0));
  const [worldSlug, setWorldSlug] = useState(item.worldSlug ?? "");
  const [image, setImage] = useState(item.image ?? "");
  const [origin, setOrigin] = useState(item.origin ?? "");
  const [forgedBy, setForgedBy] = useState(item.forgedBy ?? "");
  const [effect, setEffect] = useState(item.effect ?? "");
  const [consumableType, setConsumableType] = useState<ConsumableType>((item.consumableType as ConsumableType | null) ?? "outro");
  const [equipmentType, setEquipmentType] = useState<EquipmentType>((item.equipmentType as EquipmentType | null) ?? "arma");
  const [equipmentSubtype, setEquipmentSubtype] = useState<EquipmentSubtype>((item.equipmentSubtype as EquipmentSubtype | null) ?? "corpo_a_corpo");
  const [equipmentEffects, setEquipmentEffects] = useState<EffectDraft[]>(Array.isArray(item.equipmentEffects) ? item.equipmentEffects as EffectDraft[] : []);
  const [customName, setCustomName] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [error, setError] = useState("");

  const propertyLimit = equipmentType === "outro" ? 8 : getEquipmentPropertyLimit(rarity);

  function addNativeEffect(rule: string) {
    if (equipmentType === "outro") return;
    const preset = NATIVE_EQUIPMENT_EFFECTS[equipmentType].find((candidate) => candidate.rule === rule);
    if (!preset || equipmentEffects.some((candidate) => candidate.rule === rule) || equipmentEffects.length >= propertyLimit) return;
    setEquipmentEffects((current) => [...current, preset]);
  }

  function addCustomEffect() {
    if (!customName.trim() || !customDescription.trim()) { setError("Preencha o nome e a descrição do efeito personalizado."); return; }
    if (equipmentEffects.length >= propertyLimit) { setError(`Este equipamento permite até ${propertyLimit} propriedade(s).`); return; }
    setEquipmentEffects((current) => [...current, { rule: "custom", name: customName.trim(), description: customDescription.trim() }]);
    setCustomName(""); setCustomDescription(""); setError("");
  }

  function handleSubmit() {
    if (!name.trim()) { setError("Nome é obrigatório."); return; }
    setError("");
    startTransition(async () => {
      try {
        await updateInventoryItem(item.id, {
          name: name.trim(), quantity: Math.max(1, Number(quantity) || 1), image,
          category, rarity, price: Number(price), worldSlug, origin, forgedBy, effect,
          consumableType,
          equipmentType: category === "equipamento" ? equipmentType : undefined,
          equipmentSubtype: category === "equipamento" ? equipmentSubtype : undefined,
          equipmentEffects: category === "equipamento" ? equipmentEffects : undefined,
        });
        router.refresh(); toast.success("Item atualizado com sucesso."); onClose();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Erro ao editar item.";
        setError(message); toast.error(message);
      }
    });
  }

  const categoryOptions = INVENTORY_CATEGORIES.filter((option) => option.value !== "livro");

  return (
    <MillieModal isOpen={isOpen} onClose={onClose} title="Editar Item" maxWidth="max-w-xl">
      <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
        {category === "livro" ? <p className="font-title text-[10px] uppercase tracking-[0.2em] text-bege-escuro">Livro · editado no editor de livros</p> : <MillieSelect label="Categoria" options={categoryOptions} value={category} onChange={(event) => setCategory(event.target.value as InventoryCategory)} />}
        <MillieInput label="Nome" value={name} onChange={(event) => setName(event.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <MillieSelect label="Raridade" options={INVENTORY_RARITIES} value={rarity} onChange={(event) => setRarity(event.target.value as InventoryRarity)} />
          <MillieInput label="Preço em Estilhaços" type="number" min={0} value={price} onChange={(event) => setPrice(event.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MillieInput label="Quantidade" type="number" min={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          <MillieInput label="Mundo de Origem" value={worldSlug} onChange={(event) => setWorldSlug(event.target.value)} />
        </div>
        {category === "equipamento" && <>
          <MillieInput label="Forjado por" value={forgedBy} onChange={(event) => setForgedBy(event.target.value)} />
          <div className="space-y-3 border border-bege-escuro/20 p-3">
            <MillieSelect label="Tipo de equipamento" options={EQUIPMENT_TYPES} value={equipmentType} onChange={(event) => { const next = event.target.value as EquipmentType; setEquipmentType(next); setEquipmentSubtype(SUBTYPES[next][0]?.value ?? "corpo_a_corpo"); }} />
            {SUBTYPES[equipmentType].length > 0 && <MillieSelect label="Subtipo" options={SUBTYPES[equipmentType]} value={equipmentSubtype} onChange={(event) => setEquipmentSubtype(event.target.value as EquipmentSubtype)} />}
            {equipmentType !== "outro" && <div className="space-y-2"><p className="font-title text-[10px] uppercase tracking-widest text-bege-medio">Propriedades nativas</p>{NATIVE_EQUIPMENT_EFFECTS[equipmentType].map((nativeEffect) => <div key={nativeEffect.rule} className="flex items-center justify-between gap-2 border-t border-bege-escuro/10 pt-2"><span className="text-xs"><strong>{nativeEffect.name}</strong><span className="block text-bege-escuro/80">{nativeEffect.description}</span></span><button type="button" disabled={equipmentEffects.some((candidate) => candidate.rule === nativeEffect.rule) || equipmentEffects.length >= propertyLimit} onClick={() => addNativeEffect(nativeEffect.rule)} className="min-h-9 border border-bege-medio/40 px-2 text-[9px] uppercase disabled:opacity-40">Adicionar</button></div>)}</div>}
            <div className="space-y-2 border-t border-bege-escuro/10 pt-3"><p className="font-title text-[10px] uppercase tracking-widest text-bege-medio">Novo efeito personalizado</p><MillieInput label="Nome do efeito" value={customName} onChange={(event) => setCustomName(event.target.value)} /><MillieTextarea label="Descrição do efeito" rows={2} value={customDescription} onChange={(event) => setCustomDescription(event.target.value)} /><button type="button" onClick={addCustomEffect} className="min-h-9 border border-bege-medio/40 px-3 text-[9px] uppercase">Adicionar efeito</button></div>
            {equipmentEffects.length > 0 && <ul className="space-y-2">{equipmentEffects.map((entry, index) => <li key={`${entry.rule}-${entry.name}-${index}`} className="flex items-start justify-between gap-3 border border-bege-escuro/15 p-2 text-xs"><span><strong>{entry.name}</strong> · {entry.description}</span><button type="button" onClick={() => setEquipmentEffects((current) => current.filter((_, currentIndex) => currentIndex !== index))} className="text-red-200">Remover</button></li>)}</ul>}
            <p className="text-[11px] text-bege-escuro/80">Propriedades: {equipmentEffects.length}/{propertyLimit}</p>
          </div>
        </>}
        {category === "consumivel" && <MillieSelect label="Tipo de consumível" options={[{ value: "cura_pv", label: "Poção de cura · PV" }, { value: "cura_pm", label: "Poção de recuperação · PM" }, { value: "outro", label: "Outro consumível" }]} value={consumableType} onChange={(event) => setConsumableType(event.target.value as ConsumableType)} />}
        {category !== "equipamento" && category !== "livro" && <>
          {(category === "consumivel" || category === "ingrediente" || category === "material" || category === "reliquia") && <MillieInput label="Origem" value={origin} onChange={(event) => setOrigin(event.target.value)} />}
          <MillieTextarea label="Descrição" rows={3} value={effect} onChange={(event) => setEffect(event.target.value)} />
        </>}
        <MillieImageUpload label="Imagem" value={image} onChange={setImage} aspectRatio="square" />
        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-3 border-t border-bege-escuro/20 pt-3"><button onClick={onClose} className="font-title text-xs uppercase tracking-widest text-bege-medio/50 hover:text-bege-claro">Cancelar</button><PrimaryButton onClick={handleSubmit} disabled={isPending}>{isPending ? "Salvando..." : "Salvar Alterações"}</PrimaryButton></div>
      </div>
    </MillieModal>
  );
}
