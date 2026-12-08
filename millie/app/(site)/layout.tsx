import { getRequestSession, getActiveMembership } from "@/lib/authorization";
import { Header } from "@/componentes/Header";
import { MasterOrb } from "@/componentes/MasterOrb";
import { CampaignOrb } from "@/componentes/CampaignOrb";

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getRequestSession();
  const activeMasterMembership = session?.user?.id
    ? await getActiveMembership(session.user.id)
    : null;

  return (
    <>
      <Header />
     
      <main className="mt-5 md:mt-10">
        {children}
      </main>

      <footer>
        <p className="mt-10 text-center text-sm text-bege-escuro/70">
          &copy; 2026 Escola dos Mil Mundos. Todos os direitos reservados a Lívia.
        </p>
      </footer>
       {activeMasterMembership?.role === "MASTER" && <MasterOrb />}
      <CampaignOrb />

    </>
  );
}
