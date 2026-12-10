# Relatório sintetizado — MillieMunds

**Objetivo deste documento:** fornecer a outro chat do Codex o contexto para planejar uma reestruturação antes do novo layout e das funcionalidades finais da versão 1. Este documento é diagnóstico e proposta; não autoriza implementação.

## 1. Resumo executivo

- MillieMunds é um app Next.js App Router para criar e jogar campanhas de RPG, com PostgreSQL/Prisma, Auth.js, Vercel Blob e editor Tiptap.
- O app nasceu em torno de Millie Munds (escola, aulas, Cinabria, Pontes Quebradas), mas o produto deve permitir que qualquer pessoa crie sua própria campanha; Millie deve ser um modelo importável.
- O app já tem separação inicial por rota, componente e domínio, mas actions de servidor acumulam acesso a dados, validação e regras; `exploration.ts` tem ~1.560 linhas, `character.ts` ~730, `MapEditor.tsx` ~2.140 e `PlayerExplore.tsx` ~1.180.
- O diagnóstico inicial está parcialmente desatualizado: as nove diretivas `'use client'`, CI, boundaries de loading/error, vários controles de segurança e otimizações já foram trabalhados.
- Permanecem inconsistências de autorização em actions antigas, dados de regras/universo globais, ausência de configuração de módulos por campanha, polling periódico e dívida de lint.
- A árvore é privada por sessão no `proxy.ts`; as páginas ainda variam quanto a exigir associação/campanha e papel, e essas garantias precisam estar nas actions/queries de servidor.
- O fluxo de produção depende de Prisma Client gerado e de env vars (`DATABASE_URL`, segredo Auth, Blob e lista de admins). O repositório tem CI, mas não define testes nem inclui lint no CI.
- O custo gratuito depende especialmente de reduzir chamadas periódicas, limitar payloads/consultas e imagens Blob. Não há medições comparáveis de latência, região ou consumo neste relatório.
- Não há mudanças de código recomendadas em bloco: migrar feature a feature, cobrir permissões e contratos, manter regras/lore e usar migrações aditivas.
- Decisões da autora, inclusive se dados de produção podem ser apagados, são necessárias antes do schema multiuniverso e da próxima interface.

## Escopo e confiança da leitura

Leitura estática realizada em `app/` (todas as páginas, layouts, route handlers e lista de exports das Server Actions), `prisma/schema.prisma` (modelos e relações), `auth.ts`, `auth.config.ts`, `proxy.ts`, `next.config.ts`, `package.json`, workflow de CI, polling, validação/autorização e componentes que conectam páginas a dados e ações. Foram inventariados 205 arquivos `.ts/.tsx` em `app/`, `componentes/` e `lib/`, cerca de 25 mil linhas. A lista de funções exportadas do servidor foi enumerada por arquivo.

**Limite explícito:** não foi feita leitura linha a linha de toda a implementação visual de cada componente folha, nem de cada linha de todos os utilitários/tipos, seeds, migrations e JSON de catálogo. Portanto, o mapa abaixo é completo para rotas, endpoints, modelos e exports de actions encontrados, mas não é revisão formal de cada branch de negócio. Os custos de abertura são estimativas estáticas do fluxo, não contagem capturada no banco. Nenhuma rota foi testada em navegador nesta tarefa.

## 2. Mapa por página/endpoint

O `proxy.ts` redireciona todo caminho do matcher sem sessão para `/login`, exceto `/api/auth`, assets estáticos e arquivos Next. Assim, visitante não autenticado só tem login/cadastro e Auth.js. Estar autenticado não implica ser membro ou Mestre; cada rota/action precisa impor isso separadamente.

