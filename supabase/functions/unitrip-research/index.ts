// Edge Function: pesquisa de hotel do UniTrip.
// POST { slug, token, url, name?, coords? } -> HotelData
// POST { slug, token, mode: "quote", text, checkIn?, checkOut? } -> { quote } (a IA lê a resposta do hotel)
// Só quem criou a votação (participante admin) pode pesquisar. Com o segredo GEMINI_API_KEY
// (ou ANTHROPIC_API_KEY) configurado, a pesquisa também usa IA com busca na web; sem nenhum,
// usa só a página e o mapa. Fotos com link que expira são copiadas para o bucket unitrip-photos.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type AiContext, type AiResult, type Poi, researchHotel } from "./research.ts";
import { aiQuote, aiResearch } from "./ai.ts";
import { GEMINI_DEFAULT_MODEL, geminiResearch } from "./ai-gemini.ts";
import { geminiQuote } from "./ai-quote.ts";
import { PHOTO_BUCKET, rehostEphemeralPhotos } from "./rehost.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Limites para não estourar a conta de IA se o link do app vazar.
const AI_PER_TRIP_PER_DAY = 30;
const AI_GLOBAL_PER_DAY = 120;
const RESEARCH_PER_TRIP_PER_HOUR = 40;
const QUOTES_PER_TRIP_PER_HOUR = 30;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let body: {
    slug?: string;
    token?: string;
    url?: string;
    name?: string;
    coords?: { lat: number; lng: number };
    mode?: string;
    text?: string;
    checkIn?: string | null;
    checkOut?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo inválido" }, 400);
  }
  const { slug, token, url } = body;
  const quoteMode = body.mode === "quote";
  if (!slug || !token || (!quoteMode && !url)) return json({ error: "Faltam dados (slug, token, url)" }, 400);
  if (quoteMode && (typeof body.text !== "string" || body.text.trim().length < 10)) return json({ error: "Cole a resposta do hotel." }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: me } = await db
    .from("unitrip_participants")
    .select("id, is_admin, trip_id, unitrip_trips!inner(slug, destination, destination_lat, destination_lng, pois)")
    .eq("token", token)
    .eq("unitrip_trips.slug", slug)
    .maybeSingle();
  if (!me || !me.is_admin) return json({ error: "Só quem criou a votação pode adicionar hotéis e cotações." }, 403);
  const trip = me.unitrip_trips as unknown as {
    destination: string | null;
    destination_lat: number | null;
    destination_lng: number | null;
    pois: Poi[];
  };

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");

  // A IA lê a cotação colada pelo organizador (sem pesquisa na web).
  if (quoteMode) {
    const { count } = await db
      .from("unitrip_research_log")
      .select("id", { count: "exact", head: true })
      .eq("trip_id", me.trip_id)
      .eq("url", "quote")
      .gte("created_at", hourAgo);
    if ((count ?? 0) >= QUOTES_PER_TRIP_PER_HOUR) return json({ error: "Muitas leituras em pouco tempo. Preencha à mão ou espere um pouco." }, 429);
    if (!geminiKey && !anthropicKey) return json({ error: "A IA não está configurada. Preencha à mão." }, 503);
    const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const ctx = { text: body.text!.trim().slice(0, 6000), checkIn: date(body.checkIn), checkOut: date(body.checkOut) };
    try {
      const r = geminiKey
        ? await geminiQuote(geminiKey, Deno.env.get("UNITRIP_GEMINI_MODEL") || GEMINI_DEFAULT_MODEL, ctx)
        : await aiQuote(anthropicKey!, Deno.env.get("UNITRIP_MODEL") || "claude-opus-5-5", ctx);
      await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url: "quote", ai_used: true, ok: true });
      console.log(`[quote ${slug}] ${r.model}`);
      return json({ quote: r.quote });
    } catch (e) {
      await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url: "quote", ai_used: true, ok: false });
      return json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
  }

  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const [{ count: tripHour }, { count: tripAiDay }, { count: globalAiDay }] = await Promise.all([
    db.from("unitrip_research_log").select("id", { count: "exact", head: true }).eq("trip_id", me.trip_id).gte("created_at", hourAgo),
    db.from("unitrip_research_log").select("id", { count: "exact", head: true }).eq("trip_id", me.trip_id).eq("ai_used", true).gte("created_at", dayAgo),
    db.from("unitrip_research_log").select("id", { count: "exact", head: true }).eq("ai_used", true).gte("created_at", dayAgo),
  ]);
  if ((tripHour ?? 0) >= RESEARCH_PER_TRIP_PER_HOUR) {
    return json({ error: "Muitas pesquisas em pouco tempo. Espere alguns minutos e tente de novo." }, 429);
  }

  // Provedor de IA: Gemini se houver GEMINI_API_KEY; senão Claude se houver ANTHROPIC_API_KEY; senão nenhum.
  const log = (m: string) => console.log(`[research ${slug}] ${m}`);
  const runAi: ((ctx: AiContext) => Promise<{ result: AiResult; model: string } | null>) | null = geminiKey
    ? (ctx) => geminiResearch(geminiKey, Deno.env.get("UNITRIP_GEMINI_MODEL") || GEMINI_DEFAULT_MODEL, ctx, { log })
    : anthropicKey
    ? (ctx) => aiResearch(anthropicKey, Deno.env.get("UNITRIP_MODEL") || "claude-opus-5-5", ctx)
    : null;
  const aiAllowed = !!runAi && (tripAiDay ?? 0) < AI_PER_TRIP_PER_DAY && (globalAiDay ?? 0) < AI_GLOBAL_PER_DAY;

  try {
    const data = await researchHotel({
      url: url!,
      destination: trip.destination,
      destinationLat: trip.destination_lat,
      destinationLng: trip.destination_lng,
      pois: Array.isArray(trip.pois) ? trip.pois : [],
      nameOverride: body.name ?? null,
      coords: body.coords && Number.isFinite(body.coords.lat) && Number.isFinite(body.coords.lng) ? body.coords : null,
      ai: aiAllowed ? runAi : null,
      enrich: false,
      log,
    });
    if (runAi && !aiAllowed) {
      data.meta.warnings.push("O limite diário de pesquisas com IA foi atingido; esta pesquisa usou só a página e o mapa.");
    }
    // Sites como o Google Sites dão links de foto que expiram em poucas horas: guarda uma cópia.
    const rehost = await rehostEphemeralPhotos(data.photos, async (path, bytes, contentType) => {
      const { error } = await db.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType, upsert: true, cacheControl: "31536000" });
      if (error) {
        log(`upload ${path}: ${error.message}`);
        return null;
      }
      return db.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
    });
    if (rehost.copied || rehost.failed) log(`rehost copied=${rehost.copied} failed=${rehost.failed}`);
    data.photos = rehost.photos;
    if (rehost.failed) {
      data.meta.warnings.push(
        `${rehost.failed === 1 ? "1 foto do site ficou" : `${rehost.failed} fotos do site ficaram`} de fora: os links expiram e não deu para guardar uma cópia. Use "Refazer" para tentar de novo.`,
      );
    }
    await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url, ai_used: data.meta.aiUsed, ok: true });
    return json({ data });
  } catch (e) {
    await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url, ai_used: false, ok: false });
    return json({ error: e instanceof Error ? e.message : String(e) }, 422);
  }
});
