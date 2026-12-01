// Pesquisa do hotel com Gemini (Busca Google + leitura de links), pela API REST generateContent.
// Só usa fetch: roda na Edge Function (Deno) e no Node (dev-run.ts).
// Chave: segredo GEMINI_API_KEY (criada no Google AI Studio).
import { assertPublicUrl, type AiContext, type AiResult } from "./research.ts";
import { normalizeAiResult, parseJsonLoose, RESEARCH_RULES, RESEARCH_SCHEMA, researchRequestText } from "./ai-shared.ts";

export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";
/**
 * Reservas quando o modelo principal está sobrecarregado (503), travado ou sem cota (429), comum no plano grátis.
 * Ordem pelo que se viu em 2026-12-01 no plano grátis: 3.5-flash-lite responde em ~10 s; 3.6-flash travava.
 */
export const GEMINI_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-2.5-flash-lite"];
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
let searchDeniedUntil = 0;
/** Modelos que falharam por sobrecarga/cota nesta instância: vão para o fim da fila por 5 minutos. */
const busyUntil = new Map<string, number>();
/** Tempo máximo de cada chamada; estourou, passa para o próximo modelo. */
const PER_ATTEMPT_MS = 35_000;
/** Status interno para "a chamada estourou o tempo" (tratado como sobrecarga). */
const TIMEOUT_STATUS = 599;

/** search: Busca Google (paga fora da cota grátis); schema: JSON garantido pela API. */
type Variant = { search: boolean; schema: boolean };

class GeminiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function systemText(v: Variant): string {
  return [
    "Você é o assistente de pesquisa do UniTrip, um app em que uma família vota em qual hotel reservar para as férias.",
    "Sua tarefa: pesquisar o hotel do link recebido e devolver um perfil factual em JSON.",
    "",
    "Como pesquisar:",
    "- Abra o link recebido e, se achar, o site oficial do hotel.",
    v.search
      ? "- Use a Busca Google para notas e opiniões de hóspedes (Booking, TripAdvisor, Google, Decolar) e para confirmar endereço e categoria. Poucas buscas bem escolhidas bastam."
      : "- Sem busca na web nesta vez: use só o que conseguir ler nos links.",
    "- Se o link for de um grupo com vários hotéis, escolha a unidade que combina com o destino da viagem e diga qual no resumo.",
    "",
    RESEARCH_RULES,
    v.schema
      ? ""
      : `\nResponda só com um objeto JSON (sem texto antes ou depois) que siga este JSON Schema:\n${JSON.stringify(RESEARCH_SCHEMA)}`,
  ].join("\n");
}

type GeminiPart = { text?: string; thought?: boolean };
type GeminiResponse = {
  candidates?: {
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
    urlContextMetadata?: { urlMetadata?: { retrievedUrl?: string; urlRetrievalStatus?: string }[] };
    url_context_metadata?: { url_metadata?: { retrieved_url?: string; url_retrieval_status?: string }[] };
  }[];
  promptFeedback?: { blockReason?: string };
  modelVersion?: string;
};

async function callGemini(apiKey: string, model: string, ctx: AiContext, v: Variant, signal: AbortSignal): Promise<GeminiResponse> {
  const body = {
    systemInstruction: { parts: [{ text: systemText(v) }] },
    contents: [{ role: "user", parts: [{ text: researchRequestText(ctx) }] }],
    tools: v.search ? [{ googleSearch: {} }, { urlContext: {} }] : [{ urlContext: {} }],
    generationConfig: {
      maxOutputTokens: 32768,
      ...(v.schema ? { responseMimeType: "application/json", responseJsonSchema: RESEARCH_SCHEMA } : {}),
    },
  };
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
    signal,
  });
  const json = (await res.json().catch(() => null)) as (GeminiResponse & { error?: { message?: string } }) | null;
  if (!res.ok) throw new GeminiError(res.status, json?.error?.message ?? `HTTP ${res.status}`);
  return json ?? {};
}

/**
 * Pesquisa o hotel. Tenta com Busca Google + JSON garantido; se a conta ou o modelo não aceitar
 * alguma das duas coisas (ex.: Busca Google fora do plano grátis), tenta de novo sem ela.
 */