| Rota | Uso e acesso | Componentes e servidor | Dados, escritas e custo estático | Situação no código |
|---|---|---|---|---|
| `/login` | Login/cadastro; visitante. | `AuthBook` → `LoginForm`/`RegisterForm`; Auth.js Credentials e `registerUser`. | Login consulta usuário e rate limits; cadastro grava usuário e consome rate limit. Sem polling da tela. | Implementada; testes de login/cadastro não foram executados nesta leitura. |
| `/` | Entrada e mundos da campanha ativa; sessão exigida. | `HomeCastle`, `HomeWorlds`, `WorldCard`; `getWorldsByActiveCampaign`, `getActiveCampaign`. | Lista campos de card sem capítulos; consultas de campanha/mundos. `CampaignContext` 15 s, `CampaignOrb` 10 s se campanha ativa, sino de notificação 60 s. | Listagem enxuta; sem campanha mostra estado vazio/criação. |
| `/personagens` | Lista de fichas da campanha; jogador vê cards permitidos, Mestre vê painel maior. | `PersonagensClient`, filtros/grade; `getCharactersByActiveCampaign`, `getActiveCampaign`. | Várias queries: associação, cards, personagem(s) completos do jogador/Mestre, inventário e afinidades; sem polling próprio. Payload de outros jogadores agora é card reduzido. | Implementada no código; autorização/shape devem permanecer cobertos por teste. |
| `/personagens/[id]` | Detalhe de personagem; na prática, Mestre. | `CharacterDetails`, `PageCorners`; `getCharacterById`, `auth`, consulta direta a `CampaignMember`; ação de edição da história `updateCharacterHistory`. | Ficha/personagem, raça, skills e itens de campanha; uma consulta de associação adicional para edição da história. Sem polling. | Restrita pela query compartilhada a Mestre, embora a página tenha caminho visual de edição para dono; comportamento merece alinhar/confirmar. |
| `/inventario` | Lista de itens/livros; jogador e Mestre. | `InventarioClient`, `InventoryGrid`, filtros/cards; `getItemsByActiveCampaign`, `getActiveCampaign`, `getPlayerCharactersForActiveCampaign`. | Consultas para associação, itens sem capítulos, campanha e alvos/personagens; sem polling próprio. A casca do site mantém seus polls globais. | Listagem de capítulos otimizada; ainda entrega todos os itens da campanha, sem paginação no servidor. |
| `/inventario/[slug]` | Detalhe do item ou leitura do livro; membro da campanha. | `InventoryBookDetails` ou `InventoryItemDetails`; `getItemBySlug`. | Consulta item por slug/campanha e capítulos quando livro; detalhe pode permitir uso/transferência/alteração de equipamento conforme papel. | Implementada estaticamente; acesso aos comandos deve continuar restrito no servidor. |
| `/habilidades` | Árvore do personagem ou painel do Mestre; membro de campanha. | `HabilidadesPageClient`, `HabilidadesClient`, `MasterSkillDashboard`, `SkillTree`; `auth`, `getActiveCampaign`, `getMyCharacter`, `getSkillsByCharacter` ou lista de personagens. | Em geral 2–4 consultas, dependendo do papel; catálogo inato de raça é global. Sem polling próprio. | A tela mistura árvore por personagem e painel de gestão; administração global separada via `ADMIN_EMAILS`. |
| `/mundos/[slug]` | Leitura de mundo/capítulos; membro. | `MundoReader`/`MundoBook`; Prisma direto na página, `auth`, `sanitizeRichContent`. Edição via `CreationEditor`. | Associação + mundo com todos os capítulos + duas queries raw separadas para `isDraft` e layout, embora os campos estejam no modelo `World`; conteúdo completo é apropriado aqui. | Funcional; consulta direta contorna camada de domínio e há SQL redundante. Associação desta página não filtra `campaign.archived`. |
| `/atlas` | Navegação de cosmologia, mundos, raças e habilidades inatas globais; sessão. | `AtlasClient`, mapa/sidebar/library; `getAtlasData`, actions Atlas e `createRaceSkill` para criação inata. | Carrega universo→mundos→raças→skills e discoveries da campanha; dois conjuntos de query, mas pode retornar catálogo global grande. Edição de dados globais exige admin no servidor. | Proteção global adicionada; payload aninhado completo e ownership global seguem problema de produto/escala. |
| `/grimorio` | Grimório e progresso de rituais; membro; query `characterId` seleciona detalhe do personagem. | `GrimoireClient`, cards, afinidades; `getGrimoireData` ou `getGrimoireCharacterData`; actions do Grimório. | Busca personagens/progresso/afinidades/config/catálogo; raça foi agrupada em lote. Catálogo completo somente quando perfil autorizado exige. | Implementado, mas catálogo e `GrimoireConfig` ainda globais; regra do grimório não é configurável por campanha. |
| `/mapas` | Criar/selecionar mapas de exploração; Mestre gerencia, jogadores participam. | `MapsHome`, `CampaignOrb`; `listExplorationMaps`, `createExplorationMap`, `deleteExplorationMap`, `setExplorationLocation`. | Abre lista + contexto; `MapsHome` atualiza em 8 s para Mestre. Orb em 10 s e contexto em 15 s adicionam tráfego. | Implementada; múltiplos canais de refresh e lógica de mapa concentrada em actions grandes. |
| `/mapas/[id]` | Editor de mapa ou exploração dos jogadores. | `MapEditor` (~2.141 linhas) ou `PlayerExplore` (~1.181), definidos por estado/papel; actions `exploration.ts`. | Editor consulta/salva mapa e presença; polling presença 8 s. Jogador consulta snapshot 5 s, heartbeat 15 s e timers adicionais de progresso/estado; Orb/context também ativos. JSON de salas/objetos pode ser grande. | Funcional no código; maior concentração de complexidade e custo de chamadas. |
| `/mestre` | Painel do Mestre da campanha ativa. | Página cliente `MestrePage`, convites, jogadores, evolução, condições, conteúdo, tarot e controle; `getMasterPageData` e actions dos domínios. | A action inicial carrega pacote de dados do painel com múltiplas leituras de membros/personagens/tarot/condições. Controle de campanha consulta a cada 15 s. | A página verifica papel no cliente para renderizar; cada mutação deve continuar revalidando papel no servidor. |
| `/mestre/editor/[kind]/[id]` | Editor de mundo ou livro; Mestre. | `CreationEditor`; `getWorldForEditor` ou `getBookForEditor`, updates/publish correspondentes. | Uma consulta principal com capítulos; gravação substitui capítulos e atualiza metadata/layout. Sem polling. | Domínios parcialmente unificados em um editor; `kind` é string e roteado por condição. |
| `/perfil` | Ficha própria, inventário, cartas, condição e regras; jogador; também painel alternativo para Mestre. | `ProfilePageClient`, `ProfileCards`, `ProfileInventory`, `MasterDashboard`, `TabRegras`; `getMyCharacter`, `getPlayerInventoryTransferTargets`, `getActiveConditions`. | 2 queries em paralelo e mais condição se há personagem; UI mestre carrega personagens; cartas/tarot têm polling de 3 s quando ativo. Writes de ficha/cartas/itens/testes usam actions diversas. | Implementada, mas agrega várias áreas distintas e adapta dados com casts/shape manual. |
| `/perfil/[id]` | Inspeção de ficha de outro personagem; Mestre. | `ProfileGrid`; `getCharacterById`. | Busca ficha, raça, skills e itens de campanha. Sem polling. | Server action bloqueia jogador; nome do caminho sobrecarrega o conceito de perfil próprio e detalhe de personagem. |
| `/notificacoes` | Caixa de notificações do usuário autenticado. | `NotificationInbox`; `getMyNotifications(100)`, `markNotificationRead`, `markAllNotificationsRead`. | Uma lista limitada a 100; mutações de leitura. `NotificationBell` no layout consulta a cada 60 s. | Implementada; query e preferências são por usuário. |
| `/configuracoes` | Conta, preferências, notificações, Biblioteca e gestão de campanha. | `ConfiguracoesClient`, `TabConta`, `TabPreferencias`, `TabNotificacoes`, `TabBiblioteca`, `TabCampanha`; `getUserSettings`, `getUserProfile`. | Página chama settings e perfil em sequência; `app/layout.tsx` também chama `getUserSettings`, possível repetição dentro da mesma requisição. Tabs escrevem perfil, senha, preferências e ciclo de campanha. | Biblioteca ainda visível com links PDF e material de lore Millie; deve sair da interface por decisão da autora. |
| `/api/auth/[...nextauth]` | Endpoints de Auth.js; visitantes e usuários. | `handlers` de `auth.ts`; Credentials e Prisma Adapter. | Login lê usuário e grava rate limit; registro por Server Action; sessões JWT e dados de usuário buscados no callback. | Integrado; endpoint de Auth é excluído do bloqueio do proxy. |
| `/api/upload` | Upload autenticado de imagem. | Route handler Node, Sharp, Vercel Blob, `consumeRateLimit`. | Até 4 MB enviado, 12 MP e 8 MB normalizado; 30 por usuário/hora; grava imagem pública no Blob. Um hit DB/rate limit e Blob por envio, mais processamento. | Tem limites e normalização; teste operacional e controle de custo de armazenamento/tráfego pendentes. |

