# Relatório de arquitetura e plano de reorganização

**Escopo:** leitura do estado atual de `millie/` para preparar uma futura reorganização. Nenhum código, schema, PDF ou SVG foi alterado para este relatório. **Data:** 9 de dezembro de 2026.

## 1. Resumo executivo

O projeto já tem uma separação inicial por responsabilidade: App Router em `app/`, componentes agrupados por área em `componentes/`, utilitários e tipos compartilhados em `lib/`, e schema/migrações/seeds em `prisma/`. Essa base permite reorganização incremental; não recomendo uma reescrita nem mover todos os arquivos de uma vez.

Os principais riscos arquiteturais são a fronteira pouco nítida entre ações, acesso a dados e regra de domínio; autorização inconsistente em actions antigas; conteúdo de campanha misturado com catálogos globais; e ausência de uma barreira de lint/testes que mantenha o código organizado. Alguns problemas do diagnóstico antigo já foram corrigidos nos commits presentes na branch atual. Outros seguem abertos.

**Direção recomendada:** manter Next.js e Prisma, tornar rotas finas, agrupar código novo por feature/domínio, centralizar autorização e validação no lado do servidor, e separar modelos globais reutilizáveis de conteúdo pertencente a uma campanha. Fazer a transição módulo a módulo, com testes e migrações aditivas, sem alterar regras ou lore nesta etapa.

## 2. Mapa atual do repositório

| Área | Conteúdo observado | Responsabilidade atual |
|---|---|---|
| Raiz do repositório | `.github/workflows/ci.yml` e pasta `millie/` | CI fica fora do diretório do app; o workflow define `millie` como `working-directory`. |
| `millie/app/` | Grupos `(auth)` e `(site)`, páginas e `api/` | Rotas App Router, layouts, boundaries e endpoint de upload. |
| `millie/app/actions/` | Actions de auth, campanha, personagem, inventário, mundo, mapa/exploração, grimório, habilidade, tarot, regras, condições e notificações | Mistura consultas e comandos de servidor, validação, autorização e coordenação Prisma. Alguns domínios foram extraídos (`character/profile.ts`, `inventory-books.ts`). |
| `millie/componentes/` | Pastas por feature (`atlas`, `grimorio`, `inventario`, `mapas`, `perfil`, `personagens`, etc.) e componentes comuns (`ui`) | Interface; componentes de página e modais ainda importam Server Actions diretamente. |
| `millie/lib/` | `authorization.ts`, `validation.ts`, `rateLimit.ts`, `prisma.ts`, `catalogs.ts`, `contexts/`, `hooks/`, `types/`, `utils/` | Serviços comuns, tipos, catálogos, hooks e funções utilitárias. `generated/` contém código gerado pelo Prisma. |
| `millie/prisma/` | `schema.prisma`, migrações, `data/ritual-catalog.json`, seeds | Persistência e dados iniciais. O schema combina entidades de campanha com catálogos globais. |
| `millie/public/assets/` | Imagens raster e outros recursos públicos | Ativos estáticos. PDFs e SVGs ficam explicitamente fora da reorganização. |
| `millie/docs/` | Capturas de tela e documentação | Já há imagens de referência; este relatório será acrescentado aqui. |

As maiores actions encontradas incluem `exploration.ts` (~64,5 KB), `character.ts` (~34 KB), `inventory.ts` (~35 KB), `grimoire.ts` (~33 KB), `rules.ts` e `skill.ts` (~27 KB cada). O `package.json` declara `dev`, `build` e `lint`, mas não declara scripts de teste nem de typecheck. A saída gerada do Prisma está sob `lib/generated/prisma`, o que também deve ser considerado pela configuração de lint.

### Fluxo conceitual atual

```text
App Router (app/(site), app/(auth), app/api)
       ├── Server Actions (app/actions)
       │      ├── autorização/validação (lib)
       │      └── Prisma/PostgreSQL (prisma/schema.prisma)
       └── UI (componentes por feature)
              ├── Server Actions
              └── hooks/contexts (lib)
Imagens ── Vercel Blob; conteúdo estático ── public/assets
```

## 3. Revalidação do diagnóstico anterior