export async function geminiResearch(
  apiKey: string,
  model: string,
  ctx: AiContext,
  opts: { deadlineMs?: number; log?: (m: string) => void } = {},
): Promise<{ result: AiResult; model: string } | null> {
  // A Edge Function tem ~150 s de vida por instância: a IA precisa caber com folga junto com página e mapa.
  const deadline = Date.now() + (opts.deadlineMs ?? 70_000);
  const log = opts.log ?? (() => {});
  const all = [model, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== model)];
  const isBusy = (m: string) => (busyUntil.get(m) ?? 0) > Date.now();
  const models = [...all.filter((m) => !isBusy(m)), ...all.filter(isBusy)];
  let mi = 0;
  let v: Variant = { search: Date.now() > searchDeniedUntil, schema: true };

  for (let attempt = 0; attempt < 10; attempt++) {
    const left = deadline - Date.now();
    if (left < 8000) throw new Error("A pesquisa com Gemini demorou demais.");
    const current = models[mi];
    // Uma chamada travada (ex.: lendo um site que bloqueia robôs) não pode comer o tempo todo.
    const cap = Math.min(left, PER_ATTEMPT_MS);
    let resp: GeminiResponse;
    try {
      resp = await callGemini(apiKey, current, ctx, v, AbortSignal.timeout(cap));
    } catch (e0) {
      const timedOut = /TimeoutError|AbortError/.test((e0 as { name?: string })?.name ?? "");
      if (timedOut && cap >= left) throw new Error("A pesquisa com Gemini demorou demais.");
      const e = timedOut ? new GeminiError(TIMEOUT_STATUS, `sem resposta em ${Math.round(cap / 1000)} s`) : e0;
      if (!(e instanceof GeminiError)) throw e;
      log(`gemini ${current} ${e.status} (search=${v.search} schema=${v.schema}): ${e.message.slice(0, 200)}`);
      if (/api key|api_key/i.test(e.message)) throw new Error("O Google não aceitou a chave do Gemini (GEMINI_API_KEY).");
      // Sobrecarga (5xx), travamento ou cota do modelo esgotada (429 já sem busca): troca de modelo.
      // Repetir o mesmo modelo quase nunca adiantou e chegou a custar 27 s.
      if (e.status >= 500 || e.status === 404 || (e.status === 429 && !v.search)) {
        busyUntil.set(current, Date.now() + 5 * 60_000);
        if (mi + 1 < models.length) {
          mi++;
          continue;
        }
        if (e.status === 404) throw new Error(`O modelo ${model} não existe ou não está disponível para esta chave.`);
        if (e.status === 429) throw new Error("A cota grátis do Gemini acabou por agora. Tente mais tarde.");
        throw new Error("O Gemini está sobrecarregado agora. Tente de novo em alguns minutos.");
      }
      if (v.search && (/search|ground/i.test(e.message) || e.status === 403 || e.status === 429)) {
        // Plano grátis não inclui a Busca Google: não tenta de novo por 10 minutos nesta instância.
        searchDeniedUntil = Date.now() + 10 * 60_000;
        v = { ...v, search: false };
        continue;
      }
      if (v.schema && e.status === 400) {
        v = { ...v, schema: false };
        continue;
      }
      if (v.search) {
        v = { ...v, search: false };
        continue;
      }
      throw new Error(`Gemini: ${e.message}`.slice(0, 200));
    }

    const cand = resp.candidates?.[0];
    const text = (cand?.content?.parts ?? [])
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text)
      .join("")
      .trim();
    if (!text) {
      // Bloqueado pelo filtro de segurança: segue sem IA.
      if (resp.promptFeedback?.blockReason || /SAFETY|RECITATION|PROHIBITED|BLOCK/i.test(cand?.finishReason ?? "")) return null;
      throw new Error(`O Gemini respondeu vazio (${cand?.finishReason ?? "sem motivo"}).`);
    }
    let raw: unknown;
    try {
      raw = parseJsonLoose(text);
    } catch {
      throw new Error(cand?.finishReason === "MAX_TOKENS" ? "A resposta do Gemini veio cortada." : "O Gemini não devolveu o perfil em JSON.");
    }
    const result = normalizeAiResult(raw);

    // Links que o Gemini de fato abriu entram nas fontes.
    const opened = [
      ...(cand?.urlContextMetadata?.urlMetadata ?? []).map((m) => [m.retrievedUrl, m.urlRetrievalStatus] as const),
      ...(cand?.url_context_metadata?.url_metadata ?? []).map((m) => [m.retrieved_url, m.url_retrieval_status] as const),
    ]
      .filter(([u, s]) => u && /^https?:\/\//.test(u) && /SUCCESS/.test(s ?? ""))
      .map(([u]) => u!);
    result.sources = [...new Set([...opened, ...result.sources])].slice(0, 12);

    result.photos = await dropMissingImages(result.photos);
    log(`gemini ${current} ok (search=${v.search} schema=${v.schema}) photos=${result.photos.length}`);
    return { result, model: resp.modelVersion || current };
  }
  return null;
}

/**
 * Remove fotos cujo link claramente não existe (404 ou página que não é imagem).
 * Na dúvida (timeout, 403 de CDN), mantém: o app já esconde imagens quebradas.
 */
async function dropMissingImages<T extends { url: string }>(photos: T[]): Promise<T[]> {
  const checks = await Promise.all(
    photos.slice(0, 20).map(async (p) => {
      try {
        assertPublicUrl(p.url);
      } catch {
        return false;
      }
      try {
        const res = await fetch(p.url, { method: "GET", headers: { Range: "bytes=0-1023" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
        res.body?.cancel().catch(() => {});
        if (res.status === 404 || res.status === 410) return false;
        if (res.ok) return /^image\//i.test(res.headers.get("content-type") ?? "image/");
        return true;
      } catch {
        return true;
      }
    }),
  );
  return photos.slice(0, 20).filter((_, i) => checks[i]);
}
