// Edge Function: pesquisa de hotel do UniTrip.
// POST { slug, token, url, name?, coords? } -> HotelData
// Só quem criou a votação (participante admin) pode pesquisar. Com o segredo GEMINI_API_KEY
// (ou ANTHROPIC_API_KEY) configurado, a pesquisa também usa IA com busca na web; sem nenhum,
// usa só a página e o mapa.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type AiContext, type AiResult, type Poi, researchHotel } from "./research.ts";
import { aiResearch } from "./ai.ts";
import { GEMINI_DEFAULT_MODEL, geminiResearch } from "./ai-gemini.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Limites para não estourar a conta de IA se o link do app vazar.
const AI_PER_TRIP_PER_DAY = 30;
const AI_GLOBAL_PER_DAY = 120;
const RESEARCH_PER_TRIP_PER_HOUR = 40;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let body: { slug?: string; token?: string; url?: string; name?: string; coords?: { lat: number; lng: number } };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo inválido" }, 400);
  }
  const { slug, token, url } = body;
  if (!slug || !token || !url) return json({ error: "Faltam dados (slug, token, url)" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: me } = await db
    .from("unitrip_participants")
    .select("id, is_admin, trip_id, unitrip_trips!inner(slug, destination, destination_lat, destination_lng, pois)")
    .eq("token", token)
    .eq("unitrip_trips.slug", slug)
    .maybeSingle();
  if (!me || !me.is_admin) return json({ error: "Só quem criou a votação pode adicionar hotéis." }, 403);
  const trip = me.unitrip_trips as unknown as {
    destination: string | null;
    destination_lat: number | null;
    destination_lng: number | null;
    pois: Poi[];
  };

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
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
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  const runAi: ((ctx: AiContext) => Promise<{ result: AiResult; model: string } | null>) | null = geminiKey
    ? (ctx) => geminiResearch(geminiKey, Deno.env.get("UNITRIP_GEMINI_MODEL") || GEMINI_DEFAULT_MODEL, ctx, { log })
    : anthropicKey
    ? (ctx) => aiResearch(anthropicKey, Deno.env.get("UNITRIP_MODEL") || "claude-opus-5-5", ctx)
    : null;
  const aiAllowed = !!runAi && (tripAiDay ?? 0) < AI_PER_TRIP_PER_DAY && (globalAiDay ?? 0) < AI_GLOBAL_PER_DAY;

  try {
    const data = await researchHotel({
      url,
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
    await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url, ai_used: data.meta.aiUsed, ok: true });
    return json({ data });
  } catch (e) {
    await db.from("unitrip_research_log").insert({ trip_id: me.trip_id, url, ai_used: false, ok: false });
    return json({ error: e instanceof Error ? e.message : String(e) }, 422);
  }
});