| Item | Estado no código atual |
|---|---|
| `'use client'` abaixo de import nos nove componentes citados | Corrigido nos commits da fase 0.1; esses arquivos já iniciam pela diretiva. |
| CI básico | Existe em `.github/workflows/ci.yml`: `npm ci`, Prisma generate, TypeScript e build. Ainda não executa lint. |
| Dependências vulneráveis | As versões mínimas pedidas foram atualizadas na branch. Uma nova consulta ao `npm audit --omit=dev` não pôde ser concluída nesta revisão por indisponibilidade de DNS para `registry.npmjs.org`. A última auditoria registrada após as atualizações ainda tinha quatro vulnerabilidades altas ligadas à árvore do `@vercel/blob`; não houve uso de `--force`. Revalidar quando o registry estiver acessível. |
| Dados globais editáveis por qualquer Mestre | Corrigido para os comandos de Atlas, `RaceSkill`, catálogo de rituais e configuração do grimório: usam `requireAdmin()`. A leitura do Atlas limita `MASTER_ONLY` e `masterNotes` a admins. `ADMIN_EMAILS` ausente resulta em nenhum admin. |
| `getUniverses` sem login/visibilidade | Login e filtro de visibilidade foram adicionados. A escolha da campanha ali ainda consulta associação diretamente e não filtra campanha arquivada; deve ser consolidada com o helper de associação ativa. |
| Fichas de outros personagens para jogador | Corrigido em `getCharactersByActiveCampaign`: outros desbloqueados recebem shape reduzido de card; o personagem do jogador mantém dados completos. |
| Cartas especiais graváveis diretamente | A action pública `saveSpecialCard` não aparece mais. `drawNormalCard` sorteia e grava a carta especial no servidor, dentro de transação. |
| Upload sem limite | Corrigido: endpoint autenticado aplica limite de 30 envios por usuário por hora. |
| URLs de imagem | `validateImageUrl` está presente nos formulários/actions de mundo, inventário e livro. A revisão anterior registrou verificação dos registros antigos sem caminhos rejeitados. |
| Permissão ativa inconsistente | Parcial. `lib/authorization.ts` centraliza sessão/admin/associação e inclui `campaign.archived: false`; Atlas, exploração, mundo e parte de inventário usam o helper. Permanecem consultas diretas a `CampaignMember` em ações de personagem, campanha e inventário, algumas sem filtro de arquivamento. |
| Headers de segurança | Presentes em `next.config.ts`: nosniff, frame deny, referrer policy e permissions policy. |
| Cópia de campos ao dividir pilha | A revisão anterior confirmou que o SQL de cópia já preserva `consumableType`, equipamento e layout. Sem alteração necessária. |
| `loading.tsx` e `error.tsx` | Adicionados boundaries para o grupo `(site)` e loading para rotas pesadas como personagens, inventário, grimório e Atlas. Verificar cobertura das demais rotas na etapa de UX. |
| Consultas de capítulos | A listagem de mundos retorna shape de card; o conteúdo é carregado no detalhe/editor. A listagem de inventário devolve livros sem capítulos. |
| Perfil e personagem | A listagem de personagens usa `select` para cards e busca ficha completa separadamente para quem pode vê-la. Ainda há consultas amplas a inventário em algumas ações e páginas a revisar. |
| Polling | Hook comum pausa em aba oculta. `CampaignOrb` está em 10 s e `PlayerExplore` em 5 s; `CampaignContext` segue em 15 s, `MapsHome`/`MapEditor` em 8 s e tarot/leitura em 3 s. A meta de reduzir chamadas deve ser revisitada com medição de uso e custo. |
| Auditoria de lint | A última execução registrada encontrou 844 erros e 1.653 avisos. Há erros de código-fonte, código gerado e seed CJS. Quatro arquivos alterados na correção mais recente passaram isoladamente. Lint não foi adicionado ao CI porque o job falharia no estado atual. |
| Tempos e regiões | Não há medição comparável salva para as cinco rotas nem informação sobre regiões do banco/Vercel. A usuária informou que não sabe as regiões agora. |

Os comandos de validação recentes também encontraram bloqueio `EPERM` ao substituir o engine DLL do Prisma no Windows. `npx tsc --noEmit` passou e `npx next build --webpack` passou; `npm run build` não completou porque começa por `prisma generate` e bateu no mesmo bloqueio. Isso é limitação do ambiente local, não uma conclusão de que o workflow Linux falhará.

## 4. Arquitetura-alvo proposta

Preservar `app/` como camada de rotas e composição. Para cada feature, organizar a lógica nova em uma pasta com fronteiras explícitas:

