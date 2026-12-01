// Partes comuns da pesquisa com IA (Gemini ou Claude): formato da resposta, regras e pedido.
// Só usa TypeScript padrão: roda na Edge Function (Deno) e no Node (dev-run.ts).
import type { AiContext, AiResult, CategoryKey } from "./research.ts";

export const CATEGORY_KEYS = ["localizacao", "conforto", "lazer", "gastronomia", "familia", "custo_beneficio"] as const;

const nullable = (type: string) => ({ type: [type, "null"] });

/** JSON Schema do perfil do hotel (o mesmo formato de AiResult). */
export const RESEARCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "name", "category", "stars", "rating_value", "rating_scale", "rating_count", "rating_source", "price_range",
    "address", "city", "latitude", "longitude", "summary", "briefing", "highlights", "watchouts", "amenities",
    "categories", "photos", "attractions", "sources", "official_site",
  ],
  properties: {
    official_site: {
      ...nullable("string"),
      description: "Endereço do site oficial do próprio hotel (não Booking, TripAdvisor, Decolar, Google ou redes sociais)",
    },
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
};

/** Regras de conteúdo, iguais para qualquer modelo. */
export const RESEARCH_RULES = `Regras:
- Só informe o que encontrou nas fontes. Use null quando não souber. Nunca invente nota, preço, coordenada ou link de foto.
- rating_*: só a nota média de um site independente (Booking, Google, TripAdvisor, Decolar...). Depoimentos ou "avaliações" exibidos no próprio site do hotel não contam: nesse caso use null.
- Texto do próprio hotel é propaganda. Se não houver opiniões de hóspedes nem fontes independentes, seja conservador nas notas de categoria (no máximo 8) e diga na justificativa que a nota vem só da descrição do hotel.
- official_site: o endereço do site oficial do próprio hotel, se encontrar (não vale site de reserva, de avaliação nem rede social).
- photos: apenas URLs diretas de imagem (jpg, jpeg, png, webp) do PRÓPRIO hotel, de preferência do site oficial. No máximo 15. Nada de logotipos, ícones, mapas, panfletos de promoção, fotos de hóspedes ou de outros hotéis, nem paisagens da região. Se não viu nenhum link de imagem, deixe a lista vazia.
- categories: nota de 0 a 10 para localização, conforto, lazer, gastronomia, família/crianças e custo-benefício, cada uma com uma frase de justificativa baseada no que encontrou. Use score null quando não houver informação suficiente.
- briefing: 2 a 4 parágrafos curtos para uma família decidir: para quem o hotel é bom, localização e acesso à praia ou aos pontos da viagem, estrutura, comida, o que os hóspedes elogiam e do que reclamam.
- highlights e watchouts: de 3 a 6 itens curtos cada.
- attractions: até 6 praias ou atrações próximas, com distância aproximada em km.
- sources: os links das páginas que você realmente usou.
- Todos os textos em português do Brasil, em tom direto e sem exageros de marketing.`;

export function researchRequestText(ctx: AiContext): string {
  return [
    `Link do hotel: ${ctx.url}`,
    ctx.finalUrl !== ctx.url ? `O link redirecionou para: ${ctx.finalUrl}` : null,
    ctx.pageBlocked ? "Aviso: o site bloqueou a leitura automática do nosso servidor; se não conseguir abrir o link, use outras fontes." : null,
    ctx.destination ? `Destino da viagem: ${ctx.destination}` : null,
    ctx.pois.length ? `Pontos importantes da viagem: ${ctx.pois.map((p) => p.name).join("; ")}` : null,
    `Dados que já extraímos da página (podem estar incompletos): ${JSON.stringify(ctx.extracted)}`,
  ].filter(Boolean).join("\n");
}

// ---------- Normalização: a resposta do modelo pode vir torta; garante o formato de AiResult ----------

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strList = (v: unknown): string[] => arr(v).map(str).filter((x): x is string => !!x);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function normalizeAiResult(raw: unknown): AiResult {
  const r = obj(raw);
  const cats = obj(r.categories);
  const categories = {} as AiResult["categories"];
  for (const k of CATEGORY_KEYS) {
    const c = obj(cats[k]);
    categories[k as CategoryKey] = { score: num(c.score), note: str(c.note) ?? "" };
  }
  return {
    name: str(r.name),
    category: str(r.category),
    stars: num(r.stars),
    rating_value: num(r.rating_value),
    rating_scale: num(r.rating_scale),
    rating_count: num(r.rating_count),
    rating_source: str(r.rating_source),
    price_range: str(r.price_range),
    address: str(r.address),
    city: str(r.city),
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    summary: str(r.summary),
    briefing: str(r.briefing),
    highlights: strList(r.highlights),
    watchouts: strList(r.watchouts),
    amenities: strList(r.amenities),
    categories,
    photos: arr(r.photos)
      .map((p) => (typeof p === "string" ? { url: p, caption: null } : { url: str(obj(p).url) ?? "", caption: str(obj(p).caption) }))
      .filter((p) => /^https?:\/\//.test(p.url)),
    attractions: arr(r.attractions)
      .map((a) => obj(a))
      .filter((a) => str(a.name))
      .map((a) => ({ name: str(a.name)!, kind: str(a.kind) ?? "", distance_km: num(a.distance_km), note: str(a.note) })),
    sources: strList(r.sources).filter((s) => /^https?:\/\//.test(s)),
    official_site: (() => {
      const u = str(r.official_site);
      return u && /^https?:\/\//.test(u) ? u : null;
    })(),
  };
}

/** Acha o objeto JSON numa resposta em texto (com ou sem ```json). */
export function parseJsonLoose(text: string): unknown {
  const t = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("A IA não devolveu JSON.");
  }
}
