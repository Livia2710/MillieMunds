import type { CharacterCategory } from "@/lib/types/character";
import type { InventoryCategory, InventoryRarity } from "@/lib/types/inventory";

export const CHARACTER_CATEGORIES: { value: CharacterCategory; label: string }[] = [
  { value: "aluno", label: "Aluno" }, { value: "professor", label: "Professor" },
  { value: "npc", label: "NPC" }, { value: "monstro", label: "Monstro" },
];
export const INVENTORY_CATEGORIES: { value: InventoryCategory; label: string }[] = [
  { value: "equipamento", label: "Equipamento" }, { value: "consumivel", label: "Consumível" },
  { value: "ingrediente", label: "Ingrediente" }, { value: "material", label: "Material" }, { value: "reliquia", label: "Artefato" },
  { value: "livro", label: "Livro" }, { value: "outro", label: "Outro" },
];
export const CREATABLE_ITEM_CATEGORIES = INVENTORY_CATEGORIES.filter(({ value }) => ["equipamento", "consumivel", "ingrediente", "material", "reliquia"].includes(value));
export const INVENTORY_RARITIES: { value: InventoryRarity; label: string }[] = [
  { value: "comum", label: "Comum" }, { value: "incomum", label: "Incomum" },
  { value: "raro", label: "Raro" }, { value: "epico", label: "Épico" },
  { value: "lendario", label: "Lendário" }, { value: "mitico", label: "Mítico" },
];
export const RARITY_ICON_PATHS: Record<InventoryRarity, string> = {
  comum: "/assets/raridade/Comum.png", incomum: "/assets/raridade/Incomum.png",
  raro: "/assets/raridade/Raro.png", epico: "/assets/raridade/Epico.png",
  lendario: "/assets/raridade/Lendario.png", mitico: "/assets/raridade/Mitico.png",
};
export const ELEMENT_ICON_PATHS: Record<string, string> = {
  fogo: "/assets/elemento/fogo.png", agua: "/assets/elemento/agua.png", terra: "/assets/elemento/terra.png",
  vento: "/assets/elemento/vento.png", luz: "/assets/elemento/luz.png", trevas: "/assets/elemento/trevas.png", vazio: "/assets/elemento/vazio.png",
};
export const RANK_ICON_PATHS: Record<string, string> = Object.fromEntries("SABCDE V".replaceAll(" ", "").split("").map(rank => [rank, `/assets/rank/${rank}.png`]));

export const ELEMENT_NAMES: Record<string, string> = {
  fogo: "Fogo", agua: "Água", terra: "Terra", vento: "Vento", luz: "Luz", trevas: "Trevas", vazio: "Vazio",
};
export const ELEMENT_TEXT_COLORS: Record<string, string> = {
  luz: "text-amber-200", vento: "text-emerald-200", fogo: "text-orange-200", trevas: "text-fuchsia-200", terra: "text-yellow-100", agua: "text-cyan-200",
};
export const ELEMENT_BAR_COLORS: Record<string, string> = {
  luz: "bg-amber-300", vento: "bg-emerald-300", fogo: "bg-orange-400", trevas: "bg-fuchsia-400", terra: "bg-yellow-300", agua: "bg-cyan-300",
};
export const ELEMENT_KEYS = ["fogo", "agua", "terra", "vento", "luz", "trevas"] as const;
