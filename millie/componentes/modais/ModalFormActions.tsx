"use client"

import { PrimaryButton } from "@/componentes/PrimaryButton"

type SecondaryAction = { label: string; pendingLabel: string; onClick: () => void }
type Props = { onCancel: () => void; busy: boolean; primaryLabel: string; pendingPrimaryLabel: string; onPrimary: () => void; primaryClassName?: string; cancelClassName?: string; secondary?: SecondaryAction }

export default function ModalFormActions({ onCancel, busy, primaryLabel, pendingPrimaryLabel, onPrimary, primaryClassName, cancelClassName = "font-title text-xs uppercase tracking-widest text-bege-medio/50 hover:text-bege-claro", secondary }: Props) {
  return (
    <div className="flex justify-end gap-3 border-t border-bege-escuro/20 pt-4">
      <button type="button" onClick={onCancel} className={cancelClassName}>Cancelar</button>
      {secondary && <PrimaryButton onClick={secondary.onClick} disabled={busy}>{busy ? secondary.pendingLabel : secondary.label}</PrimaryButton>}
      <PrimaryButton className={primaryClassName} onClick={onPrimary} disabled={busy}>{busy ? pendingPrimaryLabel : primaryLabel}</PrimaryButton>
    </div>
  )
}
