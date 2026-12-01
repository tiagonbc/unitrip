// Pesquisa do hotel com Claude (web search + web fetch).
// Só roda quando o segredo ANTHROPIC_API_KEY está configurado na Edge Function.
import Anthropic from "npm:@anthropic-ai/sdk@^1.15.0";
import type { AiContext, AiResult } from "./research.ts";

const CATEGORY_KEYS = ["localizacao", "conforto", "lazer", "gastronomia", "familia", "custo_beneficio"] as const;

const nullable = (type: string) => ({ type: [type, "null"] });

const SUBMIT_TOOL = {
  name: "submit_research",
  description:
    "Envia o perfil final do hotel pesquisado. Chame uma única vez, no fim da pesquisa, com tudo o que foi encontrado.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "name", "category", "stars", "rating_value", "rating_scale", "rating_count", "rating_source", "price_range",
      "address", "city", "latitude", "longitude", "summary", "briefing", "highlights", "watchouts", "amenities",
      "categories", "photos", "attractions", "sources",
    ],
    properties: {
      name: nullable("string"),
      category: { ...nullable("string"), description: "Ex.: Resort all-inclusive, Pousada pé na areia, Hotel urbano" },
      stars: nullable("number"),
      rating_value: { ...nullable("number"), description: "Nota média dos hóspedes" },
      rating_scale: { ...nullable("number"), description: "Escala da nota (5 ou 10)" },
      rating_count: nullable("integer"),
      rating_source: { ...nullable("string"), description: "De onde veio a nota (Booking, TripAdvisor, Google...)" },
      price_range: { ...nullable("string"), description: "Faixa de preço por noite em R$, se encontrada" },
      address: nullable("string"),
      city: nullable("string"),
      latitude: nullable("number"),
      longitude: nullable("number"),
      summary: { ...nullable("string"), description: "1 ou 2 frases" },
      briefing: { ...nullable("string"), description: "2 a 4 parágrafos curtos separados por linha em branco" },
      highlights: { type: "array", items: { type: "string" } },
      watchouts: { type: "array", items: { type: "string" } },
      amenities: { type: "array", items: { type: "string" } },
      categories: {
        type: "object",
        additionalProperties: false,
        required: [...CATEGORY_KEYS],
        properties: Object.fromEntries(
          CATEGORY_KEYS.map((k) => [
            k,
            {
              type: "object",
              additionalProperties: false,
              required: ["score", "note"],
              properties: { score: nullable("number"), note: { type: "string" } },
            },
          ]),
        ),
      },
      photos: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "caption"],
          properties: { url: { type: "string" }, caption: nullable("string") },
        },
      },
      attractions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "kind", "distance_km", "note"],
          properties: {
            name: { type: "string" },
            kind: { type: "string", description: "praia, parque, centro, restaurante, passeio..." },
            distance_km: nullable("number"),
            note: nullable("string"),
          },
        },
      },
      sources: { type: "array", items: { type: "string" } },
    },
  },
};

const SYSTEM = `Você é o assistente de pesquisa do UniTrip, um app em que uma família vota em qual hotel reservar para as férias.
Sua tarefa: pesquisar o hotel do link recebido e enviar um perfil factual com a ferramenta submit_research.

Como pesquisar:
- Use web_fetch no link recebido e, se achar, no site oficial do hotel. Use web_search para notas e opiniões de hóspedes (Booking, TripAdvisor, Google, Decolar) e para confirmar endereço e categoria. Poucas buscas bem escolhidas bastam.
- Se o link for de um grupo com vários hotéis, escolha a unidade que combina com o destino da viagem e diga qual no resumo.

Regras:
- Só informe o que encontrou nas fontes. Use null quando não souber. Nunca invente nota, preço, coordenada ou link de foto.
- photos: apenas URLs diretas de imagem (jpg, jpeg, png, webp) que apareceram nas páginas do hotel ou de sites de reserva. No máximo 15. Nada de logotipos, ícones ou mapas.
- categories: nota de 0 a 10 para localização, conforto, lazer, gastronomia, família/crianças e custo-benefício, cada uma com uma frase de justificativa baseada no que encontrou. Use score null quando não houver informação suficiente.
- briefing: 2 a 4 parágrafos curtos para uma família decidir: para quem o hotel é bom, localização e acesso à praia ou aos pontos da viagem, estrutura, comida, o que os hóspedes elogiam e do que reclamam.
- highlights e watchouts: de 3 a 6 itens curtos cada.
- attractions: até 6 praias ou atrações próximas, com distância aproximada em km.
- Todos os textos em português do Brasil, em tom direto e sem exageros de marketing.`;

export async function aiResearch(apiKey: string, model: string, ctx: AiContext): Promise<{ result: AiResult; model: string } | null> {
  const client = new Anthropic({ apiKey, timeout: 110_000, maxRetries: 1 });

  const userText = [
    `Link do hotel: ${ctx.url}`,
    ctx.finalUrl !== ctx.url ? `O link redirecionou para: ${ctx.finalUrl}` : null,
    ctx.pageBlocked ? "Aviso: o site bloqueou a leitura automática do nosso servidor; tente outras fontes se o web_fetch falhar." : null,
    ctx.destination ? `Destino da viagem: ${ctx.destination}` : null,
    ctx.pois.length ? `Pontos importantes da viagem: ${ctx.pois.map((p) => p.name).join("; ")}` : null,
    `Dados que já extraímos da página (podem estar incompletos): ${JSON.stringify(ctx.extracted)}`,
  ].filter(Boolean).join("\n");

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userText }];
  const tools = [
    { type: "web_search_20260209", name: "web_search", max_uses: 4 },
    { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4, max_content_tokens: 40000 },
    SUBMIT_TOOL,
  ] as unknown as Anthropic.Beta.BetaToolUnion[];

  for (let turn = 0; turn < 4; turn++) {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      messages,
      tools,
      tool_choice: { type: "auto" },
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      // Se o modelo recusar por engano, o servidor tenta de novo com um modelo de reserva.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    } as unknown as Anthropic.Beta.MessageCreateParamsStreaming);
    const msg = await stream.finalMessage();

    const submit = msg.content.find(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "submit_research",
    );
    if (submit) return { result: submit.input as AiResult, model: msg.model };

    if (msg.stop_reason === "refusal") return null;
    if (msg.stop_reason === "pause_turn") {
      // O servidor pausou o loop das ferramentas de busca: reenvia para continuar de onde parou.
      messages.push({ role: "assistant", content: msg.content });
      continue;
    }
    if (msg.stop_reason === "tool_use") {
      // Chamou alguma ferramenta nossa que não existe: responde com erro e segue.
      messages.push({ role: "assistant", content: msg.content });
      messages.push({
        role: "user",
        content: msg.content
          .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
          .map((b) => ({ type: "tool_result" as const, tool_use_id: b.id, content: "Ferramenta indisponível.", is_error: true })),
      });
      continue;
    }
    // Terminou sem enviar: pede o envio.
    messages.push({ role: "assistant", content: msg.content });
    messages.push({ role: "user", content: "Agora envie o resultado final usando a ferramenta submit_research." });
  }
  return null;
}