**Shell que afeta todas as rotas protegidas:** `app/layout.tsx` lê preferências; `app/(site)/layout.tsx` lê sessão/associação e renderiza Header, `MasterOrb` e `CampaignOrb`; `Providers` inicializa Session/Campaign/Preferences/Toast. `CampaignContext` chama `getUserCampaigns()` imediatamente e a cada 15 s quando autenticado. Notificações e a Orb podem adicionar polling de fundo mesmo fora da feature aberta.

## 3. Mapa das funcionalidades e Server Actions

Todas as funções abaixo são exports encontrados em `app/actions/`. “Duplicação/posição” avalia fronteira de módulo, não afirma que exista cópia idêntica. Chamadas com autorização mista devem ser revistas na etapa de segurança; os nomes das actions não são, por si, garantia de permissão.

### Autenticação e perfil de conta — `app/actions/auth.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `getUserSettings` | Preferências e notificações do usuário; visitante recebe defaults. | Chamada no root e na rota de configurações; sessão não usa cache comum em todos os callers. |
| `updateUserSettings` | Atualiza preferências/notificações; usuário autenticado. | Contém validação inline e campos `sonsInterface` ainda aceitos sem função de áudio. |
| `registerUser` | Cria conta; visitante; limita IP/e-mail e valida senha/avatar. | Auth apropriado; lógica pode ser separada em serviço de registro/testável. |
| `updateProfile` | Atualiza username, avatar, bio e recorte; usuário dono. | Auth apropriado; validação/campos perfil junto da action. |
| `updatePassword` | Confere senha atual e grava hash novo; usuário dono. | Auth apropriado; depende do limite de bcrypt de 72 bytes. |
| `getUserProfile` | Lê e retorna dados da conta do usuário autenticado. | Repetida em settings ao lado de `getUserSettings`; evitar selects/requisições redundantes. |

### Campanhas e associação — `app/actions/campaign.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `createCampaign` | Cria campanha e torna criador Mestre ativo; autenticado. | Núcleo correto; usa lock transacional no User. |
| `joinCampaign` | Entra por convite como Jogador e ativa associação; autenticado. | Núcleo correto; duas checagens de membership por corrida/concorrência. |
| `switchCampaign` | Ativa campanha da qual já é membro; autenticado. | Núcleo; lock User/Campaign. |
| `setCampaignActive` | Liga/desliga estado de jogo após validar Mestre e jogadores. | Controle específico de Orb; consulta associação direta. |
| `getCampaignActivationState` | Retorna estado e número de jogadores ao Mestre. | Poll de painel; associação/query de contagem. |
| `getUserCampaigns` | Lista campanhas não arquivadas do usuário. | Usada por CampaignContext; chamada a cada 15 s é cara para atualizar seleção. |
| `getActiveCampaign` | Retorna campanha e papel ativos. | Duplica acesso de sessão/associação com helpers; parte usa cache, parte consulta campaign. |
| `transferMastership` | Transfere papel e `masterId` a Jogador ativo. | Núcleo; contém autorização local e transação concorrente. |
| `leaveCampaign` | Jogador sai e desvincula personagem do usuário. | Núcleo; valida role inline; não deve permitir Mestre sair sem transferência. |
| `archiveCampaign` | Mestre arquiva e desativa associações. | Núcleo; consulta direta não inclui filtro de arquivada. |
| `getArchivedCampaigns` | Lista campanhas arquivadas do Mestre. | Configurações; query de leitura bem delimitada. |
| `restoreArchivedCampaign` | Restaura campanha do Mestre e reativa associação. | Configurações; operação transacional. |
| `deleteArchivedCampaign` | Apaga definitivamente campanha arquivada e dependências. | Destrutiva por design; só Mestre e deve ter confirmação/backups. |

### Personagens e progressão — `app/actions/character.ts`, `character/profile.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `unlockCharacter` | Desbloqueia personagem da campanha; Mestre. | Character em arquivo agregado; campaign check local. |
| `createCharacter` | Cria ficha/NPC pelo Mestre. | Campos `aluno/professor/ano/atributos` acoplam ao ruleset Millie. |
| `createPlayerCharacter` | Cria ficha do Jogador na campanha. | Mesmo domínio de `createCharacter`; duplicação parcial de validação/atributos. |
| `getUniverses` | Lê universos/raças visíveis para criação; sessão exigida. | Acoplada a Character embora leia catálogo Atlas; associação escolhida sem filtro `archived:false`. |
| `getMasterPageData` | Carrega dados do painel de Mestre: campanha, participantes, personagens, condições/tarot. | Agregado grande em `character.ts`; select/query por finalidade deve ser auditado. |
| `adjustCharacterCurrency` | Ajusta moeda de personagem; Mestre. | Regra de moeda hard-coded do sistema Millie. |
| `getSpecialCards` | Lê cartas especiais do personagem autorizado. | Estado dentro de Character, mas regra de cartas é módulo do sistema. |
| `consumeSpecialCard` | Marca carta especial usada; proprietário/role autorizado. | Alteração direta de estado especial; deve manter ownership check no servidor. |
| `resetSpecialCardsForNewScene` | Reseta cartas na cena; Mestre. | Acoplado à noção de cena do ruleset. |
| `spendAttributePoint` | Distribui ponto de atributo; dono do personagem. | Regra e atributos de Millie hard-coded no modelo. |
| `addXp` | Concede XP; Mestre. | Progressão específica do ruleset; transação conforme implementação. |
| `applyRaceEvolution` | Evolui raça do personagem por caminho; Mestre/Jogador conforme validação. | Depende de `RaceEvolution` global; alto acoplamento a raça. |
| `updateCharacterPoints` | Atualiza pontos/recursos da ficha; permissão varia por caminho. | Mutation genérica em action de domínio; revisar superfície e validação. |
| `deleteCharacter` | Exclui personagem; Mestre autorizado. | Em action agregada; requer política clara sobre progresso relacionado. |
| `updateCharacterHistory` | Grava história do personagem; proprietário ou Mestre autorizado. | Conteúdo HTML/texto precisa sanitização/validação consistente. |
| `updateCharacter` | Atualiza ficha; Mestre. | Payload amplo e objeto de domínio grande; separar commands e schemas. |
| `getCharactersByActiveCampaign` | Cards por campanha e ficha completa conforme papel. | Extraído para `profile.ts`; preserva dados completos do próprio personagem. |
| `getCharacterById` | Ficha detalhada de personagem; atualmente Mestre da campanha ativa. | Usada em duas rotas; arquivo adequado, mas nome não comunica role/detail. |
| `getMyCharacter` | Ficha completa do jogador ativo. | Usa query própria de membership sem filtro de campanha arquivada. |

