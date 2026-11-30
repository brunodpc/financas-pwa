# Finanças · Controle pessoal

PWA (Progressive Web App) de controle financeiro pessoal, inspirado em uma planilha do Google Sheets com 15 abas normalizadas. O projeto transforma essa estrutura em um aplicativo **mobile-first**, com lançamentos, parcelas, cartões, pessoas, regras de resumo e dashboard — pronto para virar portfólio no GitHub.

> **Privacidade:** todos os nomes, valores e descrições incluídos neste repositório são **fictícios**. Nenhum dado da planilha original (salários, pessoas reais, gastos reais) foi copiado para cá.

## Funcionalidades

- **Resumo mensal** com receitas, gastos fixos, variáveis, investimentos e saldo
- **Filtros** por mês, cartão e pessoa; evolução em 6 meses e distribuição por categoria
- **CRUD de lançamentos** com data, descrição, valor, forma de pagamento, cartão, conta, pessoa, status, tag, observações e **parcelamento automático** (cria uma linha por mês)
- **Autocategorização**: ao digitar a descrição, regras regex cadastradas em Tags sugerem a categoria
- **Catálogos editáveis**: categorias, subcategorias, cartões, contas, pessoas, formas de pagamento, status, tags, configuração do resumo e cofrinhos
- **Exportação CSV** dos lançamentos filtrados e **backup/importação JSON** de todas as tabelas
- **Inserção em massa**: cole o texto gerado pela IA (o mesmo que iria para o Sheets) ou leia um **PDF de fatura** no navegador, revise a prévia e confirme tudo de uma vez
- **Modo demo sem backend**: dados fictícios no `localStorage`, ideal para demonstrar no celular sem configurar nada
- **Modo nuvem com Supabase**: autenticação e persistência com Row Level Security por usuário
- **PWA instalável**: funciona como app na tela inicial do celular e abre offline (app shell em cache)

## Stack

React 19 + TypeScript + Vite 6 + React Router 7, Supabase JS, ícones Lucide, CSS puro com variáveis de tema. Sem framework de UI pesado e sem biblioteca de gráficos — os gráficos são SVG/CSS.

## Rodando localmente

```bash
npm install
npm run dev
```

Abra `http://localhost:5173`. Sem variáveis de ambiente, o app entra em **modo demo** com dados fictícios gerados deterministicamente (~300 lançamentos em 4 meses).

Outros comandos:

```bash
npm run typecheck   # checagem de tipos
npm run build       # build de produção em dist/
npm run preview     # serve o build localmente
```

### Instalando no celular

1. Public no GitHub Pages (ou rode `npm run preview` na mesma rede).
2. Android/Chrome: menu ⋮ → **Instalar app**.
3. iPhone/Safari: botão Compartilhar → **Adicionar à Tela de Início**.

O service worker guarda o casco do app em cache, então a navegação abre mesmo sem conexão (os dados do modo demo já estão no navegador).

## Conectando ao Supabase

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Em **SQL Editor**, rode `supabase/migrations/0001_initial.sql`. Isso cria as 11 tabelas com chave composta `(user_id, id)` e políticas de RLS para cada uma.
3. Rode `supabase/migrations/0003_grants.sql` para conceder privilégios de tabela às roles `anon`/`authenticated`. Sem isso, o RLS existe mas o PostgREST devolve `42501 permission denied`. As tabelas de convite ficam de fora desse grant.
4. Para beta fechado, rode também `supabase/migrations/0002_beta_invites.sql` (convites por e-mail/domínio).
5. Habilite o login por e-mail em **Authentication → Providers** e desative o cadastro livre.
6. Copie `.env.example` para `.env.local` e preencha:

   ```env
   VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
   VITE_SUPABASE_ANON_KEY=sb_publishable_ou_anon_key_publica
   VITE_DISABLE_SIGNUP=true
   ```

7. Reinicie o servidor. A tela de login aparecerá; após entrar, o app carregará os dados do usuário.

Para popular uma conta nova, há duas opções:

- No app: use o modo demo, exporte o JSON em **Ajustes** e importe-o já autenticado.
- No SQL Editor: rode `supabase/seed.sql` e chame `select public.seed_demo_data('UUID_DO_USUARIO'::uuid);`. A função é executável apenas pelo dono do projeto.

