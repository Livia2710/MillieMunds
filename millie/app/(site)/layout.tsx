import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Header } from "@/componentes/Header";
import { MasterOrb } from "@/componentes/MasterOrb";
import { CampaignOrb } from "@/componentes/CampaignOrb";

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const activeMasterMembership = session?.user?.id
    ? await prisma.campaignMember.findFirst({
        where: { userId: session.user.id, active: true, role: "MASTER" },
        select: { id: true },
      })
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
       {activeMasterMembership && <MasterOrb />}
      <CampaignOrb />

    </>
  );
}
