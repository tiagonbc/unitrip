// Lê a resposta de um hotel (texto colado pelo organizador) e devolve a cotação num formato fixo.
// A IA só organiza o que está escrito: não pesquisa, não calcula e não inventa preço.
// Só usa fetch e TypeScript padrão: roda na Edge Function (Deno) e no Node.
import { parseJsonLoose } from "./ai-shared.ts";
import { GEMINI_FALLBACK_MODELS } from "./ai-gemini.ts";
import type { Quote } from "./research.ts";

export type QuoteContext = { text: string; checkIn: string | null; checkOut: string | null };

const nullable = (type: string, description?: string) => ({ type: [type, "null"], ...(description ? { description } : {}) });

export const QUOTE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["room_night", "room_for", "total", "includes", "check_in", "check_out", "available", "note"],
  properties: {
    room_night: nullable("number", "Diária de UM quarto em reais (valor de um quarto por noite)"),
    room_for: nullable("string", "Ocupação do quarto dessa diária, ex.: 2 adultos; 2 adultos e 1 criança"),
    total: nullable("number", "Valor total da estadia de todo o grupo em reais, só se o texto disser"),
    includes: nullable("string", "O que está incluído: Café da manhã, Meia pensão, Pensão completa, All inclusive"),
    check_in: nullable("string", "Data de entrada cotada, AAAA-MM-DD"),
    check_out: nullable("string", "Data de saída cotada, AAAA-MM-DD"),
    available: nullable("boolean", "true se o hotel confirmou vaga, false se disse que não tem, null se não disse"),
    note: nullable("string", "Condições em uma frase: crianças, sinal, cancelamento, mínimo de noites, outras opções de preço"),
  },
};

export const QUOTE_RULES = `Você organiza a resposta de um hotel a um pedido de cotação de uma família.
Regras:
- Use só o que está escrito no texto. Nunca invente nem estime valores (a única conta permitida é dividir o valor de um quarto pelo número de noites). Se não estiver escrito, use null.
- room_night: a diária de UM quarto (um quarto, uma noite). Se o texto der o valor de um quarto para a estadia inteira, divida pelo número de noites. Se houver quartos de tipos diferentes, use o quarto mais comum do pedido (em geral o de 2 adultos) e cite os outros em note. Se o texto só der o total do grupo, use null.
- room_for: quem ocupa o quarto dessa diária (ex.: "2 adultos", "2 adultos e 1 criança").
- total: só o valor total da estadia de todo o grupo, se o texto disser; senão null.
- Valores em reais como número (R$ 4.380,00 -> 4380).
- Se houver mais de uma opção (ex.: café da manhã ou pensão completa), use a mais completa em room_night/includes e resuma as outras em note.
- Datas no formato AAAA-MM-DD. Se o texto não disser o ano, use o ano das datas da viagem informadas.
- note: até 300 caracteres, em português, direto.`;

export function quoteRequestText(ctx: QuoteContext): string {
  return [
    ctx.checkIn && ctx.checkOut ? `Datas da viagem: entrada ${ctx.checkIn}, saída ${ctx.checkOut}.` : "A viagem ainda não tem datas.",
    "Resposta do hotel:",
    '"""',
    ctx.text.slice(0, 6000),
    '"""',
  ].join("\n");
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(/\./g, "").replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
};
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const isoDate = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Garante o formato da cotação, venha a resposta como vier. */
export function normalizeQuote(raw: unknown): Partial<Quote> {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    roomNight: num(r.room_night),
    basis: str(r.room_for, 80),
    total: num(r.total),
    perNight: null,
    includes: str(r.includes, 80),
    checkIn: isoDate(r.check_in),
    checkOut: isoDate(r.check_out),
    available: typeof r.available === "boolean" ? r.available : null,
    note: str(r.note, 400),
  };
}

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
type Part = { text?: string; thought?: boolean };

/** Gemini com JSON garantido; se o modelo recusar o schema, tenta sem; se estiver ocupado, passa para a reserva. */
export async function geminiQuote(apiKey: string, model: string, ctx: QuoteContext): Promise<{ quote: Partial<Quote>; model: string }> {
  const deadline = Date.now() + 45_000;
  const models = [model, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== model)];
  let lastError = "sem resposta";
  for (const m of models) {
    for (const schema of [true, false]) {
      const left = deadline - Date.now();
      if (left < 3000) throw new Error("A IA demorou demais. Tente de novo.");
      let res: Response;
      try {
        res = await fetch(`${ENDPOINT}/${encodeURIComponent(m)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: QUOTE_RULES }] },
            contents: [{ role: "user", parts: [{ text: quoteRequestText(ctx) }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 2048,
              ...(schema ? { responseMimeType: "application/json", responseJsonSchema: QUOTE_SCHEMA } : { responseMimeType: "application/json" }),
            },
          }),
          signal: AbortSignal.timeout(Math.min(20_000, left)),
        });
      } catch {
        lastError = "tempo esgotado";
        break; // próximo modelo
      }
      const json = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: Part[] } }[]; error?: { message?: string } } | null;
      if (res.status === 400 && schema) {
        lastError = json?.error?.message ?? "400";
        continue; // tenta sem schema
      }
      if (!res.ok) {
        lastError = json?.error?.message ?? `HTTP ${res.status}`;
        break; // 429, 5xx, 404: próximo modelo
      }
      const text = (json?.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => typeof p.text === "string" && !p.thought)
        .map((p) => p.text)
        .join("");
      try {
        return { quote: normalizeQuote(parseJsonLoose(text)), model: m };
      } catch {
        lastError = "resposta sem JSON";
        break;
      }
    }
  }
  throw new Error(`A IA não conseguiu ler a cotação agora (${lastError}). Preencha à mão.`);
}