### Inventário, equipamentos e livros — `inventory.ts`, `inventory-books.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `getItemsByActiveCampaign` | Lista itens sem capítulos; membros. | Lê todos os itens de uma campanha sem paginação server-side. |
| `unlockItem` | Desbloqueia item; Mestre. | Usa query local de papel. |
| `assignInventoryItem` | Atribui item a personagem; Mestre. | Checa campanha/target e pode duplicar lógica de transferência. |
| `transferInventoryItem` | Transfere pilha/itens a personagem; Mestre. | SQL `FOR UPDATE` preserva concorrência; cópia de campos foi confirmada previamente. |
| `getPlayerInventoryTransferTargets` | Lista alvos de transferência para Jogador. | Consulta de read model dentro de inventory. |
| `transferPlayerInventoryItem` | Transfere item entre personagens permitidos; Jogador. | Regras parecidas com transferência do Mestre; validar duplicação e capacidade. |
| `getPlayerCharactersForActiveCampaign` | Lista personagens-alvo da campanha. | Leitura de campanha acoplada a inventário. |
| `createInventoryItem` | Cria equipamento, consumível, material, relíquia/livro; Mestre. | Muitos tipos e campos opcionais em um modelo/tela ampla. |
| `getItemBySlug` | Busca detalhe do item/livro da campanha ativa. | Detalhe carrega capítulos quando necessário; bom limite entre lista/detalhe. |
| `changeEquipmentDurability` | Desgasta/repara/substitui equipamento; dono/role conforme ownership. | Regra de equipamento deve ser reutilizável no módulo do sistema. |
| `useHealingPotion` | Consome poção e altera PV/PM; Jogador autorizado. | Regra de cura e potion acoplada ao modelo de recursos atual. |
| `deleteInventoryItem` | Apaga item da campanha; Mestre. | Action genérica precisa limitar conteúdo do campaignId ativo. |
| `updateInventoryItem` | Atualiza item/equipamento; Mestre. | Payload extenso e muitos `unknown`/casts; separar subtipos/schema. |
| `getBooksForMasterPanel` | Lista livros completos ao painel do Mestre. | Separado para livro, mas pode carregar conteúdo em telas administrativas. |
| `getBookForEditor` | Busca livro/capítulos para editor; Mestre. | Correta carga sob demanda. |
| `updateInventoryBook` | Atualiza metadata, layout e capítulos; Mestre. | Substitui capítulo em transação, layout raw separado. |
| `publishBook` | Publica livro (remove draft); Mestre. | Campo Prisma existe, mas update é raw SQL. |
| `renameBook` | Renomeia livro/slug; Mestre. | Duplicação de slug com `updateInventoryBook`. |

### Habilidades — `app/actions/skill.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `getSkillCreationTargets` | Alvos de criação para Mestre/admin. | Mistura gestão de raça global com campanhas/personagens. |
| `getSkillsByCharacter` | Árvore de habilidades de um personagem autorizado. | Boa query de domínio; dados globais de RaceSkill relacionados. |
| `createSkill` | Cria habilidade de personagem/campanha; Mestre. | Skill é personagem-owned no schema, não catálogo geral. |
| `createRaceSkill` | Cria habilidade inata de raça; admin. | Dado global, correto gate atual, mas ownership futuro inadequado. |
| `unlockSkill` | Desbloqueia skill do personagem; Mestre. | Mutation de progressão no domínio. |
| `registerSkillUse` | Registra uso/progresso; Jogador dono ou autorizado. | `upgradeSkill` converge ao mesmo helper de gravação; possíveis aliases da mesma operação. |
| `upgradeSkill` | Registra uso e promove nível via regra; Jogador. | Sobreposição intencional com `registerSkillUse`; considerar uma API clara. |
| `registerInnateSkillUse` | Registra uso de habilidade racial; dono do personagem. | Par de habilidade normal; acoplado a catálogo global. |
| `setCharacterSkillLevel` | Ajusta nível de habilidade do personagem; Mestre. | Operação administrativa do domínio. |
| `setCharacterInnateSkillLevel` | Ajusta nível de inata; Mestre. | Operação paralela à skill normal. |
| `updateSkill` | Edita skill de personagem; Mestre. | Separada de `updateRaceSkill`, schemas duplicados. |
| `updateRaceSkill` | Edita habilidade inata global; admin. | Correto gate atual, futuro deve editar template/cópia da campanha. |
| `deleteSkill` | Remove skill do personagem; Mestre. | Entidade própria de campanha/personagem. |
| `deleteRaceSkill` | Remove habilidade inata global; admin. | Referências em vários personagens podem ser afetadas. |

### Mundos e livros — `world.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `getWorldsByActiveCampaign` | Lista cards de mundos não draft; membros. | Query enxuta; usada pela home. |
| `getWorldsForMasterPanel` | Lista mundos/capítulos ao Mestre. | Conteúdo pesado apropriado ao painel/editor, mas traz todos juntos. |
| `getWorldForEditor` | Carrega mundo/capítulos para Mestre. | Há caminho paralelo de query direta em `/mundos/[slug]`. |
| `unlockWorld` | Desbloqueia mundo; Mestre. | Mutation no domínio. |
| `createWorld` | Cria mundo e capítulos; Mestre. | Conteúdo por campanha; sanitização de capítulo. |
| `updateWorld` | Atualiza mundo, capítulos/layout/draft; Mestre. | SQL raw usado para campos que já existem no schema. |
| `publishWorld` | Publica mundo após validar capítulos; Mestre. | `isDraft` Prisma atualizado por SQL raw. |
| `renameWorld` | Renomeia mundo/slug; Mestre. | Lógica slug também aparece em create/update. |
| `deleteWorld` | Remove mundo e capítulos; Mestre. | Exclusão em transaction; texto deve pedir confirmação. |

### Exploração — `exploration.ts`