```text
app/                         rotas, layouts e endpoints HTTP
features/
  campaigns/                 ações de campanha, membros e convites
  characters/                consultas, comandos, validação, tipos
  inventory/                 itens, livros, equipamento
  worlds/                    mundos e capítulos
  exploration/               mapas, presença e progresso
  grimoire/                  rituais e progressão
  atlas/ skills/ tarot/ ...   outros domínios
  <feature>/components/       UI própria da feature
  <feature>/server/           queries, commands e acesso Prisma
  <feature>/schemas.ts        validação de entrada
components/ui/                UI verdadeiramente compartilhada
lib/server/                   sessão, autorização e serviços transversais
lib/shared/                   tipos/formatadores puros usados nos dois lados
prisma/                       schema, migrações e seeds
```

Esse é um destino gradual, não uma exigência de mover tudo. Em Next.js, manter arquivos `'use server'` dedicados a exports de ações assíncronas; componentes cliente não devem ganhar acesso indireto ao Prisma. Cada query deve expressar o shape da tela com `select`, e cada command deve validar entrada, exigir identidade e autorização para a campanha/entidade exata, executar transação quando necessário e revalidar apenas as rotas afetadas.

### Separar plataforma e conteúdo de campanha

Hoje `Universe`, `UniverseWorld`, `Race`, `RaceSkill`, `RitualCatalogEntry` e `GrimoireConfig` são globais. O admin central protege a edição, mas não atende a visão futura de qualquer Mestre criar sua própria configuração. Proponho o modelo em duas camadas:

1. **Modelos públicos da plataforma:** exemplos opcionais, mantidos por admins e sem vínculo obrigatório com Millie Munds.
2. **Conteúdo da campanha:** entidades próprias da campanha, criadas do zero ou copiadas de um modelo no ato de criação/adaptação.

Não alterar ownership ou adicionar FKs antes de inventariar registros e definir a transição. Quando aprovada, planejar migração aditiva, backfill reversível, validação de contagens e período compatível de leitura/escrita. Nenhum `db push`, reset ou migração destrutiva.

## 5. Plano de reorganização proposto (aguarda aprovação)

1. **Congelar o mapa e decidir contratos:** aprovar limites dos domínios, modelo de templates versus dados de campanha, política de visibilidade e papéis. Registrar baseline de typecheck/build/lint e, quando disponível, tempos e região Vercel/Postgres.
2. **Base de qualidade:** excluir somente arquivos gerados do lint, corrigir erros por feature, adicionar testes de autorização/serialização/fluxos críticos e então exigir lint + typecheck + geração Prisma + build no CI. Não esconder erros via desativação ampla de regras.
3. **Camada comum de servidor:** consolidar sessão, campanha ativa não arquivada, autorização por recurso, validação e erros de domínio. Migrar uma action por vez e cobrir cada fluxo com testes.
4. **Extrair domínios em lotes pequenos:** campanha; personagem; inventário/livros; mundo/capítulos; exploração; Atlas/habilidades; grimório/tarot/regras; notificações. Para cada lote: confirmar defeito atual, mover sem mudar comportamento, testar, revisar diff e commitar separadamente.
5. **Conteúdo multi-campanha:** aprovar schema e plano de migração aditiva antes de qualquer DDL; prototipar numa cópia de dados, preservar registros atuais e validar que novo Mestre consegue criar/adaptar conteúdo sem depender do admin central.
6. **Preparar a próxima interface e funcionalidades:** estabilizar contratos de dados/actions e componentes compartilhados; então implementar layout e features futuras como mudanças independentes. Áudio permanece fora do escopo; PDFs da Biblioteca podem sair da interface sem apagar PDFs versionados; SVGs não serão tocados.
7. **Custo e operação:** reduzir polling global, usar consulta leve com visibilidade de aba, carregar capítulos sob demanda, limitar selects/paginação e otimizar imagens Blob; medir chamadas e transferência antes/depois para manter compatibilidade com planos gratuitos.

## 6. Critérios de aceite por lote

- O diff não altera lore, regras do RPG, aparência não solicitada, PDFs nem SVGs.
- A autorização é conferida no servidor para cada ação e sempre vinculada à campanha não arquivada e ao recurso alvo.
- A consulta retorna somente dados necessários à tela e ao papel do usuário.
- TypeScript, lint do escopo, testes pertinentes e build passam; migrações são aditivas e revisadas antes de execução.
- Há um commit pequeno por tarefa em branch própria, com passos de teste e variáveis/configuração descritos.

## 7. Aprovação necessária antes da implementação

Este documento é uma proposta. Aguardam decisão: (a) aprovar a estrutura incremental `features/*`; (b) aprovar a divisão entre modelos globais e conteúdo de campanha; (c) escolher a ordem dos lotes; (d) decidir se a remoção dos PDFs da Biblioteca entra antes ou junto da próxima mudança de layout. Até isso ser aprovado, não iniciar reorganização de código, schema ou interface.
