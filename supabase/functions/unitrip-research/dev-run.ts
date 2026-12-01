// Teste local da pesquisa: node supabase/functions/unitrip-research/dev-run.ts <url> [destino]
// Sem IA por padrão. Com a variável de ambiente GEMINI_API_KEY definida, usa também o Gemini.
import { researchHotel } from "./research.ts";
import { GEMINI_DEFAULT_MODEL, geminiResearch } from "./ai-gemini.ts";

const url = process.argv[2];
if (!url) {
  console.error("uso: node supabase/functions/unitrip-research/dev-run.ts <url-do-hotel> [destino]");
  process.exit(1);
}
const t0 = Date.now();
const log = (m: string) => console.error(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const geminiKey = process.env.GEMINI_API_KEY;
const data = await researchHotel({
  url,
  destination: process.argv[3] ?? null,
  ai: geminiKey ? (ctx) => geminiResearch(geminiKey, process.env.UNITRIP_GEMINI_MODEL || GEMINI_DEFAULT_MODEL, ctx, { log }) : null,
  log,
});
console.log(JSON.stringify({ ...data, photos: data.photos.slice(0, 6), regionPhotos: data.regionPhotos.slice(0, 3) }, null, 2));
console.error(`photos=${data.photos.length} region=${data.regionPhotos.length} nearby=${data.nearby.length} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