| Função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| `listExplorationMaps` | Lista mapas da campanha; membros. | Read action em arquivo de ~1.560 linhas. |
| `getCampaignOrbState` | Estado resumido de mapa/sala/escolha da Orb; membro. | A action agrupa estado para polling, mas Orb também chama outras actions em interações. |
| `getActiveExplorationMap` | Lê mapa/sala ativos; membros. | Estado também retornado por snapshots; possível query repetida. |
| `createExplorationMap` | Cria mapa; Mestre. | Gestão do editor. |
| `getExplorationAssets` | Lista recursos/objetos de exploração; papel conforme filtro. | Verificar se entrega ativos por campanha e volume necessário. |
| `getExplorationMap` | Busca mapa por ID; membro/campanha. | Usado no editor; pode trazer JSON completo. |
| `heartbeatExplorationPresence` | Atualiza presença de usuário/personagem em sala; membro. | Poll periódico grava DB; limitar/expirar presença. |
| `getExplorationPresence` | Lista presença no mapa; membro. | Poll do editor. |
| `saveExplorationMap` | Grava layout/salas/objetos; Mestre. | JSON grande em command; maior fronteira para validação/schema dedicado. |
| `finishExplorationMap` | Finaliza publicação/edição; Mestre. | Estado também tratado por begin/edit. |
| `beginExplorationMapEdit` | Inicia modo edição; Mestre. | Ação de estado. |
| `deleteExplorationMap` | Exclui mapa; Mestre. | Destrutiva, confirmar cascatas/progresso. |
| `getPlayerExplorationSnapshot` | Snapshot filtrado de exploração; Jogador. | Read model de player deve manter código/acessos secretos filtrados. |
| `moveExplorationGroup` | Move grupo de sala/localização; participante autorizado. | Regra de movimento e estado transacional no arquivo grande. |
| `startExplorationRoomChoice` | Mestre abre escolha de sala. | Estado compartilhado/polling da Orb. |
| `cancelExplorationRoomChoice` | Mestre cancela escolha aberta. | Par do start. |
| `getExplorationRoomChoice` | Lê escolha pendente; participantes. | Refresh adicional da Orb/modal. |
| `chooseExplorationRoom` | Jogador responde escolha de sala. | Escrita concorrente no estado de campanha. |
| `discoverExplorationObject` | Descobre objeto/interação no mapa; Jogador. | Pode criar item/progresso/notificação; transação/ownership importantes. |
| `chooseExplorationSceneOption` | Seleciona opção de cena; Jogador. | Regras de cena específicas do modelo de mapa. |
| `startMapClassSession` | Mestre inicia aula na sala. | “Aula” é conteúdo Millie; deve virar encounter/module/template opcional. |
| `answerMapClass` | Personagem responde atividade da aula. | Termo e mecânica específicos do modelo escolar. |
| `endMapClassSession` | Mestre encerra aula. | Par do start. |
| `resetFavorSession` | Reinicia variação/afinidade da sessão; Mestre. | “Favor” é uma regra específica, misturada à exploração. |
| `closeExplorationInteraction` | Fecha interação ativa; papel conforme interaction state. | Estado compartilhado; precisa teste de concorrência. |
| `getExplorationProgress` | Lê progresso da campanha/mapa; membro. | Pode ser chamada por timer em paralelo aos snapshots. |
| `resetExplorationMap` | Reseta mapa e opcionalmente devolve itens; Mestre. | Alto risco de dados; transaction e confirmação explícita. |
| `setExplorationLocation` | Define mapa/sala ativa; Mestre. | Mesma entidade de estado lida pela Orb/map. |

### Atlas, grimório, tarot, regras, condições e notificações

| Domínio/função | O que faz / quem pode usar | Duplicação ou posição |
|---|---|---|
| Atlas — `getAtlasData` | Universo/raças/skills/discoveries visíveis; sessão. | Catálogo global aninhado, payload potencialmente grande. |
| Atlas — `createAtlasUniverse`, `updateAtlasUniverse`, `createAtlasWorld`, `updateAtlasWorld`, `createAtlasRace`, `updateAtlasRace` | CRUD global; admin. | Gate `requireAdmin`; hoje conteúdo único da plataforma. |
| Atlas — `revealAtlasEntry` | Registra descoberta na campanha; Mestre. | `AtlasDiscovery` é campaign-scoped, entidade catalogada é global. |
| Grimório — `getGrimoireData`, `getGrimoireCharacterData` | Lista catálogo/progresso ou ficha do personagem; Mestre/Jogador autorizado. | Parte de query otimizada/batch; catálogo pode ser grande. |
| Grimório — `grantCharacterRitual`, `removeCharacterRitual`, `recordRitualLearningOutcome`, `adjustRitualMastery` | Concede/remove ritual e grava XP/resultado; papel autorizado, normalmente Mestre para concessão. | Progresso é de personagem; regras/catálogo global. |
| Grimório — `setCharacterElementAffinity`, `removeCharacterElementAffinity` | Define/remove afinidade elemental; papel autorizado. | Elementos/estágios refletem Pontes Quebradas. |
| Grimório — `updateRitualCatalogEntry`, `updateGrimoireConfig` | Edita catálogo/config globais; admin. | Gate admin existe; config tem um único `id=default`, sem campaignId. |
| Grimório — `recordGrimoireActivity` | Registra atividade e auditoria de progresso; personagem/ator autorizado. | Logging correto, mas regras de atividade devem pertencer ao ruleset. |
| Tarot — `initiateTarotReading` | Mestre inicia leitura para personagem jogador. | Action ligada a Character/campanha; módulo opcional. |
| Tarot — `drawTarotCard`, `submitTarotCards` | Jogador tira/submete arcanos de leitura própria. | Poll de status acompanha esse fluxo; usa lock/transaction. |
| Tarot — `completeTarotReading` | Mestre conclui leitura e registra sacrifício. | Campo `sacrifice` e resultado são regras próprias do jogo. |
| Tarot — `getPendingTarotReading` | Jogador consulta leitura pendente própria. | Polling a cada 3 s no perfil/modal ativo. |
| Tarot — `getMasterPendingReading` | Mestre consulta leitura revelada. | Outro lado do mesmo fluxo de polling. |
| Regras — `getSystemTestContext`, `getSystemTestCharacters` | Lê dados para teste de sistema/personagens; membro. | Testes de regra estão em action de servidor, não pacote rule engine. |
| Regras — `performSystemTest` | Executa teste com atributo/oponente/equipamento; jogador/Mestre conforme alvo. | Acoplado a rank, condições e equipamentos Millie. |
| Regras — `applyCombatDamage` | Aplica dano/efeitos de combate; Mestre/autorizado. | Mutação de personagem e durabilidade precisa manter transação/locks. |
| Regras — `performCharacterRest` | Executa descanso curto/longo; dono/Mestre autorizado. | Regra de recuperação hard-coded no servidor. |
| Regras — `performRankRegressionCheck` | Executa checagem de regressão de rank. | Exclusivo do ruleset atual; não núcleo de campanha genérica. |
| Regras — `drawNormalCard` | Sorteia carta normal e registra Valete/Cavaleiro no servidor; jogador dono. | Sorteio e persistência juntos; substitui antiga gravação direta. |
| Condições — `addCondition`, `removeCondition`, `getActiveConditions` | Aplica/remove/lê condição de personagem; jogador/Mestre com validação. | Tipos automáticos e manuais têm fontes diferentes. |
| Condições — `getCampaignConditionDefinitions`, `saveCampaignConditionDefinition`, `deleteCampaignConditionDefinition` | CRUD de definições customizadas da campanha; leitura membro, edição Mestre. | Bom exemplo de dado configurável por campanha. |
| Condições — `addCampaignCondition` | Aplica definição da campanha ao personagem; Mestre/autorizado. | Ação separada das condições fixas; uniformizar domínio. |
| Notificações — `getMyNotifications` | Lista notificações próprias até limite; usuário. | Leitura corretamente por userId. |
| Notificações — `markNotificationRead`, `markAllNotificationsRead` | Marca lida uma ou todas as próprias. | Commands simples e bem posicionados. |

