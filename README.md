# UniTrip

Votação em família para escolher o hotel das férias. Quem organiza cola os links dos hotéis; o UniTrip pesquisa cada um (fotos, localização, distância até a praia, aeroporto e pontos da viagem, briefing e uma nota de 0 a 10) e todo mundo vota pelo celular.

## Como usar

1. Abra o app e toque em **Criar votação de hotel**. Informe nome da viagem, destino, datas e os lugares importantes (praia, parque, aeroporto…).
2. Cole o link de cada hotel (site oficial, Booking, Decolar, TripAdvisor ou Google Maps). Confira a revisão: nome, fotos, posição no mapa, preço.
3. Toque em **Convidar** e mande o link pelo WhatsApp. Cada pessoa entra com nome e e-mail e vota.
4. Na aba **Resultado** você vê quem votou em quê, compara os hotéis lado a lado e encerra a votação.

Dicas:
- Links do site oficial do hotel trazem mais fotos. Booking e Airbnb bloqueiam leitura automática: sem a pesquisa com IA, o app usa só o nome do link e o mapa.
- Guarde o **link de organizador** (Ajustes) para administrar a votação em outro aparelho.
- Trocou de celular? Entre de novo com o mesmo e-mail e seu voto volta.

## Pesquisa com IA (opcional, recomendado)

Com uma chave da API da Anthropic, a pesquisa usa Claude com busca na web: nota dos hóspedes, faixa de preço, fotos de várias fontes, briefing escrito, pontos fortes e de atenção e nota por categoria.

1. Crie uma chave em https://console.anthropic.com (é paga por uso).
2. No painel do Supabase do projeto, vá em **Edge Functions → Secrets** e crie o segredo `ANTHROPIC_API_KEY` com a chave.
3. Opcional: `UNITRIP_MODEL` troca o modelo (padrão `claude-opus-5-5`).

Limites embutidos para controlar custo: 30 pesquisas com IA por votação por dia e 120 no total por dia.

## Arquitetura

- **App** (`src/`): React + TypeScript + Vite, rotas por hash, mapa com Leaflet/OpenStreetMap. Publicado no GitHub Pages pelo workflow `.github/workflows/deploy.yml` a cada push na `main`.
- **Banco** (`supabase/migrations/`): tabelas `unitrip_*` no Supabase, todas com RLS e sem acesso direto. O app só chama funções RPC (`unitrip_get_trip`, `unitrip_vote`…) que validam o token de cada participante.
- **Pesquisa** (`supabase/functions/unitrip-research/`): Edge Function que lê a página do hotel, chama a IA (se configurada) e acha o hotel no mapa. As distâncias (praias, aeroporto, mercado, tempo de carro) e as fotos da região são calculadas no navegador de quem adiciona o hotel, com OpenStreetMap, OSRM e Wikimedia Commons.

## Desenvolvimento

```bash
npm install
npm run dev          # http://localhost:5180
npm run typecheck
npm run build
node supabase/functions/unitrip-research/dev-run.ts <link-do-hotel> "Destino"   # testa a pesquisa sem IA
```

Publicar a Edge Function depois de mudar `supabase/functions/unitrip-research/`:

```bash
npx supabase functions deploy unitrip-research --project-ref pdztrtkiuwlhuqnwivxy --no-verify-jwt
```
