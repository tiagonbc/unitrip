# UniTrip — instruções para o Claude Code

App de votação em família para escolher hotel de férias. Leia o [README.md](README.md) para a visão geral.

## Convenções

- Idioma: interface, comentários e documentos em pt-BR; identificadores de código em inglês.
- Mobile-first: tudo é desenhado para 375 px de largura dentro de um container de no máximo 520 px. Teste no Browser pane com o preset mobile, nos dois temas (claro e escuro).
- Estilos em `src/styles.css` com tokens em `:root` (areia, mar, coral, sol). Não espalhe cores soltas pelos componentes.
- Rotas por hash (`#/v/<slug>/...`) por causa do GitHub Pages; use `go()` e `back()` de `src/lib/router.ts`.

## Dados e segurança

- O Supabase é o projeto **study-library** (`pdztrtkiuwlhuqnwivxy`), compartilhado com outro app: todas as tabelas do UniTrip têm prefixo `unitrip_`. Nunca mexa nas tabelas sem prefixo.
- As tabelas têm RLS ligado e nenhuma política: o cliente só usa as funções RPC `unitrip_*` (security definer) que validam o token. Toda função nova precisa de `set search_path = public`, `revoke ... from public` e `grant execute ... to anon, authenticated` só se for pública.
- Migrations novas vão em `supabase/migrations/` e são aplicadas com a ferramenta de migration do Supabase.
- Dados vindos de sites e da IA são texto: renderize com React (nunca `dangerouslySetInnerHTML`) e passe links por `safeHref()`.

## Pesquisa de hotel

- `supabase/functions/unitrip-research/research.ts` é compartilhado: roda na Edge Function (Deno) e no navegador (importado pelo app). Use só `fetch` e APIs padrão; nada de Deno/Node.
- O servidor faz página + IA + geocodificação (`enrich: false`). O navegador faz `enrichLocation` (praias, aeroporto, fotos da região, OSRM), porque os servidores públicos do OpenStreetMap limitam IPs de servidores.
- Respeite as políticas do OpenStreetMap: Nominatim no máximo 1 consulta por segundo (o helper `nominatim()` já espaça) e nunca como autocompletar; sugestões enquanto digita vêm do Photon.
- A Edge Function deployada é uma cópia: depois de mudar `research.ts`, `ai.ts` ou `index.ts` em algo que o servidor usa, publique de novo (comando no README).
- A IA usa `claude-opus-5-5` com web search/fetch e a ferramenta `submit_research` (strict). Só roda com o segredo `ANTHROPIC_API_KEY`; há limites diários em `index.ts`.

## Comandos

- `npm run typecheck` antes de encerrar qualquer tarefa.
- `npm run dev` (porta 5180) ou o launch config `unitrip` no Browser pane.
- `node supabase/functions/unitrip-research/dev-run.ts <url> "<destino>"` testa a pesquisa sem IA.