## 4. Classificação por produto

Classificação proposta para o produto futuro, não descrição de feature flags existentes (não há toggle de módulos no schema atual).

| Classe | Funcionalidades/modelos | Motivo |
|---|---|---|
| **Núcleo** | Conta/Auth, criação/entrada/troca de campanha, membership e papéis, convite, preferências essenciais, armazenamento seguro dos dados e framework de personagem. | Necessários para alguém criar e acessar campanha. O schema atual de Character, porém, não é neutro; os campos abaixo exigem template de sistema. |
| **Módulo opcional** | Personagens/fichas configuráveis, mundos e livros, inventário, habilidades, regras/testes/combate, condições, mapas/exploração, tarot, grimório/rituais, Atlas/cosmologia e notificações. | O Mestre precisa habilitar apenas o que a campanha utiliza; atualmente as rotas e navegação estão fixas e não há `CampaignModule`/config equivalente. |
| **Modelo importável Millie/Pontes Quebradas** | Escola/aulas, anos/disciplinas, categorias aluno/professor, ranks E–S, atributos agilidade/inteligência/força/vigor/sorte, PV/PM, elementos, raças/evoluções, skills inatas, moeda Mundo/Ponte/Elo/Fragmento/Estilhaço, raridades e equipamentos, tarot/sacrifício, regras de afinidade/domínio/ritual, descrições de raça e lore. | Essas decisões são regras, texto e vocabulário do universo/sistema da autora, não pressupostos do motor de campanha genérico. Exportar como template versionado, opcional e copiável. |

Tarot, Atlas e exploração podem também ser módulos de plataforma independentes se forem projetados sem assumir lore Millie. O conteúdo de exemplo precisa ser desacoplado da implementação dessas ferramentas.

## 5. Dados: modelos globais e de campanha

Base: `prisma/schema.prisma`. “Global” significa sem FK para campanha; não implica que o conteúdo seja neutro ou deva permanecer único.

| Escopo atual | Modelos | Observação |
|---|---|---|
| Usuário/Auth | `User`, `Account`, `Session`, `VerificationToken` | Dados globais de conta e credenciais/sessões. |
| Campanha/associação | `Campaign`, `CampaignMember` | Campanha tem `masterId`, `isActive`, `archived`; membership controla papel/active. |
| Conteúdo de campanha | `World`, `Chapter`, `InventoryItem`, `ItemChapter`, `Character`, `Skill`, `SpecialCard`, `TarotDraw`, `CharacterAffinity`, `CharacterCondition`, `CampaignConditionDefinition` | Worlds/items/characters incluem vários campos específicos do sistema Millie; itens e mundos têm campaignId; capítulo herda escopo via pai. |
| Exploração de campanha | `ExplorationMap`, `CampaignExplorationState`, `CampaignExplorationPresence`, `ExplorationDiscovery`, `MapMissionProgress` | Mapas/estado/presença/progresso vinculados à campanha; muita sala/objeto guardada em JSON. |
| Atlas de descoberta | `AtlasDiscovery` | Escopo por campanha, mas aponta por `entityType/entityId` a entidades globais sem FK polimórfica. |
| Progresso de grimório/personagem | `CharacterRitual`, `CharacterElementAffinity`, `GrimoireAuditEntry`, `CharacterRaceSkill` | Progresso ligado a Character; `CharacterRitual` referencia o catálogo global, audit usa campanha. |
| Global sem escopo de campanha | `Universe`, `UniverseConnection`, `UniverseWorld`, `Race`, `RaceSkill`, `RaceEvolution`, `RitualCatalogEntry`, `GrimoireConfig` | É o principal bloqueio multiusuário/homebrew: um único catálogo e configuração. Hoje admin central edita globalmente; não há modelo por campanha nem cópia versionada. |
| Infraestrutura | `SecurityRateLimit` | Buckets compartilhados no Postgres, fora do conteúdo do jogo. |
| Usuário | `Notification` | Relacionada ao User, não à Campaign. |

**Pontos de acoplamento:** `Character.raceId` referencia Race global; `CharacterRaceSkill.raceSkillId` e `CharacterRitual.ritualId` referenciam catálogos globais; `GrimoireConfig` usa id fixo `default`; AtlasDiscovery guarda referência polimórfica sem integridade referencial. `Character` exige rank, caminho, elementos, atributos e PV/PM, enquanto `Campaign` não tem módulos nem `ruleset/templateId`. Uma refatoração precisa definir cópia/ownership/versão e manter IDs/progresso existentes.

## 6. Preocupações ordenadas por gravidade