> A chave `anon` é pública por design. A segurança vem das políticas de RLS: cada usuário só lê/escreve linhas com o próprio `user_id`. Como dono do projeto, você ainda consegue consultar tudo pelo SQL Editor (`service_role` ignora RLS) — comunique isso aos participantes do beta.

## Beta fechado com amigos

A migração `0002_beta_invites.sql` cria duas listas administradas apenas pelo dono do projeto:

```sql
-- 1) liberar e-mails específicos
insert into public.beta_invites (email, note)
values ('amigo@empresa.com', 'Beta trabalho');

-- 2) ou liberar um domínio inteiro
insert into public.beta_allowed_domains (domain) values ('empresa.com');
```

Só depois disso use **Authentication → Users → Invite user** no Supabase. Um trigger em `auth.users` bloqueia qualquer e-mail que não esteja nas listas acima, mesmo que o cadastro livre esteja ativado no painel. Para revogar o acesso:

```sql
update public.beta_invites set active = false where email = 'amigo@empresa.com';
```

No site publicado, defina `VITE_DISABLE_SIGNUP=true` para esconder a aba "Criar conta": os convidados recebem o link do Supabase, definem a senha e fazem login normalmente. Cada participante enxerga apenas os próprios lançamentos.

Antes de convidar: configure em **Authentication → URL Configuration** a Site URL `https://brunodpc.github.io/financas-pwa/` e o redirect `https://brunodpc.github.io/financas-pwa/**`, e crie os secrets `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_DISABLE_SIGNUP` no repositório (veja o próximo capítulo).

> Para login com Google, mantenha **Allow new users to sign up** ativado no Supabase. O bloqueio real é o trigger da migração `0002` — ele só deixa entrar e-mails presentes na allowlist. O app continua escondendo "Criar conta" quando `VITE_DISABLE_SIGNUP=true`.

## Login com Google e backup no Drive

O botão **Entrar com Google** usa o provider do Supabase. O token de acesso do Google fica na sessão do Supabase (não no `localStorage` do app) e é usado apenas sob demanda, no botão **Enviar para o Drive** em **Ajustes**.

Configuração feita no Google Cloud (projeto `financas-pwa-beta`):

1. **Google Auth Platform → Branding/Público-alvo**: app externo, status "Testando", com os e-mails dos participantes como usuários de teste (limite de 100). Depois de adicionar e-mails, clique em **Salvar** na página — basta fechar o diálogo sem salvar e o testador continua bloqueado com `403 access_denied`.
2. **Acesso a dados**: escopo `https://www.googleapis.com/auth/drive.file` — o app só vê/cria arquivos que ele mesmo gerou, não o Drive inteiro. Também é necessário `openid`.
3. **APIs e serviços → Biblioteca → Google Drive API → Ativar**. Sem isso o upload devolve `403 The Google Drive API has not been used in project ...`.
4. **Clientes**: ID do cliente Web com origem `https://brunodpc.github.io` e redirect `https://<projeto>.supabase.co/auth/v1/callback`. O Client Secret vai **somente** no Supabase (Authentication → Providers → Google), nunca no repositório.
5. No app, `signInWithGoogle()` pede os escopos `openid email profile drive.file`; o Supabase devolve `provider_token` na sessão e `uploadBackupToDrive()` envia um JSON novo via Drive API (`multipart/upload`).

Se o token ainda não trouxer `drive.file` (erro `SCOPE_INSUFFICIENT`), saia e entre com Google outra vez para aprovar o consentimento incremental "quer mais acesso". Também é comum a conta ter sido criada por convite por e-mail e depois vinculada ao Google — nesse caso `app_metadata.provider` continua `email`, e o app verifica `app_metadata.providers` para liberar o botão do Drive.

O Drive é **destino de backup**, não fonte da verdade: o banco continua no Supabase, com RLS por usuário. Para revogar o acesso do app ao Drive, o usuário pode remover o app em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Inserção em massa (texto da IA ou PDF)

A tela **Importar em massa** (menu lateral ou botão em Lançamentos) aceita:

