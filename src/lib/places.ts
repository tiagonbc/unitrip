// Busca de lugares para o destino e os pontos de interesse (OpenStreetMap).
// Sugestões enquanto digita vêm do Photon. Se ele estiver fora do ar, a busca passa a ser
// feita ao tocar em "Buscar", no Nominatim (que não permite uso como autocompletar).

export type Place = { name: string; detail: string; lat: number; lng: number; kind: string | null };

const KIND_PT: Record<string, string> = {
  beach: "Praia",
  aerodrome: "Aeroporto",
  city: "Cidade",
  town: "Cidade",
  village: "Vila",
  suburb: "Bairro",
  theme_park: "Parque",
  attraction: "Atração",
  hotel: "Hotel",
  museum: "Museu",
  water_park: "Parque aquático",
  island: "Ilha",
  state: "Estado",
  administrative: "Região",
};

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), ms);
  signal?.addEventListener("abort", () => ctrl.abort());
  ctrl.signal.addEventListener("abort", () => window.clearTimeout(t));
  return ctrl.signal;
}

/** Sugestões enquanto digita (Photon). Lança erro se o serviço não responder. */
export async function suggestPlaces(q: string, near?: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q, limit: "7" });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
  }
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: withTimeout(signal, 4500) });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const json = (await res.json()) as {
    features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[];
  };
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const f of json.features ?? []) {
    const p = f.properties;
    if (!p.name) continue;
    const detail = [p.city && p.city !== p.name ? p.city : null, p.state, p.country].filter(Boolean).join(", ");
    const key = `${p.name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: p.name,
      detail: [KIND_PT[p.osm_value] ?? null, detail].filter(Boolean).join(" · "),
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      kind: p.osm_value ?? null,
    });
  }
  return out;
}

/** Busca única (botão/Enter) no Nominatim. */
export async function searchPlaces(q: string, near?: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ format: "jsonv2", limit: "7", "accept-language": "pt-BR", q, addressdetails: "1" });
  if (near) {
    const d = 1.5;
    params.set("viewbox", `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal: withTimeout(signal, 10000) });
  if (!res.ok) return [];
  const list = (await res.json()) as {
    name: string;
    display_name: string;
    lat: string;
    lon: string;
    type: string;
    address?: Record<string, string>;
  }[];
  return list.map((r) => {
    const a = r.address ?? {};
    const city = a.city ?? a.town ?? a.village ?? a.municipality;
    return {
      name: r.name || r.display_name.split(",")[0],
      detail: [KIND_PT[r.type] ?? null, [city, a.state, a.country].filter(Boolean).join(", ")].filter(Boolean).join(" · "),
      lat: parseFloat(r.lat),
      lng: parseFloat(r.lon),
      kind: r.type,
    };
  });
}
