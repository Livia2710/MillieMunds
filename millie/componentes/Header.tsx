"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, X, Sparkles, Home, Users, Menu, BookOpen, Feather, Compass, Wand, Eye, Backpack, LogOut  } from "lucide-react";
import CriarCampanhaModal from "@/componentes/modais/CriarCampanhaModal";
import EntrarCampanhaModal from "@/componentes/modais/EntrarCampanhaModal";
import { useCampaign } from "@/lib/contexts/CampaignContext";
import { signOut } from 'next-auth/react'
import { useToast } from "@/componentes/ui/ToastProvider";
import { NotificationBell } from "@/componentes/notificacoes/NotificationBell";

export function Header() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { campaigns, switchCampaign, isMaster } = useCampaign();
  const toast = useToast();

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMasterOpen, setIsMasterOpen] = useState(false);
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [createCampaignOpen, setCreateCampaignOpen] = useState(false);
  const [joinCampaignOpen, setJoinCampaignOpen] = useState(false);

  const username = session?.user?.name ?? session?.user?.email ?? "Usuário";
  const isActivePath = (href: string) => href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const masterCampaigns = campaigns.filter((c) => c.role === "MASTER");
  const playerCampaigns = campaigns.filter((c) => c.role === "PLAYER");

  async function handleSwitchCampaign(campaignId: string) {
    try {
      await switchCampaign(campaignId);
      toast.success("Campanha alterada.");
      setIsSidebarOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar a campanha.");
    }
  }

  return (
    <>
      <header className="relative z-50 h-[5.25rem] overflow-visible rounded-[10px] bg-roxo-escuro text-bege-escuro shadow-header">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[10px]">
          <Image
            src="/assets/ornamentos/header/lateral.png"
            alt="Ornamento lateral decorativo"
            width={839}
            height={1500}
            className="absolute left-0 top-0 h-auto w-12 object-contain md:w-20"
          />


          <Image
            src="/assets/ornamentos/header/lateral.png"
            alt=""
            width={839}
            height={1500}
            className="absolute right-0 top-0 h-auto w-12 object-contain md:w-20"
          />
        </div>

        <div className="relative z-10 flex h-full items-center px-28">
          <Image
            src="/assets/svgs/logo.svg"
            alt=""
            width={58}
            height={58}
            className="mr-14 opacity-90"
          />

          <nav className="hidden h-full items-center gap-8 md:flex lg:gap-12">
            <HeaderNavLink href="/" active={isActivePath("/")}>Home</HeaderNavLink>
            <HeaderNavLink href="/personagens" active={isActivePath("/personagens")}>Personagens</HeaderNavLink>
            <HeaderNavLink href="/habilidades" active={isActivePath("/habilidades")}>Habilidades</HeaderNavLink>
            <HeaderNavLink href="/grimorio" active={isActivePath("/grimorio")}>Grimório</HeaderNavLink>
            <HeaderNavLink href="/mapas" active={isActivePath("/mapas")}>Mapas</HeaderNavLink>
            <HeaderNavLink href="/atlas" active={isActivePath("/atlas")}>Atlas</HeaderNavLink>
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {session?.user && <NotificationBell />}
            <button
              type="button"
              onClick={() => setIsSidebarOpen((current) => !current)}
              className="flex items-center gap-3 font-title text-[24px] leading-[1.1] tracking-wider cursor-pointer hover:opacity-80 transition-opacity"
            >
              <span className="hidden md:inline">{username}</span>
              <div className="hidden md:block">
                <ChevronDown size={22} strokeWidth={1.5} className={`transition-transform duration-200 ${isSidebarOpen ? 'rotate-180' : ''}`} />
              </div>
              <div className="block md:hidden p-1 hover:bg-bege-escuro/10 rounded">
                <Menu size={28} strokeWidth={1.5} />
              </div>
            </button>
            
          </div>
        </div>
      </header>

      {isSidebarOpen && (
        /* Adicionado classes para ocultar a barra de rolagem cinza padrão do navegador */
        <aside className="fixed right-0 top-0 z-50 h-dvh w-80 overflow-y-auto scrollbar-none [&::-webkit-scrollbar]:hidden border-l border-bege-escuro/40 bg-roxo-escuro px-6 py-6 text-bege-escuro shadow-2xl">
          <div className="flex justify-end mb-2">
            <button 
              type="button" 
              onClick={() => setIsSidebarOpen(false)}
              className="p-1 cursor-pointer hover:bg-bege-escuro/10 rounded-md transition-colors"
            >
              <X size={20} strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex items-center gap-3 border-b border-bege-escuro/20 pb-4 justify-center">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-bege-escuro/40 bg-roxo text-sm font-title uppercase text-bege-medio">
              {session?.user?.image ? (
                <Image src={session.user.image} alt={`Foto de ${username}`} fill sizes="40px" className="object-cover" />
              ) : (
                username.trim().charAt(0) || "?"
              )}
            </div>
            <div>
              <p className="font-title text-md uppercase tracking-[0.14em] text-bege-claro">
                {username}
              </p>
            </div>
          </div>


          {/* Seção Campanhas: Trocado os ícones por Pena e Bússola */}
          <SidebarBlock title="Campanhas">
            <SidebarAction
              label="Criar"
              onClick={()=>setCreateCampaignOpen(true)}
              icon={<Feather size={16} strokeWidth={1.4} />}
            />
            <SidebarAction
              label="Participar"
              onClick={()=>setJoinCampaignOpen(true)}
              icon={<Compass size={16} strokeWidth={1.4} />}
            />
          </SidebarBlock>

          <SidebarBlock title="Páginas">
            <div className="block md:hidden">
               <SidebarLink
              href="/"
              label="Home"
              icon={<Home size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/"}
              />
            <SidebarLink
              href="/personagens"
              label="Personagens"
              icon={<Users size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/personagens"}
              />
              <SidebarLink
              href="/mapas"
              label="Mapas"
              icon={<Compass size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname.startsWith("/mapas")}
              />
              <SidebarLink
              href="/habilidades"
              label="Habilidades"
              icon={<Sparkles size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/habilidades"}
              />
              <SidebarLink
              href="/grimorio"
              label="Grimório"
              icon={<BookOpen size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname.startsWith("/grimorio")}
              />
              <SidebarLink href="/atlas" label="Atlas" icon={<Compass size={17} strokeWidth={1.4}/>} closeSidebar={() => setIsSidebarOpen(false)} active={pathname.startsWith("/atlas")} />
            </div>
              {isMaster && (
                <SidebarLink
                  href="/mestre"
                  label="Painel do Mestre"
                  icon={<Wand size={17} strokeWidth={1.4}/>}
                  closeSidebar={() => setIsSidebarOpen(false)}
                  active={pathname === "/mestre"}
                />
              )}
            <SidebarLink
              href="/perfil"
              label="Perfil"
              icon={<Users size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/perfil"}
              />
            <SidebarLink
              href="/inventario"
              label="Inventário"
              icon={<Backpack size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/inventario"}
              />
              <SidebarLink
              href="/configuracoes"
              label="Configurações"
              icon={<Eye size={17} strokeWidth={1.4}/>}
              closeSidebar={() => setIsSidebarOpen(false)}
              active={pathname === "/configuracoes"}
              />
          </SidebarBlock>

          <SidebarBlock title="Minhas Crônicas">
            {/* Accordion de Mestre */}
            <CampaignGroup
              title="Como Mestre"
              campaigns={masterCampaigns}
              icon={<Wand size={15} strokeWidth={1.4} />}
              isOpen={isMasterOpen}
              onToggle={() => setIsMasterOpen(!isMasterOpen)}
              onSelect={handleSwitchCampaign}
            />

            {/* Accordion de Jogador */}
            <CampaignGroup
              title="Como Jogador"
              campaigns={playerCampaigns}
              icon={<BookOpen size={15} strokeWidth={1.4} />}
              isOpen={isPlayerOpen}
              onToggle={() => setIsPlayerOpen(!isPlayerOpen)}
              onSelect={handleSwitchCampaign}
            />
          </SidebarBlock>

           <button
          type="button"
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="flex min-h-12 w-full items-center gap-4 border-b border-bege-escuro/10 px-4 py-3 text-left font-title text-[15px] uppercase tracking-[0.12em] text-bege-medio/60 transition-all hover:text-bege-claro hover:pl-5 cursor-pointer group"
        >
          <LogOut size={17} strokeWidth={1.4} className="text-bege-escuro/50 group-hover:text-bege-medio transition-colors shrink-0" />
          <span>Sair</span>
        </button>
        </aside>
      )}
      
      <CriarCampanhaModal
      open={createCampaignOpen}
      onClose={()=>setCreateCampaignOpen(false)}
      />


      <EntrarCampanhaModal
      open={joinCampaignOpen}
      onClose={()=>setJoinCampaignOpen(false)}
      />
    </>
  );
}

function HeaderNavLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className={`relative flex h-full items-center whitespace-nowrap font-title text-lg uppercase tracking-[0.18em] transition-colors ${active ? "text-bege-claro" : "hover:text-bege-claro"}`}>
    {children}
    {active && <>
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-bege-medio to-transparent" />
      <span aria-hidden="true" className="absolute bottom-0 left-1/2 z-10 grid h-4 w-4 -translate-x-1/2 translate-y-1/2 place-items-center bg-roxo-escuro">
        <Image src="/assets/svgs/logo.svg" alt="" width={13} height={13} />
      </span>
    </>}
  </Link>
}

function SidebarLink({label, icon, href, closeSidebar, active,}: {
  label: string;
  icon: React.ReactNode;
  href: string;
  closeSidebar: () => void;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={closeSidebar}
      className={` flex min-h-12 w-full items-center gap-4 border-b border-bege-escuro/10 px-4 py-3 text-left font-title text-[15px] uppercase tracking-[0.12em] transition-all hover:pl-5 group
      ${active
          ? "text-bege-claro pl-5 bg-bege-escuro/5"
          : "text-bege-medio"
      }`}>

      <span className={`shrink-0 transition-colors
          ${
            active
            ? "text-bege-claro"
            : "text-bege-escuro/50 group-hover:text-bege-medio"
          }`}>
      {icon}
      </span>

      <span className="truncate">
        {label}
      </span>

    </Link>
  );
}

function SidebarAction({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick?:()=>void; }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-4 border-b border-bege-escuro/10 px-4 py-3 text-left font-title text-[15px] uppercase tracking-[0.12em] text-bege-medio transition-all hover:text-bege-claro hover:pl-5 cursor-pointer group"
    >
      <span className="text-bege-escuro/50 group-hover:text-bege-medio transition-colors shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function SidebarBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 flex flex-col w-full">
      <h3 className="mb-2 px-4 font-title text-[11px] uppercase tracking-[0.2em] text-bege-escuro/40 text-left">
        {title}
      </h3>

      {/* Caixa com cantos e bordas sutis para agrupar os links de forma limpa */}
      <div className="w-full flex flex-col overflow-hidden">
        {children}
      </div>
      
      {/* Divisor estético centralizado após o bloco */}
      <div className="mt-5 flex items-center justify-center w-20 mx-auto opacity-15">
        <div className="h-px w-full bg-bege-escuro" />
        <div className="h-1 w-1 rotate-45 border border-bege-escuro bg-roxo-escuro mx-2 shrink-0" />
        <div className="h-px w-full bg-bege-escuro" />
      </div>
    </section>
  );
}

function CampaignGroup({ title, campaigns, icon, isOpen, onToggle, onSelect,}: {
  title: string;
  campaigns: { id: string; name: string; role: "MASTER" | "PLAYER"; active: boolean }[];
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="w-full border-b border-bege-escuro/10 last:border-b-0">
      {/* Cabeçalho do Accordion alinhado à esquerda */}
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 font-title text-[13px] uppercase tracking-[0.14em] text-bege-escuro/60 hover:text-bege-medio transition-colors cursor-pointer px-4 py-3"
      >
        <span>{title}</span>
        <ChevronDown 
          size={14} 
          className={`transition-transform duration-200 text-bege-escuro/40 ${isOpen ? "rotate-180" : ""}`} 
        />
      </button>

      {/* Lista retrátil de Campanhas */}
      <div className={`grid transition-all duration-300 ease-in-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 overflow-hidden"}`}>
        <div className="overflow-hidden bg-black/10">
          {campaigns.map((campaign) => (
            <button
              key={campaign.id}
              type="button"
              onClick={() => onSelect(campaign.id)}
              className={`flex min-h-11 w-full items-center gap-3 px-6 py-2.5 text-left transition hover:bg-bege-escuro/5 border-t border-bege-escuro/5 first:border-t-0 group ${
                campaign.active ? "bg-bege-escuro/10" : ""
              }`} >
              <span className="text-bege-escuro/40 group-hover:text-bege-medio transition-colors shrink-0">{icon}</span>
              <span className={`truncate font-title text-md tracking-[0.08em] ${
                campaign.active ? "text-bege-claro" : "text-bege-claro/90"
              }`}>
                {campaign.name}
              </span>
              {campaign.active && (
                <span className="ml-auto text-bege-escuro/60 text-[10px] font-title tracking-widest uppercase">ativa</span>
              )}
            </button>
          ))}
          
          {/* Alerta caso não haja nenhuma campanha ativa na lista */}
          {campaigns.length === 0 && (
            <p className="px-6 py-3 text-sm italic text-bege-escuro/40 text-left">
              Nenhuma crônica ativa.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
