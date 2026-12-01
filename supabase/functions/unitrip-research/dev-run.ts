// Teste local da pesquisa (sem IA): node supabase/functions/unitrip-research/dev-run.ts <url> [destino]
import { researchHotel } from "./research.ts";

const url = process.argv[2];
if (!url) {
  console.error("uso: node supabase/functions/unitrip-research/dev-run.ts <url-do-hotel> [destino]");
  process.exit(1);
}
const t0 = Date.now();
const data = await researchHotel({
  url,
  destination: process.argv[3] ?? null,
  log: (m) => console.error(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`),
});
console.log(JSON.stringify({ ...data, photos: data.photos.slice(0, 6), regionPhotos: data.regionPhotos.slice(0, 3) }, null, 2));
console.error(`photos=${data.photos.length} region=${data.regionPhotos.length} nearby=${data.nearby.length} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
