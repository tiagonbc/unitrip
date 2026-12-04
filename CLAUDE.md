# UniTrip — instruções para o Claude Code

App de votação em família para escolher hotel de férias. Leia o [README.md](README.md) para a visão geral.

## Convenções

- Idioma: interface, comentários e documentos em pt-BR; identificadores de código em inglês.
- Mobile-first: tudo é desenhado para 375 px de largura dentro de um container de no máximo 520 px. Teste no Browser pane com o preset mobile, nos dois temas (claro e escuro).
- Estilos em `src/styles.css`, visual editorial. Tokens em `:root`: fundo alabastro (`--bg`), superfícies (`--surface*`), texto (`--ink*`), pinho para ações (`--primary`) e terracota só para notas e selos (`--accent`); `--coral` e `--sun` ficaram como apelidos do terracota. A paleta escura fica no bloco `prefers-color-scheme: dark`. Títulos em Newsreader (`--display`), o resto em Inter (`--font`). Não espalhe cores soltas pelos componentes.
- Rotas por hash (`#/v/<slug>/...`) por causa do GitHub Pages; use `go()` e `back()` de `src/lib/router.ts`.

## Dados e segurança

- O Supabase é o projeto **study-library** (`pdztrtkiuwlhuqnwivxy`), compartilhado com outro app: todas as tabelas do UniTrip têm prefixo `unitrip_`. Nunca mexa nas tabelas sem prefixo.
- As tabelas têm RLS ligado e nenhuma política: o cliente só usa as funções RPC `unitrip_*` (security definer) que validam o token. Toda função nova precisa de `set search_path = public`, `revoke ... from public` e `grant execute ... to anon, authenticated` só se for pública.
- Migrations novas vão em `supabase/migrations/` e são aplicadas com a ferramenta de migration do Supabase.
- Dados vindos de sites e da IA são texto: renderize com React (nunca `dangerouslySetInnerHTML`) e passe links por `safeHref()`.

## Convidados e e-mail

- A entrada pede só nome e e-mail. O voto é de cada pessoa, nunca do quarto: não some quartos ou pessoas junto com votos.
- Logo depois do voto, o app pergunta "Você é quem reserva o quarto?" (`unitrip_participants.books_room`: null = não respondeu, false = vai no quarto de outra pessoa, true = reserva). `unitrip_set_books_room` grava a resposta; "não" apaga `guests`, `rooms` e `people` da pessoa. Só quem reserva manda a lista de hóspedes por quarto (`guests`: `[{guests:[{name, age}]}]`, age null = adulto). `unitrip_set_guests` valida, recalcula `rooms` e `people` e marca `books_room = true`. `unitrip_group_of` ignora quem respondeu não. Os nomes só vão para o organizador e para a própria pessoa; todo mundo recebe `get_trip.group` (ocupação dos quartos, sem nomes) para montar o link de disponibilidade.
- Participantes têm `rooms` e `people` (opcionais no banco, calculados da lista de hóspedes). Convites por e-mail ficam em `unitrip_invites`. Só o organizador recebe essa lista, em `get_trip.invites`.
- O mesmo e-mail recupera o participante (troca de celular), menos o do organizador: `unitrip_join` recusa com o código `UTADM`, e a tela de entrada oferece mandar o link de organizador para esse e-mail (`unitrip-email`, kind `organizer_recover`). Quem pede nunca recebe o token.
- E-mails saem pela Edge Function `unitrip-email` (Gmail SMTP 465 via nodemailer, segredos `GMAIL_USER`/`GMAIL_APP_PASSWORD`), com limites em `unitrip_email_log`.
- Sem os segredos, a função responde 503 `{configured:false}`. Nesse caso o app usa `mailto:`; veja `src/lib/invite.ts`.
- Conteúdo do organizador (título, mensagem, nomes) entra no HTML do e-mail sempre por `esc()`, e no assunto por `oneLine()`.

## Votação

- O organizador escolhe os hotéis da votação (`unitrip_hotels.in_ballot`, `unitrip_set_ballot`) e o prazo (`unitrip_trips.vote_deadline`, último dia, horário de Brasília, `unitrip_set_deadline`). `get_trip` só manda hotéis fora da votação para o organizador; no app, `ballotView()` dá a votação como a família vê.
- Votar, trocar e tirar o voto (`unitrip_clear_vote`) só valem com `unitrip_voting_open()`: votação aberta e prazo não vencido. Use `votingOpen(trip)` no app, não `trip.status`. Tirar um hotel da votação apaga os votos nele (o app avisa antes).
- "Apagar" no detalhe do hotel remove de vez; para só esconder da família, é "Tirar da votação".

## Pesquisa de hotel