| Gravidade | Preocupação e evidência | Estado/fato atual |
|---|---|---|
| **Crítica — isolamento/ownership futuro** | `prisma/schema.prisma`: Universe/World/Race/RaceSkill/RaceEvolution/RitualCatalogEntry/GrimoireConfig globais. `app/actions/atlas.ts`, `skill.ts`, `grimoire.ts`. | Corrigido o acesso de escrita por admin em actions sensíveis via `requireAdmin`; ainda não permite que cada campanha possua seu fork/config. `ADMIN_EMAILS` sem valor não concede admin. |
| **Alta — permissões heterogêneas** | `lib/authorization.ts` centraliza helpers com filtro `campaign.archived:false`, mas `app/actions/character.ts`, `campaign.ts`, `inventory.ts`, `character/profile.ts` e `app/(site)/mundos/[slug]/page.tsx` ainda fazem queries diretas de `CampaignMember`, algumas sem filtro archived. | Parcial; o papel/campanha e o resourceId devem ser verificados pelo mesmo serviço por ação. Exemplo: `getUniverses` exige login hoje, mas busca associação sem filtro archived. |
| **Alta — dados de personagens** | `app/actions/character/profile.ts:getCharactersByActiveCampaign` | A alegação de envio da ficha inteira de terceiros foi corrigida para card reduzido; manter essa fronteira em testes de serialização. Rotas detail usam `getCharacterById` Master-only. |
| **Alta — dependências/audit** | `package.json`: Next 16.5.1, next-auth beta.32, adapter 2.11.3, sharp .35.6, sanitize-html 2.18.2. | O resultado antigo de 14/5 críticas se refere ao commit antigo. Após upgrades, auditoria anterior registrada apontou quatro altas relacionadas à árvore `@vercel/blob`, sem `--force`; a nova consulta nesta revisão falhou por DNS indisponível ao registry. Não afirmar contagem atual até repetir com rede. |
| **Alta — build/reprodutibilidade** | Workflow CI executa `npm ci`, `prisma generate`, `tsc`, `npm run build`. Nove componentes citados agora começam com `'use client'`; `AtlasClient` atual começa com diretiva. | A alegação de imports acima de diretiva foi corrigida. Último `npx tsc --noEmit` passou; `npx next build --webpack` passou. `npm run build` e `npx prisma generate` locais falharam por `EPERM` renomeando `query_engine-windows.dll.node` bloqueado no Windows. CI Ubuntu é verificação separada. |
| **Alta — validação/entrada** | `lib/validation.ts`; actions; `app/api/upload/route.ts`; `lib/rich-content.ts`. | Há validação de texto, inteiro, email, senha, URL HTTPS e sanitização rich text; imagem HTTPS não está limitada ao host Blob. Upload autenticado, 30/h, arquivo 4 MB, 12 MP, reprocessa imagem e grava como pública no Blob. Revalidar todos os campos/IDs/resource ownership por action. |
| **Média-alta — leitura redundante** | `app/(site)/mundos/[slug]/page.tsx` executa query de World/chapters + duas `$queryRaw` para `isDraft` e layout já modelados em Prisma. `app/layout.tsx` e `/configuracoes` chamam `getUserSettings`. | A remoção de alguns raw redundantes foi parcial; queries de lock `FOR UPDATE` devem permanecer onde necessárias para concorrência. |
| **Média-alta — polling/custo** | `CampaignContext` 15 s; `CampaignOrb` 10 s; `MapsHome` 8 s; `MapEditor` presença 8 s; `PlayerExplore` snapshot 5 s/heartbeat 15 s/timer adicional; tarot 3 s; controle Mestre 15 s; sino 60 s. | Hook pausa parte dos polls em aba oculta; nem todo timer/action usa hook. Usuário ativo em várias abas pode multiplicar invocações e leituras no plano gratuito. |
| **Média — payload de páginas** | `world.ts` agora envia cards sem capítulo; `inventory.ts` omite capítulos da listagem. `getAtlasData`, páginas do Grimório, perfil/Mestre, mapas carregam conjuntos por feature. | Home/inventário corrigidos. Atlas tem catálogo nested global; mapas serializam JSON grande; páginas de editor/detalhe podem carregar capítulos completos por necessidade. Paginação/select e volume real ainda não medidos. |
| **Média — autenticação repetida** | `auth()` é chamado diretamente em diversas actions apesar de `getRequestSession` com React `cache()`; `getActiveMembership` também existe mas nem todos usam. | Cache cobre callers que escolhem helper; não normaliza todos. `getUserSettings` não usa o helper de sessão cached. |
| **Média — boundaries** | `app/(site)/loading.tsx`, `error.tsx` e loading em Atlas, Grimório, Inventário, Personagens. | “Nenhum loading/error” não é mais verdade. Outras rotas pesadas como mapas/configurações não têm loading próprio. |
| **Média — lint/testes** | `package.json` só tem `dev/build/start/lint`; não há arquivos de teste identificados. Última execução registrada de lint: 844 erros/1.653 avisos; gerado Prisma e seed CJS também aparecem. | CI existe, mas sem lint. Corrigir fonte por módulo; ignorar apenas arquivos realmente gerados. Não desligar regras amplamente. |
| **Média — estrutura/duplicação** | Actions são arquivos agregados; adaptação de DTO usa `as unknown as`/`any`; queries e writes em componentes via Server Actions; rota de mundo usa Prisma direto. | `character/profile.ts`, `inventory-books.ts`, componentes UI comuns e `catalogs.ts` já iniciam extrações. `registerSkillUse`/`upgradeSkill` convergem a helper, não são duas regras totalmente independentes. |
| **Baixa-média — áudio/PDF** | `TabBiblioteca.tsx` ainda oferece links para PDFs e textos de conteúdo Millie. `settings.ts` contém `sonsInterface`; action aceita chave, sem implementação de playback encontrada. | PDFs da Biblioteca ainda aparecem na UI; decisão de remover não foi aplicada. Não apagar arquivos PDF versionados. Som parece preferência inerte, não funcionalidade de áudio em execução. |
| **Baixa-média — lore/ruleset hardcoded** | `lib/raceDescription.ts`, `lib/utils/rank.ts`, `raceTraits.ts`, `favor.ts`, `catalogs.ts`, fields de Character/Skill. | Dados e regras Millie estão compilados no app. Precisam virar template/módulo importável; não editar conteúdo na fase de organização sem aprovação. |

## 7. Mudanças necessárias — ordem proposta e risco

Cada item deve começar por reconfirmar no código que ainda existe, criar branch/commit pequeno e não misturar mudança visual ou de regra.