- **Tabela copiada do Google Sheets**: colunas separadas por tabulação, `;` ou `,`; cabeçalhos em português (`data`, `descricao`, `valor`, `categoria`, `forma_pagamento`, etc.).
- **JSON** com uma lista de objetos, usando os mesmos nomes de campos.
- **Texto livre / linhas de fatura**: cada linha com data, descrição e valor (ex.: `12/11 energia elétrica R$ 238,90`).
- **PDF**: o arquivo é lido com `pdfjs-dist` **dentro do navegador**. O texto extraído aparece no campo editável; nada é enviado para servidores externos, não há chave de IA no front nem custo de API.

O parser preenche valores padrão a partir dos catálogos, aplica as regras de **Tags** para categorizar quando a coluna não vem preenchida, reconhece valores negativos como despesa e mostra uma prévia editável (data, descrição, valor e categoria) antes de gravar. O botão **Confirmar** usa o mesmo `saveMany` do CRUD, respeitando RLS no modo nuvem.

Quando um campo de categoria, subcategoria, pessoa, cartão, conta, forma de pagamento ou status **não existe no seu usuário**, a importação **cria** esses itens no seu próprio escopo antes de salvar os lançamentos, para que o mapeamento seja feito de uma vez. No modo demo, cria no `localStorage` do próprio navegador.

> PDFs com texto em imagem (faturas escaneadas) precisam de OCR; a extração atual cobre apenas PDFs com texto selecionável. Nesse caso, peça o texto já estruturado à IA e cole na tela.

## Publicando no GitHub Pages

1. Crie um repositório e envie **o conteúdo desta pasta** como raiz do repositório:

   ```bash
   cd financas-app
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/SEU-USUARIO/SEU-REPO.git
   git push -u origin main
   ```

2. No repositório, vá em **Settings → Pages → Build and deployment** e escolha **GitHub Actions**.
3. O workflow `.github/workflows/deploy.yml` instala, checa tipos, gera `dist/` e publica a cada push em `main`.
4. Para o beta com Supabase, crie em **Settings → Secrets and variables → Actions** os secrets `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_DISABLE_SIGNUP`. O workflow injeta esses valores no build; se estiverem vazios, o site continua em modo demo.
5. Se o projeto ficar em uma subpasta do repositório, ajuste `path: dist` no workflow e o `base` em `vite.config.ts`.

O `base: './'` do Vite permite que os assets funcionem em qualquer caminho, inclusive `https://usuario.github.io/repo/`.

## Modelo de dados

| Tabela | Origem na planilha | O que guarda |
| --- | --- | --- |
| `transactions` | Movimentacao | Lançamentos com IDs, parcelas, status e mês de pagamento |
| `categories` / `subcategories` | Categorias / Subcategorias | Classificação com cor e ícone |
| `cards` / `accounts` | Cartoes / Contas | Cartões, limites, fechamento e contas |
| `people` | Pessoas | Rateios, familiares e vínculos |
| `payment_methods` / `statuses` | FormasPagamento / Status | Domínios de apoio |
| `tags` | Tags | Regras regex de autocategorização |
| `config` | Resumo_Config | Quais categorias formam cada bloco do resumo |
| `savings` | Bloco "cofrinhos" do Resumo | Metas de reserva |

O cálculo do dashboard vive em `src/lib/metrics.ts`: ele replica a lógica do Resumo usando o `month_payment` e os blocos de configuração, em vez de depender de fórmulas do Google Sheets.

## Estrutura

```
src/
  components/     UI reutilizável, gráficos, layout, toasts
  context/        DataContext (estado, CRUD, filtros, autenticação)
  lib/            format, seed anonimizado, repository, metrics, supabase
  pages/          Dashboard, Lançamentos, Formulário, Importar em massa, Catálogos, Ajustes, Login
supabase/         migração SQL e seed opcional
.github/workflows deploy do GitHub Pages
```

## Próximos passos possíveis

- Edição de uma série inteira de parcelas de uma vez
- OCR para faturas escaneadas e importação de extratos OFX
- Gráfico de saldo acumulado e metas por categoria
- Notificações de vencimento de cartão
- Login com Google via Supabase OAuth

## Licença

MIT — use como quiser, inclusive como base para seu próprio controle financeiro.