- `supabase/functions/unitrip-research/research.ts` é compartilhado: roda na Edge Function (Deno) e no navegador (importado pelo app). Use só `fetch` e APIs padrão; nada de Deno/Node.
- O servidor faz página + IA + geocodificação (`enrich: false`). O navegador faz `enrichLocation` (praias, aeroporto, fotos da região, OSRM), porque os servidores públicos do OpenStreetMap limitam IPs de servidores.
- Respeite as políticas do OpenStreetMap: Nominatim no máximo 1 consulta por segundo (o helper `nominatim()` já espaça) e nunca como autocompletar; sugestões enquanto digita vêm do Photon.
- Nos arquivos das Edge Functions, não escreva escapes Unicode de 4 dígitos (barra invertida, u, código) em regex ou strings: o deploy pela ferramenta MCP troca o escape pelo próprio caractere. Para acentos use classes como `\p{M}` com a flag `u`.
- A Edge Function deployada é uma cópia: depois de mudar `research.ts`, `ai*.ts` ou `index.ts` em algo que o servidor usa, publique de novo (comando no README).
- A IA é escolhida pelo segredo que existir na Edge Function: `GEMINI_API_KEY` (padrão do projeto) usa `ai-gemini.ts`. É REST `generateContent` com `gemini-3.8-flash`, Busca Google + URL context e saída JSON por schema. Se o plano ou o modelo recusar a busca ou o schema, ele tenta de novo sem eles. Em 503 ou falta de cota, passa para os modelos de reserva em `GEMINI_FALLBACK_MODELS`. Sem a chave do Gemini, `ANTHROPIC_API_KEY` usa `ai.ts` (Claude). Formato, regras e normalização ficam em `ai-shared.ts`. Há limites diários em `index.ts`.

## Fotos dos hotéis

- Fotos do site oficial do próprio hotel têm preferência:
  - Se a página inicial tem menos de 15 fotos, `moreSiteImages` busca nas páginas internas (galeria, acomodações, lazer).
  - Se o link era de reserva ou mapa, a IA devolve `official_site` e as fotos de lá vão na frente.
  - Fotos de outros sites que a IA achar só entram se o site do hotel trouxer menos de 5.
- `IMG_BAD`/`IMG_BAD_2` e `TESTIMONIAL_CTX` descartam logos, fundos, panfletos de promoção e fotos de hóspedes (seções de depoimentos).
- `imageKey` junta a mesma foto em tamanhos diferentes, e `photoScore` escolhe a capa: a primeira foto mostra o hotel todo (fachada, prédio, vista aérea), nunca um item; piscina e quartos vêm depois, trilhas e passeios por último.
- Links de foto que expiram (Google Sites `sitesv-images-rt`, Facebook/Instagram com `oe=`) são copiados pela Edge Function para o bucket público `unitrip-photos` (`rehost.ts`); a foto que não deu para copiar sai da lista com aviso. "Refazer" do mesmo link mantém cotação, alimentação, observação, link de reservas, fotos coladas e a posição exata no mapa. Cópias em PNG (no Google Sites, em geral o logo) vão para o fim da lista, longe da capa.
- Fotos da região (Wikimedia) nunca se passam por fotos do hotel: o cartão mostra o aviso "Fotos da região, não do hotel". A capa da votação usa só fotos de hotel (`tripCover`).
- Na revisão, o organizador tira fotos e escolhe a capa (★).
- Sites montados por JavaScript (ex.: plataforma Foco/motor-reserva) chegam vazios ao servidor: o aviso pede para colar links de fotos na revisão. Não chame APIs internas desses sites fingindo ser o navegador.

## Datas, preço e disponibilidade

- As datas da viagem (entrada e saída) são obrigatórias no app (`datesError` em `TripForm.tsx`); o banco só garante a ordem e no máximo 60 noites.
- Preço e vaga nunca vêm da IA. `HotelData.quote` é a cotação registrada pelo organizador (diária do quarto, ocupação do quarto, total do grupo opcional, o que inclui, datas cotadas, vaga, origem, condições).
- O preço mostrado é sempre a diária de UM quarto (`quote.roomNight`, com `basis` = ocupação, ex.: "2 adultos"), qualquer que seja o número de quartos do grupo. O total do grupo só aparece como informação extra no detalhe. Se as datas da viagem mudarem, o app marca a cotação como de outras datas.
- `HotelData.booking` diz onde ver preço e vaga: `engine`, `url`, `template` (endereço com marcadores `{checkin_iso}`, `{adults_per_room}` etc., preenchidos por `fillTemplate` em `src/lib/booking.ts`) e `whatsapp`. Não chame APIs internas dos motores de reserva: o app só abre o link público para a pessoa ver no navegador dela.
- A IA só lê a resposta do hotel colada pelo organizador (`mode: "quote"` na Edge Function `unitrip-research`, `ai-quote.ts`), e o organizador confere antes de salvar.

## Comandos

- `npm run typecheck` antes de encerrar qualquer tarefa.
- `npm run dev` (porta 5180) ou o launch config `unitrip` no Browser pane.
- `node supabase/functions/unitrip-research/dev-run.ts <url> "<destino>"` testa a pesquisa sem IA. Com `GEMINI_API_KEY` no ambiente, testa também com o Gemini.
