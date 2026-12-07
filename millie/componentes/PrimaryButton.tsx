import { PageCorner } from '@/componentes/ui/PageCorners'
import type { ButtonHTMLAttributes } from "react";

type PrimaryButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    children: React.ReactNode;
}

export function PrimaryButton({ children, className = "", ...props }: PrimaryButtonProps) {
    return (
        <button type="button" 
        className={`arcane-hover relative h-14 w-full max-w-80 overflow-hidden border border-bege-escuro/30 px-4 font-title text-base uppercase tracking-[0.16em] text-bege-escuro shadow-header transition sm:h-16 sm:text-2xl sm:tracking-[0.22em] ${className}`}
        {...props}>
        
        <PageCorner position="top-left" className="h-full w-auto opacity-60" />
        <span className="relative z-10">{children}</span>

        <PageCorner position="bottom-right" className="h-full w-auto opacity-60" />
        
        </button>
    )
}
