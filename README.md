# UniTrip

Votação em família para escolher o hotel das férias. Quem organiza cola os links dos hotéis; o UniTrip pesquisa cada um (fotos, localização, distância até a praia, aeroporto e pontos da viagem, briefing e uma nota de 0 a 10) e todo mundo vota pelo celular.

## Como usar

1. Abra o app e toque em **Criar votação de hotel**. Informe nome da viagem, destino, as datas de entrada e saída (obrigatórias: é com elas que os hotéis dão preço e vaga) e os lugares importantes (praia, parque, aeroporto…). O **link de organizador** chega no seu e-mail.
2. Cole o link de cada hotel (site oficial, Booking, Decolar, TripAdvisor ou Google Maps). Confira a revisão: nome, fotos, posição no mapa, preço, alimentação e sua observação.
3. Toque em **Montar a votação** (na lista de hotéis): marque quais hotéis da lista vão para a votação e escolha o prazo para votar. A família vê e vota só nos hotéis marcados; os outros ficam guardados em "Fora da votação", que só você vê. No topo da votação aparece quantos dias faltam. Até o fim do último dia (23h59, horário de Brasília) cada pessoa pode votar, trocar ou tirar o voto; depois, os votos ficam como estão.
4. Toque em **Convidar**: edite a mensagem e mande pelo WhatsApp, ou digite os e-mails dos convidados para o app mandar o convite. Ninguém precisa criar conta: cada pessoa informa só nome e e-mail e vota. O voto é de cada pessoa, não do quarto. Logo depois do voto, o app pergunta "Você é quem reserva o quarto?": só quem responde sim diz quem dorme nele (nome de cada hóspede e idade das crianças), para o mesmo quarto não ser contado duas vezes.
5. Em cada hotel, a seção **Preço e disponibilidade** mostra a cotação (sempre a diária de um quarto, com a ocupação, por exemplo "R$ 595/diária, quarto para 2 adultos") e o botão **Ver disponibilidade**, que abre o sistema de reservas do próprio hotel já com as datas e os quartos da família. Para hotéis que só atendem por WhatsApp, o organizador tem o botão **Pedir cotação no WhatsApp**, com a mensagem pronta. A resposta do hotel pode ser colada em **Registrar cotação**: a IA preenche valor, o que inclui e condições, e o organizador confere.
6. Na aba **Resultado**, o **Painel do organizador** mostra:
   - quem votou em qual hotel, com e-mail (um voto por pessoa);
   - a lista de hóspedes de quem reserva quarto, e quem vai no quarto de outra pessoa;
   - quais hotéis já têm cotação para as datas da viagem;
   - a situação de cada convidado.

   Dali você lembra quem falta (e-mail ou WhatsApp), pede as listas de hóspedes, copia a lista para o hotel, copia um resumo para o grupo e encerra a votação.

Preço e vaga não vêm da IA: a IA não tem acesso aos sistemas de reservas e inventaria. O link de disponibilidade é montado por regra (modelo de endereço de cada sistema de reservas, em `src/lib/booking.ts`), e quem mostra preço e vaga é o site do hotel.

Dicas:
- Links do site oficial do hotel trazem mais fotos. Booking e Airbnb bloqueiam leitura automática: sem a pesquisa com IA, o app usa só o nome do link e o mapa.
- O **link de organizador** também fica em Ajustes, com o botão "Mandar para meu e-mail", para administrar a votação em outro aparelho.
- Trocou de celular? Entre de novo com o mesmo e-mail e seu voto volta.

## E-mails (Gmail)

O app manda dois tipos de e-mail: o link de organizador, ao criar a votação, e os convites e lembretes para os convidados. Eles saem do Gmail configurado com o nome "UniTrip"; os convidados vão em cópia oculta, e a resposta vai para quem organiza.

1. Na conta Google que vai enviar, ative a **verificação em 2 etapas**.
2. Crie uma **senha de app** em https://myaccount.google.com/apppasswords (16 letras).
3. No Supabase do projeto, vá em **Edge Functions → Secrets** e crie:
   - `GMAIL_USER`: o endereço do Gmail;
   - `GMAIL_APP_PASSWORD`: a senha de app, sem espaços.

Sem esses segredos nada quebra: o app abre o e-mail do próprio celular com destinatários e mensagem prontos.

Limites, para um link vazado não virar spam: 80 destinatários por votação por dia, 400 no total por dia e 5 reenvios do link de organizador por dia.

## Pesquisa com IA (opcional, recomendado)

Com uma chave do Gemini, a pesquisa usa a Busca Google e lê o link do hotel. Ela traz nota dos hóspedes, faixa de preço, fotos, briefing escrito, pontos fortes e de atenção e nota por categoria.

1. Crie uma chave em https://aistudio.google.com/apikey.
2. No painel do Supabase do projeto, vá em **Edge Functions → Secrets** e crie o segredo `GEMINI_API_KEY` com a chave.
3. Opcional: `UNITRIP_GEMINI_MODEL` troca o modelo (padrão `gemini-3.8-flash`).

Plano grátis × pago:
- **Plano grátis:** a Busca Google não está incluída. O app percebe a recusa e pesquisa só lendo o link do hotel, o que traz menos notas de hóspedes e preços. Quando o modelo principal está sobrecarregado ou sem cota, o app tenta modelos de reserva: `gemini-3.5-flash-lite`, `gemini-3.6-flash` e `gemini-2.5-flash-lite`.
- **Plano pago:** com faturamento ativado no AI Studio, a busca entra. São 5.000 buscas grátis por mês e depois US$ 14 por mil. O modelo custa centavos por hotel.

Alternativa: sem `GEMINI_API_KEY`, o segredo `ANTHROPIC_API_KEY` faz a pesquisa com Claude (`UNITRIP_MODEL`, padrão `claude-opus-5-5`).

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
node supabase/functions/unitrip-research/dev-run.ts <link-do-hotel> "Destino"   # testa a pesquisa (com IA se GEMINI_API_KEY estiver no ambiente)
```

Publicar a Edge Function depois de mudar `supabase/functions/unitrip-research/`:

```bash
npx supabase functions deploy unitrip-research --project-ref pdztrtkiuwlhuqnwivxy --no-verify-jwt
```