| Ordem | Passo e objetivo | Arquivos/áreas principais | Risco | Migração? |
|---|---|---|---|---|
| 1 — Build/CI | Manter diretivas corretas; garantir workflow Ubuntu de generate/typecheck/build; adicionar lint somente após baseline ser limpo. | Nove TSX citados, `.github/workflows/ci.yml`, eslint config, package scripts. | Baixo; CI de lint cedo demais fica sempre vermelho. | Não. |
| 2 — Segurança | Reauditar lockfile; validar login/cadastro/upload; padronizar sessão/membership/role/resourceId e archived; revisar shape de dados e URL/upload/admin. | `lib/authorization.ts`, `app/actions/*`, `app/api/upload/route.ts`, Atlas/Grimório, testes. | Alto; regressão de permissões pode bloquear Mestre/Jogador ou abrir campanha errada. | Provavelmente não para autorização; dependerá de auditoria de dados. |
| 3 — Velocidade | Medir baseline das rotas; reduzir repetição session/membership, polls e consultas; manter `FOR UPDATE`; selects e paginação; consolidar query de mundo/layout/draft. | layouts/pages, `CampaignContext`, Orb, mapas, tarot, mundo, inventário, Atlas/Grimório. | Médio-alto; timing e consistência em recursos colaborativos. | Índices só se medição demonstrar necessidade; aditivos. |
| 4 — Remoção de áudio e PDFs | Retirar opção Biblioteca/links da navegação de Configurações e preferência de áudio inerte; manter arquivos PDF no Git; não tocar SVG. | `ConfiguracoesClient.tsx`, `TabBiblioteca.tsx`, `lib/types/settings.ts`, `app/actions/auth.ts`. | Baixo; confirmar se `sonsInterface` tem dados que precisem ser tolerados durante remoção. | Não (preferências JSON). |
| 5 — Pastas/módulos | Extrair por domínio com rotas finas, `features/<domínio>/server/{queries,commands}`, schemas, tipos e UI; migrar sem alterar comportamento. | `app/actions/`, `componentes/`, imports das páginas. Iniciar por `exploration`, `character`, `inventory`, `grimoire`. | Médio; import cycles, `use server`, client/server boundaries e rotas quebradas. | Não. |
| 6 — Modelos de universo | Definir templates globais publicados e cópias/overrides campaign-owned; associar campaign ao ruleset/template e módulos habilitados; manter regras no pacote de modelo. | `prisma/schema.prisma`, seed, Atlas/Race/RaceSkill/Ritual/Character/Grimoire actions. | Muito alto; dados globais referenciados por Character/progresso, unicidades e IDs existentes. | **Sim. Apenas migração aditiva**, plano de backfill/rollback, contagens e ensaio em cópia antes de produção. |
| 7 — Limpeza | Resolver lint por arquivo, remover `any`/casts quando possível, padronizar DTOs/erros/logs, cobertura de testes e documentação operacional. | `eslint.config.mjs`, `app/actions`, components, `lib`, CI. | Médio; mudança mecânica ampla pode afetar runtime. | Não. |

### Forma recomendada de organizar gradualmente

```text
app/                         rotas, layouts, API e composição
features/<domínio>/server/   queries, commands, schemas e autorização local
features/<domínio>/ui/       componentes e hooks exclusivos da feature
components/ui/               elementos visuais realmente reutilizados
lib/server/                  Prisma, sessão, serviços transversais
lib/shared/                  tipos e funções puras sem regra de universo fixa
prisma/                      schema, migrações, seeds e templates versionados
```

Não mover todos os componentes em uma operação. Server Actions ficam em módulos `'use server'` assíncronos; componentes client só recebem DTOs mínimos. Não introduzir sistemas externos de realtime pagos sem provar que cabem nos planos gratuitos.

## 8. Decisões que dependem da autora

| Decisão | Recomendação |
|---|---|
| O banco atual pode ser apagado e recomeçado? | **Não presumir que sim.** Até confirmação, preservar dados e preparar migrações aditivas. Se for apenas ambiente descartável sem usuários/dados úteis e houver backup, a autora pode autorizar explicitamente um reset; nunca executar reset/db push destrutivo sem essa autorização. |
| Quais itens são núcleo e quais são módulos opcionais? | Núcleo: conta, campanha, membros/papéis e capacidade de escolher/configurar modelo. Habilidades, inventário, mundos, mapas, Atlas, tarot, grimório e regras específicas como módulos que o Mestre habilita. |
| Como conteúdo Millie deve ser oferecido? | Publicar um template versionado “Millie Munds/Pontes Quebradas”, opcional ao criar campanha; campanha recebe cópia independente e pode customizar sem alterar o template nem outras campanhas. |
| Catálogo público deve aceitar contribuições de qualquer Mestre? | Começar com catálogo da plataforma editável por admins; Mestres personalizam cópia própria. Não permitir que campanha edite catálogo compartilhado. |
| Formato de customização de ficha/ruleset? | Definir primeiro as necessidades de outro RPG real; preferir pacote de sistema versionado e validação explícita a JSON totalmente livre. Decidir quais campos ficam comuns e quais são extensão do template. |
| Módulos devem ser opt-in/opt-out? | Recomendo configuração por campanha gravada no banco e defaults do template. Precisamos decidir se módulos podem ser ativados/desativados depois que há progresso salvo e o que acontece com dados ao desativar. |
| PDFs da Biblioteca saem agora? | Sim, conforme decisão informada: remover apenas a aba/links da UI. Manter os PDFs existentes em `public/assets/pdfs`; não os mover/apagar agora. |
| Áudio e a preferência `sonsInterface`? | Não criar áudio. Remover a preferência inerte na etapa autorizada; confirmar se deseja preservar a chave antiga em JSON por compatibilidade ou ignorá-la. |
| Região do Postgres e Vercel? | Ainda desconhecida. Obter região do banco e região das funções antes da otimização final de latência; buscar proximidade, respeitando disponibilidade do plano. |
| Testes e escopo da versão 1? | Priorizar smoke tests de auth/campanha/roles e testes de isolamento multi-tenant; autora define critérios finais de V1 e quais módulos são obrigatórios. |

## Diagnóstico corrente em uma frase

O projeto já passou por uma rodada importante de correções e algumas otimizações, então não se deve aplicar o diagnóstico antigo sem confirmação; o próximo salto é consolidar segurança e contratos de domínio, tornar o modelo Millie um template de sistema opcional, controlar módulos por campanha e reorganizar arquivos em mudanças pequenas, preservando dados até autorização explícita.
