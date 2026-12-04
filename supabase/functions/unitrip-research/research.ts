// Pesquisa automática de um hotel a partir de um link.
// Este módulo só usa `fetch` e APIs padrão, então roda tanto na Edge Function (Deno)
// quanto no Node (script de teste local `dev-run.ts`).
//
// Fontes:
//  - a própria página do link (meta tags, JSON-LD schema.org, imagens)
//  - OpenStreetMap: Overpass ou Nominatim (praias, aeroporto, mercados...) e Photon (busca aproximada)
//  - OSRM (tempo de carro até aeroporto e pontos da viagem)
//  - Wikimedia Commons (fotos da região, com crédito)
//  - opcionalmente, uma pesquisa com Claude (web search + web fetch), injetada por `ai`.

export type Poi = { name: string; lat: number; lng: number; kind?: string | null };

export type Photo = {
  url: string;
  caption?: string | null;
  credit?: string | null;
  source: "hotel" | "ai" | "region" | "manual";
};

export type NearbyKind =
  | "beach"
  | "airport"
  | "supermarket"
  | "pharmacy"
  | "hospital"
  | "attraction"
  | "trip";

export type Nearby = {
  name: string;
  kind: NearbyKind;
  lat: number;
  lng: number;
  km: number;
  driveMin?: number | null;
  driveKm?: number | null;
  source: "osm" | "trip" | "ai";
  note?: string | null;
};

export type CategoryKey =
  | "localizacao"
  | "conforto"
  | "lazer"
  | "gastronomia"
  | "familia"
  | "custo_beneficio";

export type CategoryScore = { score: number; note: string; source: "ai" | "auto" };

export type HotelData = {
  version: 1;
  name: string;
  url: string;
  sourceHost: string;
  siteName: string | null;
  category: string | null;
  stars: number | null;
  rating: { value: number; scale: number; count: number | null; source: string | null } | null;
  priceRange: string | null;
  address: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  locationPrecision: "exact" | "approximate" | "unknown";
  summary: string | null;
  briefing: string | null;
  highlights: string[];
  watchouts: string[];
  amenities: string[];
  categories: Partial<Record<CategoryKey, CategoryScore>>;
  photos: Photo[];
  regionPhotos: Photo[];
  nearby: Nearby[];
  restaurantsWithin1km: number | null;
  sources: string[];
  meta: { aiUsed: boolean; model: string | null; researchedAt: string; warnings: string[]; briefingAuto?: boolean };
  /** Preenchidos pelo organizador na revisão (não vêm da pesquisa). */
  meals?: string | null;
  organizerNote?: string | null;
  /** Cotação para as datas da viagem (o organizador preenche; a IA pode ler a resposta do hotel). */
  quote?: Quote | null;
  /** Onde ver preço e vaga: o sistema de reservas do hotel ou o WhatsApp dele. */
  booking?: Booking | null;
};

export type QuoteSource = "site" | "whatsapp" | "telefone" | "email" | "planilha" | "outro";

export type Quote = {
  /** Diária de UM quarto, em R$: é o preço que o app mostra, qualquer que seja o número de quartos. */
  roomNight?: number | null;
  /** Total que o hotel informou para o grupo todo, em R$ (opcional, só informação extra). */
  total: number | null;
  /** Antigo: valor por noite do grupo. Cotações novas usam roomNight. */
  perNight: number | null;
  /** O que está incluído (café da manhã, pensão completa...). */
  includes: string | null;
  /** Datas que o hotel cotou (YYYY-MM-DD). Se forem outras que as da viagem, o app avisa. */
  checkIn: string | null;
  checkOut: string | null;
  /** O hotel confirmou vaga? null = não disse. */
  available: boolean | null;
  source: QuoteSource | null;
  /** Dia da cotação (YYYY-MM-DD). */
  quotedAt: string | null;
  /** Condições: crianças, sinal, cancelamento, mínimo de noites... */
  note: string | null;
  /** Ocupação do quarto dessa diária (ex.: "2 adultos", "2 adultos e 1 criança"). */
  basis?: string | null;
  /** Vaga para o grupo todo nas datas, conferida no site de reservas ou com o hotel. */
  group?: GroupCheck | null;
  /** Mesmo quarto com pensão completa, quando a diária acima não inclui (ex.: só café da manhã). */
  fullBoard?: FullBoard | null;
};

/** Opção de pensão completa. roomNight null: o hotel não oferece ou não informou (veja note). */
export type FullBoard = { roomNight: number | null; note: string | null };

/** yes: cabem todos os quartos; partial: só parte; no: não cabem; unknown: o site não mostra (perguntar ao hotel). */
export type GroupCheck = {
  status: "yes" | "no" | "partial" | "unknown";
  rooms: number;
  note: string | null;
  checkedAt: string | null;
};

export type BookingEngine = "omnibees" | "foco" | "site" | "whatsapp";

export type Booking = {
  engine: BookingEngine | null;
  /** Página de reservas do hotel (sem datas). */
  url: string | null;
  /** Mesmo endereço com marcadores de data e hóspedes (veja src/lib/booking.ts). */
  template: string | null;
  /** WhatsApp do hotel, só dígitos com DDI (ex.: 5531999999999). */
  whatsapp: string | null;
  /** Limites do motor de reservas, mostrados junto do botão (ex.: "busca um chalé por vez"). */
  note?: string | null;
};

/** O que a IA devolve (formato da ferramenta submit_research). */
export type AiResult = {
  name: string | null;
  category: string | null;
  stars: number | null;
  rating_value: number | null;
  rating_scale: number | null;
  rating_count: number | null;
  rating_source: string | null;
  price_range: string | null;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  summary: string | null;
  briefing: string | null;
  highlights: string[];
  watchouts: string[];
  amenities: string[];
  categories: Record<CategoryKey, { score: number | null; note: string }>;
  photos: { url: string; caption: string | null }[];
  attractions: { name: string; kind: string; distance_km: number | null; note: string | null }[];
  sources: string[];
  /** Endereço do site oficial do hotel (não de reserva), para buscar as fotos lá. */
  official_site?: string | null;
};

export type AiContext = {
  url: string;
  finalUrl: string;
  pageBlocked: boolean;
  extracted: Record<string, unknown>;
  destination: string | null;
  pois: Poi[];
};

export type ResearchInput = {
  url: string;
  destination?: string | null;
  destinationLat?: number | null;
  destinationLng?: number | null;
  pois?: Poi[];
  /** Correções feitas na revisão: nome e posição no mapa escolhidos pela pessoa. */
  nameOverride?: string | null;
  coords?: { lat: number; lng: number } | null;
  ai?: ((ctx: AiContext) => Promise<{ result: AiResult; model: string } | null>) | null;
  /** false: não busca praias/aeroporto/fotos da região (o app faz isso no navegador depois). */
  enrich?: boolean;
  log?: (msg: string) => void;
};

const UA_BROWSER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// Identificação genérica exigida pelas políticas de uso do OpenStreetMap / Wikimedia.
const UA_APP = "UniTrip/1.0 (family hotel poll; open-source hobby app)";
const IS_BROWSER = typeof (globalThis as { document?: unknown }).document !== "undefined";
/** No navegador o User-Agent não pode ser trocado (e viraria preflight de CORS). */
function appHeaders(): Record<string, string> {
  return IS_BROWSER ? {} : { "User-Agent": UA_APP };
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function safeCodePoint(n: number) {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
}

function cleanText(s: unknown, max = 600): string | null {
  if (typeof s !== "string") return null;
  const t = decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

function titleCase(s: string) {
  const small = new Set(["de", "da", "do", "das", "dos", "e", "em", "na", "no", "a", "o"]);
  return s
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Bloqueia endereços internos (proteção contra SSRF). */
export function assertPublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("Link inválido. Cole o endereço completo, começando com https://");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("O link precisa começar com http:// ou https://");
  const h = u.hostname.toLowerCase();
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":");
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost") ||
    isIp ||
    !h.includes(".")
  ) {
    throw new Error("Esse endereço não é um site público.");
  }
  return u;
}

// ---------------------------------------------------------------------------
// Página do hotel
// ---------------------------------------------------------------------------

type Page = { status: number; finalUrl: string; html: string | null; blocked: boolean };

export async function fetchPage(url: string): Promise<Page> {
  try {
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent": UA_BROWSER,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.7",
        },
      },
      15000,
    );
    const finalUrl = res.url || url;
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("html")) return { status: res.status, finalUrl, html: null, blocked: !res.ok };
    const reader = res.body?.getReader();
    let html = "";
    if (reader) {
      const dec = new TextDecoder();
      while (html.length < 3_000_000) {
        const { done, value } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
      }
      try {
        await reader.cancel();
      } catch { /* ignore */ }
    }
    const challenge =
      /captcha|cf-browser-verification|challenge-platform|px-captcha|awswaf|Access Denied|Request unsuccessful|are you a robot/i.test(
        html.slice(0, 20000),
      ) && html.length < 60000;
    const blocked = !res.ok || res.status === 202 || challenge;
    return { status: res.status, finalUrl, html, blocked };
  } catch {
    return { status: 0, finalUrl: url, html: null, blocked: true };
  }
}

type Extracted = {
  name: string | null;
  siteName: string | null;
  description: string | null;
  category: string | null;
  stars: number | null;
  rating: HotelData["rating"];
  priceRange: string | null;
  address: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  amenities: string[];
  images: string[];
};

function parseAttrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  return out;
}

const LODGING_TYPES = [
  "hotel",
  "resort",
  "lodgingbusiness",
  "bedandbreakfast",
  "hostel",
  "motel",
  "campground",
  "vacationrental",
  "touristaccommodation",
  "accommodation",
  "apartment",
  "house",
];

function typesOf(node: Record<string, unknown>): string[] {
  const t = node["@type"];
  const arr = Array.isArray(t) ? t : t ? [t] : [];
  return arr.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase());
}

function collectNodes(v: unknown, out: Record<string, unknown>[], depth = 0) {
  if (depth > 8 || v == null) return;
  if (Array.isArray(v)) {
    for (const x of v) collectNodes(x, out, depth + 1);
  } else if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    out.push(o);
    for (const k of Object.keys(o)) {
      if (k === "@context") continue;
      const child = o[k];
      if (child && typeof child === "object") collectNodes(child, out, depth + 1);
    }
  }
}

function imageUrls(v: unknown): string[] {
  if (!v) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(imageUrls);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return imageUrls(o.contentUrl ?? o.url ?? o.thumbnailUrl);
  }
  return [];
}

function addressText(a: unknown): { text: string | null; city: string | null } {
  if (!a) return { text: null, city: null };
  if (typeof a === "string") return { text: cleanText(a, 200), city: null };
  if (typeof a === "object") {
    const o = a as Record<string, unknown>;
    const country = typeof o.addressCountry === "object" && o.addressCountry
      ? (o.addressCountry as Record<string, unknown>).name
      : o.addressCountry;
    const parts = [o.streetAddress, o.addressLocality, o.addressRegion, o.postalCode, country]
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter(Boolean);
    return { text: parts.length ? cleanText(parts.join(", "), 200) : null, city: cleanText(o.addressLocality, 80) };
  }
  return { text: null, city: null };
}

export function absolutize(src: string, base: string): string | null {
  try {
    const s = src.trim();
    if (!s || s.startsWith("data:") || s.startsWith("blob:")) return null;
    const u = new URL(s.startsWith("//") ? "https:" + s : s, base);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

const IMG_BAD = /logo|icon|sprite|avatar|favicon|badge|pixel|spinner|loader|placeholder|blank|dummy|emoji|flag|payment|banner-ad|tracking|\/ads?\/|captcha|\.svg|\.gif|square(?:60|90|120|180)|staticmap|maps\.googleapis|\/bt[-_]|btn[-_]|botao|button|\/selo|\/seta|arrow|\/themes\/[^/]+\/(?:img|images)\/|gstatic\.com\/atari\//i;
const IMG_EXT = /\.(jpe?g|png|webp|avif)(\?|$)/i;
/** Fundos, texturas, panfletos de promoção e fotos de pessoas (depoimentos) não são fotos do hotel. */
const IMG_BAD_2 = /\/bg[-_]|[-_]bg\d*[-_.]|background|subheader|section[-_]?bg|textur|click2call|promo|flyer|panfleto|cupom|black[-_]?friday|reveillon|carnaval|\/pets?\.(?:png|jpe?g|webp)|depoiment|testimon|review|avaliac|perfil|profile|author|autor|team|equipe|parceir|partner|certificat|tripadvisor|qrcode|qr[-_]code|pop[-_+ ]?up|transparent|colaborador|mascote|app[-_]screen|pacote|(?:janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)[-_+ ]?20\d\d/i;
/** Seção de depoimentos/avaliações: as imagens ali costumam ser de hóspedes, não do hotel. */
const TESTIMONIAL_CTX = /depoiment|testimon|o que dizem|dizem nossos|nossos clientes|reviews?\b|avalia[çc][õo]es/i;

/** Mesma foto em tamanhos diferentes (-1920w, -640w, -300x200, -hash) vira uma só. */
export function imageKey(u: string): string {
  const wix = u.match(WIX_MEDIA);
  if (wix) return wix[1].toLowerCase().replace(/\.(jpe?g|png|webp)$/, "");
  const clean = u.replace(/[?#].*$/, "");
  let file = clean.split("/").pop() ?? clean;
  try {
    file = decodeURIComponent(file);
  } catch { /* nome com % solto */ }
  file = file
    .toLowerCase()
    .replace(/\.(jpe?g|png|webp|avif)$/, "")
    .replace(/-(jpe?g|png|webp)$/, "")
    .replace(/-\d{2,4}x\d{2,4}$/, "")
    .replace(/-\d{3,4}w$/, "")
    .replace(/-[0-9a-f]{8}$/, "")
    .replace(/-\d{3,4}w$/, "");
  return file.length >= 6 ? file : clean.toLowerCase();
}

/** Fotos do hotel todo: fachada, prédio, vista aérea. As alternativas com "vista" vêm antes para sair inteiras no replace. */
const PHOTO_WHOLE = /vista a[ée]rea|vista geral|vista do hotel|fachada|a[ée]rea|aerial|drone|dji_|panor|externa|exterior|sede|pr[ée]dio|casar[aã]o|entrada/g;
/** Partes da estrutura: boas fotos, mas não para a capa. */
const PHOTO_PART = /piscina|pool|vista|head|hero|capa|principal|chal[eé]|bangal|su[ií]te|quarto|apartamento|room|estrutura|recep|deck/;

/**
 * Nota para escolher a capa: a capa mostra o hotel todo (fachada, prédio, vista aérea), não um item.
 * Depois vêm piscina, quartos e o resto da estrutura; passeios da região por último.
 */
export function photoScore(u: string, alt = ""): number {
  let file = u.replace(/[?#].*$/, "").split("/").pop() ?? "";
  try {
    file = decodeURIComponent(file);
  } catch { /* nome com % solto */ }
  const t = `${file} ${alt}`.toLowerCase();
  let s = 0;
  const rest = t.replace(PHOTO_WHOLE, " ");
  const whole = rest !== t;
  const part = PHOTO_PART.test(rest);
  // Vista aérea só da piscina (ex.: "DJI_0309 Piscinas aquecidas") perde para a vista do hotel todo.
  if (whole) s += part ? 2.5 : 3;
  else if (part) s += 2;
  if (/slide|banner/.test(t)) s += 1;
  if (/trilha|cachoeira|cavalg|bike|ciclis|rapel|escalad|passeio|tirolesa/.test(t)) s -= 2;
  return s;
}

/** Páginas internas que costumam ter as fotos do hotel. */
const GALLERY_PATH = /galeria|gallery|fotos|photos|midia|m[ií]dia|media|acomoda|quartos|rooms|su[ií]tes|chal[eé]s?|bangal|lazer|estrutura|infraestrutura|a-pousada|o-hotel|sobre|quem-somos/i;
const SKIP_PATH = /depoiment|avalia|blog|noticia|politica|privacidade|termos|cancel|regulament|contato|fale-conosco|trabalhe|login|reserv|booking|carrinho|promo|pacote|feriado|evento|day-use/i;
/** Hosts de reserva/mapas: nunca são o site oficial do hotel. */
export const OTA_HOST = /booking|tripadvisor|expedia|hoteis\.com|hotels\.com|decolar|airbnb|google\.|goo\.gl|trivago|kayak|agoda|hurb|maxmilhas|cvc|zarpo/i;

/**
 * Fotos das páginas internas do próprio site (galeria, acomodações, lazer).
 * Usado quando a página inicial tem poucas fotos ou só banners de promoção.
 */
export async function moreSiteImages(html: string, baseUrl: string, have: string[], maxPages = 3): Promise<string[]> {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const host = base.hostname.replace(/^www\./, "");
  const links = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
    const abs = absolutize(m[1], baseUrl);
    if (!abs) continue;
    let u: URL;
    try {
      u = new URL(abs);
    } catch {
      continue;
    }
    if (u.hostname.replace(/^www\./, "") !== host) continue;
    if (u.pathname.replace(/\/$/, "") === base.pathname.replace(/\/$/, "")) continue;
    if (/\.(jpe?g|png|webp|pdf|zip)$/i.test(u.pathname) || SKIP_PATH.test(u.pathname) || !GALLERY_PATH.test(u.pathname)) continue;
    u.hash = "";
    links.add(u.toString().replace(/\/$/, ""));
  }
  const rank = (s: string) =>
    /galeria|gallery|fotos|photos|m[ií]dia|media/i.test(s) ? 0 : /acomoda|quartos|rooms|su[ií]tes|chal|bangal/i.test(s) ? 1 : /lazer|estrutura/i.test(s) ? 2 : 3;
  const pick = [...links].sort((a, b) => rank(a) - rank(b)).slice(0, maxPages);
  const pages = await Promise.all(pick.map((u) => fetchPage(u).catch(() => null)));
  const seen = new Set(have.map(imageKey));
  const out: string[] = [];
  for (const p of pages) {
    if (!p?.html || p.blocked) continue;
    for (const u of extractFromHtml(p.html, p.finalUrl).images) {
      const k = imageKey(u);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(u);
    }
  }
  return out.slice(0, 40);
}

/** Junta fotos da página inicial e das internas; as internas (galeria) ganham um ponto na disputa pela capa. */
export function mergeSitePhotos(home: string[], inner: string[]): string[] {
  return [...home.map((u, i) => ({ u, i, s: photoScore(u) })), ...inner.map((u, i) => ({ u, i: 1000 + i, s: photoScore(u) + 1 }))]
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.u)
    .slice(0, 30);
}

/**
 * Maior candidato de um srcset. Não dá para cortar em toda vírgula: a URL pode ter vírgulas
 * (Wix: .../v1/fill/w_126,h_95,.../foto.jpg 1x). Como na especificação, a URL vai até o primeiro espaço.
 */
export function srcsetBest(srcset: string): string | null {
  let best: string | null = null;
  let bestW = -1;
  let i = 0;
  while (i < srcset.length) {
    while (i < srcset.length && /[\s,]/.test(srcset[i])) i++;
    let j = i;
    while (j < srcset.length && !/\s/.test(srcset[j])) j++;
    let url = srcset.slice(i, j);
    let desc = "";
    if (/,$/.test(url)) url = url.replace(/,+$/, "");
    else {
      const k = srcset.indexOf(",", j);
      desc = srcset.slice(j, k < 0 ? srcset.length : k).trim();
      j = k < 0 ? srcset.length : k + 1;
    }
    i = j;
    const w = desc ? parseFloat(desc) || 1 : 1;
    if (url && w > bestW) {
      bestW = w;
      best = url;
    }
  }
  return best;
}

/** Arquivo de uma imagem do Wix (6ca607_...~mv2.jpg), em qualquer tamanho. */
const WIX_MEDIA = /^https?:\/\/static\.wixstatic\.com\/media\/([^/?#]+\.(?:jpe?g|png|webp))/i;
/**
 * Foto de site feito no Google Sites: o link não tem extensão e o tamanho vai no fim (=w1280, =w16383).
 * O link expira em poucas horas; a Edge Function guarda uma cópia (rehost.ts).
 */
const GOOGLE_SITES_IMG = /^https:\/\/lh\d+(?:-[a-z]+)?\.googleusercontent\.com\/sitesv-images-rt\/[^/?#=]+=[^/?#]*$/i;
/** <img> do logo ou do link para a página inicial (Google Sites: aria-label "Site home"). */
const LOGO_ATTR = /logo|site home|p[aá]gina inicial do site/i;

function upgradeImage(u: string): string {
  // Google Sites: =w16383 é o original (pode ter vários MB); 1280 px bastam no celular.
  if (GOOGLE_SITES_IMG.test(u)) return u.replace(/=[^=/]*$/, "=w1280");
  // Booking: troca miniaturas pela versão grande.
  if (/bstatic\.com/.test(u)) return u.replace(/\/(max|square)\d+(x\d+)?\//, "/max1024x768/");
  // Wix: miniatura (às vezes borrada) ou original enorme viram uma versão de até 1600 px.
  const wix = u.match(WIX_MEDIA);
  if (wix) return `https://static.wixstatic.com/media/${wix[1]}/v1/fit/w_1600,h_1600,q_85/${wix[1]}`;
  // WordPress: miniatura pequena (ex.: -150x150.jpg) vira a foto original.
  const wp = u.match(/(\/wp-content\/uploads\/.+)-(\d{2,4})x(\d{2,4})(\.(?:jpe?g|png|webp))(\?.*)?$/i);
  if (wp && Number(wp[2]) < 500 && Number(wp[3]) < 500) return u.replace(`-${wp[2]}x${wp[3]}${wp[4]}`, wp[4]);
  return u;
}

export function extractFromHtml(html: string, baseUrl: string): Extracted {
  const ex: Extracted = {
    name: null,
    siteName: null,
    description: null,
    category: null,
    stars: null,
    rating: null,
    priceRange: null,
    address: null,
    city: null,
    lat: null,
    lng: null,
    amenities: [],
    images: [],
  };
  const head = html.slice(0, 600_000);

  // Meta tags
  const meta: Record<string, string[]> = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content) (meta[key] ??= []).push(a.content);
  }
  const first = (...keys: string[]) => {
    for (const k of keys) if (meta[k]?.[0]) return meta[k][0];
    return null;
  };
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  ex.name = cleanText(first("og:title", "twitter:title") ?? titleTag ?? "", 160);
  ex.siteName = cleanText(first("og:site_name") ?? "", 80);
  ex.description = cleanText(first("og:description", "description", "twitter:description") ?? "", 600);
  ex.lat = num(first("place:location:latitude", "og:latitude", "latitude"));
  ex.lng = num(first("place:location:longitude", "og:longitude", "longitude"));
  const geoPos = first("geo.position", "icbm");
  if (ex.lat == null && geoPos) {
    const [la, lo] = geoPos.split(/[;,]/).map((x) => num(x));
    if (la != null && lo != null) {
      ex.lat = la;
      ex.lng = lo;
    }
  }
  const images: string[] = [];
  for (const k of ["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src"]) {
    for (const v of meta[k] ?? []) images.push(v);
  }

  // JSON-LD
  const nodes: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, "");
    try {
      collectNodes(JSON.parse(raw), nodes);
    } catch {
      try {
        collectNodes(JSON.parse(raw.replace(/[\x00-\x1f]+/g, " ")), nodes);
      } catch { /* ignore */ }
    }
  }
  const lodging =
    nodes.find((n) => typesOf(n).some((t) => LODGING_TYPES.includes(t))) ??
    nodes.find((n) => typesOf(n).some((t) => t === "localbusiness" || t === "place"));
  if (lodging) {
    const t = typesOf(lodging);
    ex.name = cleanText(lodging.name, 160) ?? ex.name;
    ex.description = cleanText(lodging.description, 600) ?? ex.description;
    if (t.includes("resort")) ex.category = "Resort";
    else if (t.includes("bedandbreakfast")) ex.category = "Pousada";
    else if (t.includes("hostel")) ex.category = "Hostel";
    else if (t.includes("vacationrental") || t.includes("apartment") || t.includes("house")) ex.category = "Casa / apartamento";
    else if (t.includes("hotel") || t.includes("lodgingbusiness")) ex.category = "Hotel";
    const addr = addressText(lodging.address);
    ex.address = addr.text;
    ex.city = addr.city;
    const geo = lodging.geo as Record<string, unknown> | undefined;
    if (geo) {
      ex.lat = num(geo.latitude) ?? ex.lat;
      ex.lng = num(geo.longitude) ?? ex.lng;
    }
    const sr = lodging.starRating as Record<string, unknown> | undefined;
    const stars = num(sr?.ratingValue ?? sr);
    if (stars != null && stars >= 1 && stars <= 5) ex.stars = stars;
    const ar = lodging.aggregateRating as Record<string, unknown> | undefined;
    const rv = num(ar?.ratingValue);
    if (ar && rv != null) {
      const best = num(ar.bestRating) ?? (rv > 5 ? 10 : 5);
      ex.rating = {
        value: rv,
        scale: best,
        count: num(ar.reviewCount ?? ar.ratingCount),
        source: ex.siteName ?? hostLabel(baseUrl),
      };
    }
    ex.priceRange = cleanText(lodging.priceRange, 80);
    const amen = lodging.amenityFeature;
    if (Array.isArray(amen)) {
      for (const a of amen) {
        const o = a as Record<string, unknown>;
        if (o && o.value !== false && typeof o.name === "string") ex.amenities.push(cleanText(o.name, 60)!);
      }
    }
    images.unshift(...imageUrls(lodging.image), ...imageUrls(lodging.photo));
  }
  for (const n of nodes) {
    if (typesOf(n).includes("imageobject")) images.push(...imageUrls(n));
  }

  // <img>, <source srcset>, background-image
  const tagImages: string[] = [];
  const altOf = new Map<string, string>();
  // O logo do site às vezes também é a og:image (Google Sites): anota para não virar foto do hotel.
  const logos = new Set<string>();
  for (const m of html.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    if (LOGO_ATTR.test(`${a.class ?? ""} ${a.alt ?? ""} ${a.id ?? ""} ${a["aria-label"] ?? ""}`)) {
      for (const s of [a.src, a["data-src"]]) if (s) logos.add(s);
      continue;
    }
    // Dentro de uma seção de depoimentos? Olha o trecho desde o último <section> antes da imagem.
    const before = html.slice(Math.max(0, (m.index ?? 0) - 2500), m.index ?? 0);
    const cut = Math.max(before.lastIndexOf("<section"), before.lastIndexOf("</section"));
    if (cut >= 0 && TESTIMONIAL_CTX.test(before.slice(cut))) continue;
    if (IMG_BAD_2.test(`${a.class ?? ""} ${a.alt ?? ""} ${a.id ?? ""}`)) continue;
    const w = num(a.width);
    const h = num(a.height);
    if ((w != null && w < 240) || (h != null && h < 160)) continue;
    const srcset = a["data-srcset"] || a.srcset;
    const best = srcset ? srcsetBest(srcset) : null;
    const src = best || a["data-src"] || a["data-lazy-src"] || a["data-original"] || a["data-url"] || a.src;
    if (src) {
      tagImages.push(src);
      if (a.alt) altOf.set(src, a.alt);
    }
  }
  for (const m of html.matchAll(/background-image\s*:\s*url\((['"]?)([^'")]+)\1\)/gi)) tagImages.push(m[2]);
  // Galerias montadas por JavaScript costumam trazer as URLs em JSON dentro de <script>.
  const scriptImages: string[] = [];
  for (const m of html.matchAll(/https?:\\?\/\\?\/[^"'\s<>()]+?\.(?:jpe?g|webp)(?:\?[^"'\s<>()]*)?/gi)) {
    scriptImages.push(m[0].replace(/\\\//g, "/"));
    if (scriptImages.length > 400) break;
  }

  const seen = new Set<string>();
  const push = (raw: string, strict: boolean) => {
    if (logos.has(raw)) return;
    const abs = absolutize(raw, baseUrl);
    if (!abs) return;
    if (IMG_BAD.test(abs) || IMG_BAD_2.test(abs)) return;
    if (strict && !IMG_EXT.test(abs) && !/\/(images?|photos?|media|uploads|xdata)\//i.test(abs) && !GOOGLE_SITES_IMG.test(abs)) return;
    const up = upgradeImage(abs);
    const key = imageKey(up);
    if (seen.has(key)) return;
    seen.add(key);
    ex.images.push(up);
    scores.set(up, photoScore(up, altOf.get(raw) ?? ""));
  };
  const scores = new Map<string, number>();
  for (const i of images) push(i, false);
  for (const i of tagImages) push(i, true);
  for (const i of scriptImages) if (ex.images.length < 40) push(i, true);
  // Ordem estável: só sobe o que tem cara de foto da estrutura do hotel.
  ex.images = ex.images
    .map((u, i) => ({ u, i, s: scores.get(u) ?? 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.u)
    .slice(0, 30);

  // Coordenadas soltas na página (mapas incorporados)
  if (ex.lat == null) {
    const g =
      html.match(/maps\.google\.[^"']*?[?&](?:q|ll|center|daddr)=(-?\d{1,2}\.\d{3,})(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i) ??
      html.match(/"latitude"\s*:\s*"?(-?\d{1,2}\.\d{3,})"?\s*,\s*"longitude"\s*:\s*"?(-?\d{1,3}\.\d{3,})/i) ??
      html.match(/data-lat(?:itude)?=["'](-?\d{1,2}\.\d{3,})["'][^>]*data-l(?:ng|on|ongitude)=["'](-?\d{1,3}\.\d{3,})/i);
    if (g) {
      ex.lat = parseFloat(g[1]);
      ex.lng = parseFloat(g[2]);
    }
  }

  // Nome: remove sufixos de SEO tipo " | Booking.com" ou " - Site Oficial"
  if (ex.name) {
    ex.name = ex.name
      .replace(/\s*[|–—-]\s*(booking\.com|tripadvisor.*|expedia.*|hoteis\.com.*|decolar.*|site oficial.*|official site.*|home|página inicial)$/i, "")
      .replace(/^(home|início)\s*[|–—-]\s*/i, "")
      .trim();
  }
  return ex;
}

function hostLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Pistas tiradas do próprio link (úteis quando o site bloqueia leitura automática). */
export function hintsFromUrl(raw: string): { name: string | null; city: string | null; lat: number | null; lng: number | null } {
  const out = { name: null as string | null, city: null as string | null, lat: null as number | null, lng: null as number | null };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return out;
  }
  const host = u.hostname;
  const path = decodeURIComponent(u.pathname);
  const full = decodeURIComponent(u.href);
  const pin = full.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ?? full.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (/google\./.test(host) && pin) {
    out.lat = parseFloat(pin[1]);
    out.lng = parseFloat(pin[2]);
  }
  const place = path.match(/\/maps\/place\/([^/]+)/);
  if (place) out.name = place[1].replace(/\+/g, " ").trim();
  const q = u.searchParams.get("q") ?? u.searchParams.get("query");
  if (!out.name && /google\./.test(host) && q && !/^-?\d/.test(q)) out.name = q;

  if (/booking\.com/.test(host)) {
    const m = path.match(/\/hotel\/[a-z]{2}\/([^/.]+)/i);
    if (m) out.name = titleCase(m[1].replace(/-/g, " "));
  }
  if (/tripadvisor\./.test(host)) {
    const m = path.match(/-Reviews-([^-]+)-([^.]+)\.html/);
    if (m) {
      out.name = m[1].replace(/_/g, " ");
      out.city = m[2].replace(/_/g, " ");
    }
  }
  if (/expedia\.|hoteis\.com|hotels\.com/.test(host)) {
    const m = path.match(/\/([A-Za-z0-9-]+)-Hotels-([A-Za-z0-9-]+)\.h\d+/);
    if (m) {
      out.city = m[1].replace(/-/g, " ");
      out.name = m[2].replace(/-/g, " ");
    }
  }
  if (!out.name && !/google\.|airbnb\./.test(host)) {
    const seg = path.split("/").filter(Boolean).pop();
    if (seg && /^[a-z0-9-]{8,}$/i.test(seg.replace(/\.html?$/, "")) && /-/.test(seg) && !/^\d+$/.test(seg)) {
      out.name = titleCase(seg.replace(/\.html?$/, "").replace(/-/g, " "));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Geografia: Nominatim, Overpass, Photon, OSRM, Wikimedia Commons
// ---------------------------------------------------------------------------

type GeoHit = { lat: number; lng: number; address: string | null; city: string | null; isLodging: boolean };

let lastNominatim = 0;
async function nominatim(path: string): Promise<unknown> {
  const wait = 1100 - (Date.now() - lastNominatim);
  if (wait > 0) await sleep(wait);
  lastNominatim = Date.now();
  const res = await fetchWithTimeout(`https://nominatim.openstreetmap.org/${path}`, {
    headers: { ...appHeaders(), "Accept-Language": "pt-BR,pt;q=0.9" },
  }, 12000);
  if (!res.ok) return null;
  return await res.json();
}

function cityFromAddress(a: Record<string, string> | undefined): string | null {
  if (!a) return null;
  return a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? null;
}

const GENERIC_WORDS = new Set([
  "hotel", "hoteis", "resort", "resorts", "pousada", "spa", "beach", "praia", "suites", "suite", "flat", "club",
  "village", "apart", "residence", "hostel", "inn", "the", "and", "boutique", "grand", "palace", "plaza", "park",
  "oficial", "official", "site", "home", "destinos", "exclusivos", "reservas", "booking",
]);

function nameTokens(s: string): string[] {
  return s
    .normalize("NFD")
    // Tira os acentos (marcas que o NFD separa). \p{M} em vez da faixa de escapes Unicode:
    // o deploy pelo MCP troca esses escapes pelo caractere.
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
}

/** `mustMatch`: o resultado só vale se compartilhar alguma palavra relevante com esse nome. */
export async function geocode(
  q: string,
  near?: { lat: number; lng: number } | null,
  mustMatch?: string | null,
): Promise<GeoHit | null> {
  const params = new URLSearchParams({ format: "jsonv2", q, limit: "1", addressdetails: "1" });
  if (near) {
    const d = 1.2;
    params.set("viewbox", `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
    params.set("bounded", "1");
  }
  try {
    const data = (await nominatim(`search?${params}`)) as Array<Record<string, unknown>> | null;
    const hit = data?.[0];
    if (!hit) return null;
    const want = mustMatch ? nameTokens(mustMatch) : [];
    if (want.length) {
      const got = new Set(nameTokens(String(hit.display_name ?? "")));
      if (!want.some((w) => got.has(w))) return null;
    }
    const addr = hit.address as Record<string, string> | undefined;
    return {
      lat: parseFloat(String(hit.lat)),
      lng: parseFloat(String(hit.lon)),
      address: cleanText(hit.display_name, 200),
      city: cityFromAddress(addr),
      isLodging: hit.category === "tourism" && /hotel|resort|guest_house|hostel|motel|apartment|chalet/.test(String(hit.type)),
    };
  } catch {
    return null;
  }
}

/** Busca aproximada (Photon/komoot). Só aceita resultados que sejam hospedagem. */
async function photonLodging(q: string, near?: { lat: number; lng: number } | null): Promise<GeoHit | null> {
  const params = new URLSearchParams({ q, limit: "5" });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
  }
  try {
    const res = await fetchWithTimeout(`https://photon.komoot.io/api/?${params}`, { headers: appHeaders() }, 10000);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[];
    };
    const f = json.features?.find((x) =>
      x.properties.osm_key === "tourism" && /hotel|resort|guest_house|hostel|motel|apartment|chalet/.test(x.properties.osm_value)
    );
    if (!f) return null;
    const p = f.properties;
    return {
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      address: [p.name, p.street, p.district, p.city, p.state].filter(Boolean).join(", ") || null,
      city: p.city ?? null,
      isLodging: true,
    };
  } catch {
    return null;
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<{ address: string | null; city: string | null }> {
  try {
    const data = (await nominatim(`reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17&addressdetails=1`)) as
      | Record<string, unknown>
      | null;
    if (!data) return { address: null, city: null };
    return {
      address: cleanText(data.display_name, 200),
      city: cityFromAddress(data.address as Record<string, string> | undefined),
    };
  } catch {
    return { address: null, city: null };
  }
}

const NEARBY_TAKE: Record<NearbyKind, number> = {
  beach: 3,
  airport: 1,
  supermarket: 1,
  pharmacy: 1,
  hospital: 1,
  attraction: 5,
  trip: 0,
};
const NEARBY_LABEL: Record<NearbyKind, string> = {
  beach: "Praia",
  airport: "Aeroporto",
  supermarket: "Supermercado",
  pharmacy: "Farmácia",
  hospital: "Hospital",
  attraction: "Atração",
  trip: "Ponto da viagem",
};

type OsmEl = {
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  members?: { geometry?: { lat: number; lon: number }[] }[];
  tags?: Record<string, string>;
};

let overpassDownUntil = 0;

/** Até onde vale preferir um aeroporto internacional a um aeroporto menor mais perto. */
const INTL_AIRPORT_KM = 250;
const AIRPORT_WORD = /aeroporto|airport|internacional|international/i;
const INTL_WORD = /internacional|international/i;
const AIRFIELD_WORD = /aer[óo]dromo|airstrip|heli(porto|ponto|port|pad)|pista de pouso|aeroclube|clube de avia|escola|oficina|hangar|abastecimento/i;

type AirportCand = Nearby & { intl: boolean };

/**
 * "O aeroporto" do hotel: o internacional mais perto (até INTL_AIRPORT_KM), que é onde a família chega
 * de avião; sem nenhum, o mais perto. Campos de pouso sem voo comercial também têm código IATA no OSM
 * (Carlos Prates, Conselheiro Lafaiete...), então ficar só com o mais perto escondia Confins.
 */
function pickAirport(cands: AirportCand[]): Nearby | null {
  const byKm = [...cands].sort((a, b) => a.km - b.km);
  const pick = byKm.find((a) => a.intl && a.km <= INTL_AIRPORT_KM) ?? byKm[0];
  if (!pick) return null;
  const { intl: _intl, ...n } = pick;
  return n;
}

/** Uma consulta só no Overpass. Os servidores públicos às vezes estão lotados: falha rápido e cai no Nominatim. */
async function overpassNearby(lat: number, lng: number): Promise<{ nearby: Nearby[]; restaurants: number | null } | null> {
  const L = `${lat},${lng}`;
  const q = `[out:json][timeout:15];
nwr["natural"="beach"](around:8000,${L});
out tags geom;
(
  nwr["aeroway"="aerodrome"]["iata"](around:${INTL_AIRPORT_KM * 1000},${L});
  nwr["shop"="supermarket"](around:4000,${L});
  nwr["amenity"="pharmacy"](around:4000,${L});
  nwr["amenity"="hospital"](around:30000,${L});
  nwr["tourism"~"^(attraction|theme_park|museum|zoo|aquarium)$"]["name"](around:8000,${L});
  nwr["leisure"="water_park"]["name"](around:25000,${L});
);
out center tags;
nwr["amenity"~"^(restaurant|cafe|bar|fast_food|ice_cream|pub)$"](around:1000,${L});
out count;`;
  let els: OsmEl[] | null = null;
  if (Date.now() < overpassDownUntil) return null;
  for (const [ep, ms] of [["https://overpass-api.de/api/interpreter", 6000], ["https://overpass.kumi.systems/api/interpreter", 4000]] as const) {
    try {
      const res = await fetchWithTimeout(
        ep,
        {
          method: "POST",
          headers: { ...appHeaders(), "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(q),
        },
        ms,
      );
      if (!res.ok) continue;
      els = ((await res.json()) as { elements?: OsmEl[] }).elements ?? [];
      break;
    } catch { /* próximo */ }
  }
  if (!els) {
    // Fora do ar: nem tenta de novo pelos próximos 10 minutos.
    overpassDownUntil = Date.now() + 10 * 60_000;
    return null;
  }
  let restaurants: number | null = null;
  const byKind: Partial<Record<NearbyKind, Nearby[]>> = {};
  const airports: AirportCand[] = [];
  for (const el of els) {
    if (el.type === "count") {
      restaurants = num(el.tags?.total);
      continue;
    }
    const t = el.tags ?? {};
    const kind: NearbyKind | null = t.natural === "beach"
      ? "beach"
      : t.aeroway === "aerodrome"
      ? "airport"
      : t.shop === "supermarket"
      ? "supermarket"
      : t.amenity === "pharmacy"
      ? "pharmacy"
      : t.amenity === "hospital"
      ? "hospital"
      : t.tourism || t.leisure
      ? "attraction"
      : null;
    if (!kind) continue;
    const pts = el.lat != null && el.lon != null
      ? [{ lat: el.lat, lon: el.lon }]
      : el.geometry?.length
      ? el.geometry
      : el.members?.length
      ? el.members.flatMap((m) => m.geometry ?? [])
      : el.center
      ? [el.center]
      : [];
    let best: { lat: number; lon: number; km: number } | null = null;
    for (const p of pts) {
      const km = haversineKm(lat, lng, p.lat, p.lon);
      if (!best || km < best.km) best = { ...p, km };
    }
    if (!best) continue;
    let name = t["name:pt"] ?? t.name ?? NEARBY_LABEL[kind];
    if (kind === "airport") {
      if (t.iata && !name.includes(t.iata)) name = `${name} (${t.iata})`;
      const intl = INTL_WORD.test(`${t.name ?? ""} ${t["name:pt"] ?? ""} ${t["name:en"] ?? ""}`) ||
        t.aerodrome === "international" || t["aerodrome:type"] === "international";
      airports.push({ name, kind, lat: best.lat, lng: best.lon, km: round(best.km), source: "osm", intl });
      continue;
    }
    (byKind[kind] ??= []).push({ name, kind, lat: best.lat, lng: best.lon, km: round(best.km), source: "osm" });
  }
  const nearby: Nearby[] = [];
  const airport = pickAirport(airports);
  if (airport) nearby.push(airport);
  for (const [kind, list] of Object.entries(byKind) as [NearbyKind, Nearby[]][]) {
    list.sort((a, b) => a.km - b.km);
    const uniq: Nearby[] = [];
    for (const n of list) {
      if (uniq.some((u) => u.name === n.name)) continue;
      uniq.push(n);
      if (uniq.length >= NEARBY_TAKE[kind]) break;
    }
    nearby.push(...uniq);
  }
  return { nearby, restaurants };
}

type NominatimHit = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  category?: string;
  type?: string;
  geojson?: { coordinates: unknown };
  /** [latMin, latMax, lngMin, lngMax] */
  boundingbox?: string[];
};

/**
 * Ponto mais perto do hotel. Praias são faixas longas: o centro pode estar a 2 km enquanto a areia
 * está na porta. Usa o contorno quando vem; senão, o retângulo da praia (bom para faixas finas).
 */
function nearestVertex(lat: number, lng: number, h: NominatimHit): { lat: number; lng: number; km: number } {
  const base = { lat: parseFloat(h.lat), lng: parseFloat(h.lon) };
  let best = { ...base, km: haversineKm(lat, lng, base.lat, base.lng) };
  if (h.geojson) {
    const flat = JSON.stringify(h.geojson.coordinates).match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const km = haversineKm(lat, lng, flat[i + 1], flat[i]);
      if (km < best.km) best = { lat: flat[i + 1], lng: flat[i], km };
    }
    return best;
  }
  const bb = h.boundingbox?.map(Number);
  if (bb && bb.length === 4 && bb.every(Number.isFinite)) {
    const [latMin, latMax, lngMin, lngMax] = bb;
    const inside = lat >= latMin && lat <= latMax && lng >= lngMin && lng <= lngMax;
    if (!inside) {
      const p = { lat: Math.min(latMax, Math.max(latMin, lat)), lng: Math.min(lngMax, Math.max(lngMin, lng)) };
      const km = haversineKm(lat, lng, p.lat, p.lng);
      if (km < best.km) best = { ...p, km };
    } else {
      // Dentro do retângulo: a distância até a borda mais próxima é uma boa estimativa para faixas de areia.
      const edges = [
        { lat: latMin, lng },
        { lat: latMax, lng },
        { lat, lng: lngMin },
        { lat, lng: lngMax },
      ];
      for (const e of edges) {
        const km = haversineKm(lat, lng, e.lat, e.lng);
        if (km < best.km) best = { ...e, km };
      }
    }
  }
  return best;
}

/**
 * Aeroporto pelo Nominatim. Ele corta a lista em 40 resultados, e não pelos mais perto: numa caixa
 * grande, campos de pouso pequenos tiravam Confins da lista. Por isso procura primeiro pelo nome
 * ("international airport" casa também com o nome em inglês, que quase todo aeroporto internacional tem)
 * e só depois, se não houver um internacional, qualquer aeroporto, da caixa pequena para a grande.
 * Mede até o centro do aeroporto: a borda do terreno fica atrás da cerca, longe da entrada.
 */
async function nominatimAirport(
  lat: number,
  lng: number,
  deadline: number,
): Promise<{ answered: boolean; airport: Nearby | null }> {
  const cands = new Map<string, AirportCand>();
  let answered = false;
  const search = async (q: string, d: number, intl: boolean) => {
    if (Date.now() > deadline - 2500) return;
    const box = `${lng - d},${lat + d},${lng + d},${lat - d}`;
    const hits = (await nominatim(`search?format=jsonv2&bounded=1&limit=40&viewbox=${box}&q=${encodeURIComponent(q)}`)
      .catch(() => null)) as NominatimHit[] | null;
    if (!hits) return;
    answered = true;
    for (const h of hits) {
      const name = h.name?.trim();
      if (h.type !== "aerodrome" || !name || cands.has(name)) continue;
      const p = { lat: parseFloat(h.lat), lng: parseFloat(h.lon) };
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const km = round(haversineKm(lat, lng, p.lat, p.lng));
      cands.set(name, { name, kind: "airport", lat: p.lat, lng: p.lng, km, source: "osm", intl: intl || INTL_WORD.test(name) });
    }
  };
  const real = () =>
    [...cands.values()].filter((a) => (a.intl || AIRPORT_WORD.test(a.name)) && !AIRFIELD_WORD.test(a.name));
  await search("international airport", 2.3, true);
  if (!real().some((a) => a.intl && a.km <= INTL_AIRPORT_KM)) {
    for (const d of [0.5, 1.3]) {
      await search("airport", d, false);
      if (real().length) break;
    }
  }
  const named = real();
  return { answered, airport: pickAirport(named.length ? named : [...cands.values()]) };
}

/**
 * Busca por categoria no Nominatim ("beach", "supermarket"...) dentro de uma caixa ao redor do hotel.
 * Mais lento que o Overpass (1 consulta por segundo), mas bem mais estável.
 */
async function nominatimNearby(
  lat: number,
  lng: number,
  deadline: number,
): Promise<{ nearby: Nearby[]; restaurants: number | null } | null> {
  const specs: {
    kind: NearbyKind | "restaurant";
    q: string;
    d: number;
    limit: number;
    take: number;
    ok?: (h: NominatimHit) => boolean;
  }[] = [
    { kind: "beach", q: "beach", d: 0.08, limit: 30, take: 3, ok: (h) => h.type === "beach" },
    { kind: "supermarket", q: "supermarket", d: 0.035, limit: 20, take: 1 },
    { kind: "pharmacy", q: "pharmacy", d: 0.035, limit: 20, take: 1 },
    { kind: "attraction", q: "attraction", d: 0.06, limit: 20, take: 4, ok: (h) => !!h.name },
    { kind: "hospital", q: "hospital", d: 0.25, limit: 15, take: 1 },
    { kind: "restaurant", q: "restaurant", d: 0.009, limit: 50, take: 0 },
  ];
  const nearby: Nearby[] = [];
  let restaurants: number | null = null;
  let answered = 0;
  const air = await nominatimAirport(lat, lng, deadline);
  if (air.answered) answered++;
  if (air.airport) nearby.push(air.airport);
  for (const s of specs) {
    if (Date.now() > deadline - 2500) break;
    const box = `${lng - s.d},${lat + s.d},${lng + s.d},${lat - s.d}`;
    const hits = (await nominatim(
      `search?format=jsonv2&bounded=1&limit=${s.limit}&viewbox=${box}&q=${encodeURIComponent(s.q)}`,
    ).catch(() => null)) as NominatimHit[] | null;
    if (!hits) continue;
    answered++;
    if (s.kind === "restaurant") {
      restaurants = hits.length;
      continue;
    }
    const kind = s.kind;
    const list = hits
      .filter((h) => (s.ok ? s.ok(h) : true))
      .map((h): Nearby => {
        const p = nearestVertex(lat, lng, h);
        return { name: h.name || NEARBY_LABEL[kind], kind, lat: p.lat, lng: p.lng, km: round(p.km), source: "osm" };
      })
      .sort((a, b) => a.km - b.km);
    const uniq: Nearby[] = [];
    for (const n of list) {
      if (uniq.some((u) => u.name === n.name && n.name !== NEARBY_LABEL[kind])) continue;
      uniq.push(n);
      if (uniq.length >= s.take) break;
    }
    nearby.push(...uniq);
  }
  if (!answered) return null;
  return { nearby, restaurants };
}

export async function nearbyFromOsm(
  lat: number,
  lng: number,
  deadline = Date.now() + 30000,
): Promise<{ nearby: Nearby[]; restaurants: number | null }> {
  const viaOverpass = await overpassNearby(lat, lng);
  if (viaOverpass && viaOverpass.nearby.length) return viaOverpass;
  const viaNominatim = await nominatimNearby(lat, lng, deadline);
  return viaNominatim ?? { nearby: [], restaurants: null };
}

export async function driveTimes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }[],
): Promise<({ min: number; km: number } | null)[]> {
  if (!to.length) return [];
  const coords = [from, ...to].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
  try {
    const res = await fetchWithTimeout(
      `https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`,
      { headers: appHeaders() },
      12000,
    );
    if (!res.ok) return to.map(() => null);
    const json = (await res.json()) as { durations?: (number | null)[][]; distances?: (number | null)[][] };
    return to.map((_, i) => {
      const d = json.durations?.[0]?.[i + 1];
      const m = json.distances?.[0]?.[i + 1];
      return d != null && m != null ? { min: Math.round(d / 60), km: round(m / 1000, 1) } : null;
    });
  } catch {
    return to.map(() => null);
  }
}

export async function regionPhotos(lat: number, lng: number, limit = 12): Promise<Photo[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "geosearch",
    ggscoord: `${lat}|${lng}`,
    ggsradius: "5000",
    ggslimit: "50",
    ggsnamespace: "6",
    prop: "imageinfo",
    iiprop: "url|extmetadata|size|mime",
    iiurlwidth: "960",
    origin: "*",
  });
  try {
    const res = await fetchWithTimeout(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: appHeaders() }, 12000);
    if (!res.ok) return [];
    const json = (await res.json()) as { query?: { pages?: Record<string, Record<string, unknown>> } };
    const pages = Object.values(json.query?.pages ?? {});
    const out: (Photo & { score: number })[] = [];
    for (const p of pages) {
      const title = String(p.title ?? "");
      const info = (p.imageinfo as Record<string, unknown>[] | undefined)?.[0];
      if (!info || info.mime !== "image/jpeg") continue;
      const md = (info.extmetadata ?? {}) as Record<string, { value?: string }>;
      const about = `${title} ${md.ImageDescription?.value ?? ""} ${md.Categories?.value ?? ""}`;
      if (
        /\b(map|mapa|logo|bras[aã]o|bandeira|flag|coat of arms|diagram|planta|selo|stamp|pet|pets|cachorro|dog|dogs|gato|cat|cats|bicho|retrato|portrait|selfie|casamento|wedding|ong|documento|screenshot)\b/i
          .test(about)
      ) continue;
      const w = num(info.width) ?? 0;
      const h = num(info.height) ?? 0;
      if (w < 800 || h < 500) continue;
      const artist = cleanText(md.Artist?.value ?? "", 60);
      const lic = cleanText(md.LicenseShortName?.value ?? "", 30);
      // A legenda vem do nome do arquivo ("Muro Alto - PE - panoramio.jpg" -> "Muro Alto - PE").
      let caption = cleanText(
        title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " ").replace(/\s*[-–]\s*panoramio.*$/i, "")
          .replace(/\s*\(\d+\)$/, ""),
        120,
      );
      if (caption && (/^(img|dsc|dscn|dji|pxl|photo|foto)[\s_-]*\d/i.test(caption) || /^[\d\s_-]+$/.test(caption) || /dronepicr/i.test(caption))) {
        caption = null;
      }
      out.push({
        url: String(info.thumburl ?? info.url),
        caption,
        credit: [artist, lic].filter(Boolean).join(" · ") + " · Wikimedia Commons",
        source: "region",
        // Paisagem de praia e mar primeiro; rua, prédio e interiores por último.
        score: (w >= h ? 1 : 0) + Math.min(w, 4000) / 4000 +
          (/praia|beach|\bmar\b|\bsea\b|ocean|piscinas? naturais|coqueir|p[ôo]r do sol|sunset|lagoa|ilha|island|falésia|dunas?|bay|baía|enseada/i.test(about) ? 1.5 : 0) -
          (/\b(rua|street|avenida|avenue|pr[ée]dio|edif[íi]cio|building|igreja|church|interior|museu|museum|estação|station|janela|window)\b/i.test(about) ? 1 : 0),
      });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit).map(({ score: _s, ...rest }) => rest);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Categorias automáticas (quando não há IA)
// ---------------------------------------------------------------------------

const KW = {
  lazer: /piscina|pool|spa\b|academia|fitness|gym|sauna|hidromassagem|jacuzzi|hot tub|praia privativa|private beach|p[ée] na areia|beachfront|frente (para o|ao) mar|quadra|tennis|t[êe]nis|parque aqu[áa]tico|water ?park|tobo[áa]gua|water ?slide|trilha|hiking|bicicleta|bike|caiaque|kayak|stand.?up|golf|jogos|game ?room|cinema|marina|mergulho|snorkel/gi,
  familia: /kids|clube infantil|recrea[çc][ãa]o|monitor|crian[çc]a|children|playground|parquinho|piscina infantil|kiddie|ber[çc]o|crib|bab[áa]|babysit|fam[íi]lia|family|quartos? conjugados|connecting/gi,
  gastronomia: /restaurante|restaurant|\bbar\b|caf[ée] da manh[ãa]|breakfast|all.?inclusive|tudo inclu[íi]do|pens[ãa]o completa|meia pens[ãa]o|full board|half board|servi[çc]o de quarto|room service|snack|lanchonete|gastronom/gi,
  conforto: /ar.?condicionado|air.?condition|wi.?fi|estacionamento|parking|cofre|safe\b|frigobar|minibar|varanda|balcony|vista (para o )?mar|sea view|ocean view|elevador|elevator|lift|banheira|bathtub|roup[ãa]o|bathrobe|blackout|smart ?tv/gi,
};

function countMatches(text: string, re: RegExp): number {
  const found = new Set<string>();
  for (const m of text.matchAll(re)) found.add(m[0].toLowerCase().slice(0, 6));
  return found.size;
}

export function autoCategories(d: HotelData): Partial<Record<CategoryKey, CategoryScore>> {
  const cats: Partial<Record<CategoryKey, CategoryScore>> = {};
  const text = [d.amenities.join(" | "), d.summary ?? "", d.category ?? ""].join(" | ");
  const beach = d.nearby.filter((n) => n.kind === "beach").sort((a, b) => a.km - b.km)[0];

  // Localização
  const parts: number[] = [];
  const notes: string[] = [];
  if (beach) {
    const k = beach.km;
    parts.push(k <= 0.15 ? 10 : k <= 0.5 ? 9 : k <= 1 ? 8 : k <= 2 ? 6.5 : k <= 5 ? 5 : 3.5);
    notes.push(`${fmtKm(k)} da praia`);
  }
  const trip = d.nearby.filter((n) => n.kind === "trip");
  if (trip.length) {
    // Aeroporto não precisa estar perto: 40 km é normal. Os outros pontos, quanto mais perto melhor.
    const s = trip.map((t) =>
      /aeroporto|airport|aer[óo]dromo/i.test(t.name)
        ? (t.km <= 15 ? 10 : t.km <= 30 ? 8.5 : t.km <= 50 ? 7 : t.km <= 80 ? 5 : 3)
        : (t.km <= 1 ? 10 : t.km <= 3 ? 8.5 : t.km <= 7 ? 7 : t.km <= 15 ? 5.5 : t.km <= 30 ? 4 : 2.5)
    );
    parts.push(s.reduce((a, b) => a + b, 0) / s.length);
    notes.push("distância até os pontos da viagem");
  }
  if (!parts.length && d.restaurantsWithin1km != null) {
    const r = d.restaurantsWithin1km;
    parts.push(r >= 30 ? 8 : r >= 10 ? 7 : r >= 3 ? 6 : 4.5);
    notes.push(`${r} lugares para comer a até 1 km`);
  }
  if (parts.length) {
    cats.localizacao = {
      score: round(parts.reduce((a, b) => a + b, 0) / parts.length, 1),
      note: "Considera " + notes.join(" e ") + ".",
      source: "auto",
    };
  }
  if (d.stars) {
    cats.conforto = {
      score: round(Math.min(10, d.stars * 1.8 + Math.min(1, countMatches(text, KW.conforto) * 0.2)), 1),
      note: `${d.stars} estrelas${countMatches(text, KW.conforto) ? " e comodidades de conforto listadas" : ""}.`,
      source: "auto",
    };
  }
  if (d.amenities.length || d.summary) {
    const l = countMatches(text, KW.lazer);
    const f = countMatches(text, KW.familia);
    const g = countMatches(text, KW.gastronomia) + ((d.restaurantsWithin1km ?? 0) >= 10 ? 1 : 0);
    if (l) cats.lazer = { score: round(Math.min(10, 4.5 + l * 1.1), 1), note: `${l} itens de lazer encontrados na página.`, source: "auto" };
    if (f) cats.familia = { score: round(Math.min(10, 5 + f * 1.2), 1), note: `${f} itens para famílias/crianças encontrados.`, source: "auto" };
    if (g) cats.gastronomia = { score: round(Math.min(10, 5 + g * 1.1), 1), note: `${g} opções de alimentação encontradas.`, source: "auto" };
  }
  return cats;
}

export function fmtKm(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

function templateBriefing(d: HotelData): string {
  const s: string[] = [];
  const kind = (d.category ?? "hotel").toLowerCase();
  let first = `${d.name} é ${/^[aeiou]/i.test(kind) ? "um" : "um"} ${kind}`;
  if (d.stars) first += ` ${d.stars} estrelas`;
  if (d.city) first += ` em ${d.city}`;
  s.push(first + ".");
  const beach = d.nearby.filter((n) => n.kind === "beach").sort((a, b) => a.km - b.km)[0];
  if (beach) {
    const walk = Math.round((beach.km * 1.3 * 60) / 4.8);
    s.push(
      beach.km <= 0.2
        ? `Fica praticamente na areia da ${beach.name === "Praia" ? "praia" : beach.name}.`
        : `A praia mais próxima (${beach.name}) fica a ${fmtKm(beach.km)} em linha reta${beach.km < 3 ? `, cerca de ${walk} min a pé` : ""}.`,
    );
  }
  const airport = d.nearby.find((n) => n.kind === "airport");
  if (airport) {
    s.push(
      `O ${airport.name} está a ${fmtKm(airport.driveKm ?? airport.km)}${airport.driveMin ? ` (≈ ${airport.driveMin} min de carro)` : ""}.`,
    );
  }
  if (d.rating) {
    s.push(
      `Os hóspedes dão nota ${d.rating.value.toLocaleString("pt-BR")}/${d.rating.scale}${d.rating.count ? ` em ${d.rating.count.toLocaleString("pt-BR")} avaliações` : ""}${d.rating.source ? ` (${d.rating.source})` : ""}.`,
    );
  }
  if (d.amenities.length) s.push(`Comodidades citadas: ${d.amenities.slice(0, 8).join(", ")}.`);
  if (d.restaurantsWithin1km) s.push(`Há ${d.restaurantsWithin1km} restaurantes, cafés e bares num raio de 1 km.`);
  return s.join(" ");
}

// ---------------------------------------------------------------------------
// Orquestração
// ---------------------------------------------------------------------------

// ---------- Onde ver preço e vaga (motor de reservas ou WhatsApp do hotel) ----------

/** WhatsApp do hotel: links wa.me / api.whatsapp.com na página. Só dígitos com DDI. */
export function findWhatsapp(html: string): string | null {
  const m = html.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|web\.whatsapp\.com\/send\/?\?phone=)\+?(\d[\d\s().-]{9,18}\d)/i);
  if (!m) return null;
  const d = m[1].replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d.length >= 12 && d.length <= 13 ? d : null;
}

/**
 * Detecta, só lendo a página pública do hotel, onde a família vê preço e vaga:
 * o motor de reservas (com modelo de link com datas, quando o motor aceita) ou o WhatsApp.
 */
export function detectBooking(html: string, baseUrl: string): Booking | null {
  const whatsapp = findWhatsapp(html);
  const hrefs = [...html.matchAll(/(?:href|action)\s*=\s*["']([^"']+)["']/gi)]
    .map((m) => {
      try {
        return new URL(decodeEntities(m[1]), baseUrl).href;
      } catch {
        return null;
      }
    })
    .filter((u): u is string => !!u && /^https?:/i.test(u));
  const engine = detectEngine(html, hrefs);
  if (engine) return { ...engine, whatsapp };
  // Página de reservas no próprio site (sem datas no link: o motor é desconhecido).
  const own = hrefs.find((u) => {
    try {
      const a = new URL(u);
      return a.host === new URL(baseUrl).host && /\/(?:reservas?|bookings?|booking|reserve)\/?(?:$|[?#])/i.test(a.pathname + a.search);
    } catch {
      return false;
    }
  });
  if (own) return { engine: "site", url: own, template: null, whatsapp };
  return whatsapp ? { engine: "whatsapp", url: null, template: null, whatsapp } : null;
}

/**
 * Motores de reserva conhecidos, pelos formatos públicos de link (os mesmos que o formulário do site gera).
 * Omnibees: id do hotel no campo q do formulário ou nos links. Foco (site montado por JavaScript):
 * rota /search/entrada/saída/quartos do próprio site.
 */
function detectEngine(html: string, hrefs: string[]): Omit<Booking, "whatsapp"> | null {
  if (/omnibees/i.test(html)) {
    const id =
      html.match(/name=["']q["'][^>]*value=["'](\d{2,7})["']/i)?.[1] ??
      html.match(/value=["'](\d{2,7})["'][^>]*name=["']q["']/i)?.[1] ??
      hrefs.map((u) => u.match(/omnibees\.com\/[^"']*[?&]q=(\d{2,7})/i)?.[1]).find(Boolean) ??
      html.match(/omnibees\.com\/[^"'\s]*[?&](?:amp;)?q=(\d{2,7})/i)?.[1] ??
      null;
    if (id) {
      return {
        engine: "omnibees",
        url: `https://book.omnibees.com/hotelresults?q=${id}&lang=pt-BR`,
        template: `https://book.omnibees.com/hotelresults?q=${id}&lang=pt-BR&CheckIn={checkin_ddmmyyyy}&CheckOut={checkout_ddmmyyyy}&NRooms={rooms}&ad={adults_per_room}&ch={children_per_room}&ag={child_ages_per_room}`,
      };
    }
  }
  if (/focomultimidia\.com/i.test(html)) {
    const origin = hrefs.map((u) => u.match(/^https?:\/\/[^/]+/)?.[0]).find((o) => o && !/focomultimidia|google|facebook|instagram/i.test(o));
    if (origin) {
      return {
        engine: "foco",
        url: `${origin}/`,
        template: `${origin}/search/{checkin_iso}/{checkout_iso}/{foco_rooms}`,
        note: "Link no formato do motor da Foco. Se abrir sem as datas, escolha-as na página.",
      };
    }
  }
  return null;
}

export async function researchHotel(input: ResearchInput): Promise<HotelData> {
  const log = input.log ?? (() => {});
  const url = assertPublicUrl(input.url).toString();
  const warnings: string[] = [];
  const sources = new Set<string>([url]);

  log("fetching page");
  const page = await fetchPage(url);
  const ex: Extracted = page.html && !page.blocked ? extractFromHtml(page.html, page.finalUrl) : extractFromHtml("", page.finalUrl);
  const hints = { ...hintsFromUrl(url), ...Object.fromEntries(Object.entries(hintsFromUrl(page.finalUrl)).filter(([, v]) => v != null)) };
  if (page.blocked || !page.html) {
    // Sites montados por JavaScript (Angular/React) chegam como uma casca vazia: não é bloqueio, mas não dá para ler.
    const jsShell = !!page.html && /<(?:[a-z]+-root|app-root)\b|<div id=["'](?:root|app|__next)["']>\s*<\/div>/i.test(page.html);
    warnings.push(
      jsShell
        ? `O site ${hostLabel(page.finalUrl)} monta a página no navegador e não deu para ler as fotos automaticamente. Na revisão, cole links de fotos do site.`
        : `O site ${hostLabel(page.finalUrl)} não deixou ler a página automaticamente; usei o nome do link${input.ai ? ", a pesquisa na web" : ""} e o mapa.`,
    );
  }

  const destination = input.destination ?? null;
  const pois = (input.pois ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).slice(0, 10);

  // Nome: o que a pessoa digitou na revisão > página > link > domínio do site.
  const siteWords = titleCase(hostLabel(page.finalUrl).replace(/\.(com|net|org|tur|hotel|travel)?(\.[a-z]{2})?$/i, "").replace(/[-_.]/g, " "));
  const name = cleanText(input.nameOverride ?? "", 160) ??
    (page.blocked || !page.html ? null : ex.name) ??
    hints.name ??
    (/booking|tripadvisor|expedia|hoteis|hotels|decolar|airbnb|google|trivago|kayak/i.test(hostLabel(page.finalUrl)) ? null : siteWords) ??
    "Hotel sem nome";

  const booking = page.html && !page.blocked ? detectBooking(page.html, page.finalUrl) : null;
  const d: HotelData = {
    version: 1,
    name,
    url,
    sourceHost: hostLabel(page.finalUrl),
    siteName: ex.siteName,
    category: ex.category,
    stars: ex.stars,
    rating: ex.rating,
    priceRange: ex.priceRange,
    address: ex.address,
    city: ex.city ?? hints.city,
    lat: input.coords?.lat ?? hints.lat ?? ex.lat,
    lng: input.coords?.lng ?? hints.lng ?? ex.lng,
    locationPrecision: input.coords || hints.lat != null || ex.lat != null ? "exact" : "unknown",
    summary: ex.description,
    briefing: null,
    highlights: [],
    watchouts: [],
    amenities: ex.amenities.slice(0, 40),
    categories: {},
    photos: ex.images.map((u) => ({ url: u, source: "hotel" as const })),
    regionPhotos: [],
    nearby: [],
    restaurantsWithin1km: null,
    sources: [],
    meta: { aiUsed: false, model: null, researchedAt: new Date().toISOString(), warnings },
    booking,
  };

  // Poucas fotos na página inicial do site do hotel? Busca nas páginas de galeria, acomodações e lazer.
  if (page.html && !page.blocked && !OTA_HOST.test(hostLabel(page.finalUrl)) && ex.images.length < 15) {
    log("more site photos");
    const inner = await moreSiteImages(page.html, page.finalUrl, ex.images);
    if (inner.length) d.photos = mergeSitePhotos(ex.images, inner).map((u) => ({ url: u, source: "hotel" as const }));
  }

  // Pesquisa com IA (opcional)
  let ai: AiResult | null = null;
  if (input.ai) {
    log("ai research");
    try {
      const r = await input.ai({
        url,
        finalUrl: page.finalUrl,
        pageBlocked: page.blocked,
        extracted: {
          name: d.name,
          siteName: ex.siteName,
          description: ex.description,
          category: ex.category,
          stars: ex.stars,
          rating: ex.rating,
          address: ex.address,
          city: d.city,
          lat: d.lat,
          lng: d.lng,
          amenities: ex.amenities.slice(0, 30),
          imagesFound: ex.images.length,
        },
        destination,
        pois,
      });
      if (r) {
        ai = r.result;
        d.meta.aiUsed = true;
        d.meta.model = r.model;
      }
    } catch (e) {
      warnings.push("A pesquisa com IA falhou desta vez: " + (e instanceof Error ? e.message : String(e)).slice(0, 160));
    }
  }

  if (ai) {
    d.name = cleanText(ai.name, 160) ?? d.name;
    d.category = cleanText(ai.category, 60) ?? d.category;
    if (ai.stars != null && ai.stars >= 1 && ai.stars <= 5) d.stars = d.stars ?? ai.stars;
    if (!d.rating && ai.rating_value != null && ai.rating_scale) {
      d.rating = {
        value: ai.rating_value,
        scale: ai.rating_scale,
        count: ai.rating_count != null ? Math.round(ai.rating_count) : null,
        source: cleanText(ai.rating_source, 60),
      };
    }
    d.priceRange = cleanText(ai.price_range, 80) ?? d.priceRange;
    d.address = d.address ?? cleanText(ai.address, 200);
    d.city = d.city ?? cleanText(ai.city, 80);
    if (d.lat == null && ai.latitude != null && ai.longitude != null && Math.abs(ai.latitude) <= 90 && Math.abs(ai.longitude) <= 180) {
      d.lat = ai.latitude;
      d.lng = ai.longitude;
      d.locationPrecision = "approximate";
    }
    d.summary = cleanText(ai.summary, 400) ?? d.summary;
    d.briefing = typeof ai.briefing === "string" ? ai.briefing.trim().slice(0, 4000) : null;
    d.highlights = (ai.highlights ?? []).map((x) => cleanText(x, 140)).filter((x): x is string => !!x).slice(0, 8);
    d.watchouts = (ai.watchouts ?? []).map((x) => cleanText(x, 140)).filter((x): x is string => !!x).slice(0, 8);
    const am = new Set(d.amenities.map((a) => a.toLowerCase()));
    for (const a of ai.amenities ?? []) {
      const c = cleanText(a, 60);
      if (c && !am.has(c.toLowerCase())) {
        am.add(c.toLowerCase());
        d.amenities.push(c);
      }
    }
    d.amenities = d.amenities.slice(0, 40);
    for (const [k, v] of Object.entries(ai.categories ?? {})) {
      if (v && typeof v.score === "number" && v.score >= 0 && v.score <= 10) {
        d.categories[k as CategoryKey] = { score: round(v.score, 1), note: cleanText(v.note, 240) ?? "", source: "ai" };
      }
    }
    // Fotos do site oficial do hotel têm preferência. Se o link era de reserva/mapa (ou o site não abriu
    // e a IA achou outro endereço), busca as fotos direto no site do hotel e coloca na frente.
    const official = typeof ai.official_site === "string" && /^https?:\/\//.test(ai.official_site) ? ai.official_site : null;
    const ownCount = () => d.photos.filter((p) => p.source === "hotel").length;
    if (official && !OTA_HOST.test(hostLabel(official)) && hostLabel(official) !== hostLabel(page.finalUrl) && ownCount() < 8) {
      try {
        assertPublicUrl(official);
        log("official site photos");
        const op = await fetchPage(official);
        if (op.html && !op.blocked) {
          const oex = extractFromHtml(op.html, op.finalUrl);
          const imgs = oex.images.length < 15 ? mergeSitePhotos(oex.images, await moreSiteImages(op.html, op.finalUrl, oex.images)) : oex.images;
          if (imgs.length) {
            const keys = new Set(imgs.map(imageKey));
            d.photos = [...imgs.map((u) => ({ url: u, source: "hotel" as const })), ...d.photos.filter((p) => !keys.has(imageKey(p.url)))];
            sources.add(op.finalUrl);
          }
        }
      } catch { /* segue com o que tem */ }
    }
    // Fotos que a IA achou em outros sites: só entram se o site do hotel trouxe poucas.
    const officialHost = official ? hostLabel(official) : null;
    const seen = new Set(d.photos.map((p) => imageKey(p.url)));
    let extra = 0;
    for (const p of ai.photos ?? []) {
      const abs = absolutize(p.url ?? "", url);
      if (!abs || IMG_BAD.test(abs) || IMG_BAD_2.test(abs) || seen.has(imageKey(abs))) continue;
      const fromOfficial = officialHost != null && hostLabel(abs).endsWith(officialHost.replace(/^www\./, ""));
      if (!fromOfficial && (ownCount() >= 5 || extra >= 8)) continue;
      seen.add(imageKey(abs));
      if (!fromOfficial) extra++;
      d.photos.push({ url: upgradeImage(abs), caption: cleanText(p.caption, 100), source: fromOfficial ? "hotel" : "ai" });
    }
    for (const s of ai.sources ?? []) if (/^https?:\/\//.test(s)) sources.add(s);
  }

  // Localização
  let near: { lat: number; lng: number } | null = input.destinationLat != null && input.destinationLng != null
    ? { lat: input.destinationLat, lng: input.destinationLng }
    : null;
  if (d.lat == null || d.lng == null) {
    log("geocoding");
    // Sem coordenadas do destino, descobre onde ele fica para limitar a busca do hotel à região.
    if (!near && destination) near = await geocode(destination);
    const where = d.city ?? destination ?? "";
    // "NANNAI - Destinos Exclusivos" -> "NANNAI"
    const geoName = d.name.split(/\s+[-|–—:·]\s+/)[0].trim();
    const tries = [
      d.address,
      [geoName, where].filter(Boolean).join(", "),
      hints.name && hints.name !== geoName ? [hints.name, where].filter(Boolean).join(", ") : null,
      near ? geoName : null,
    ].filter((x): x is string => !!x);
    const accept = (hit: GeoHit, exact: boolean) => {
      d.lat = hit.lat;
      d.lng = hit.lng;
      d.locationPrecision = exact ? "exact" : "approximate";
      d.address = d.address ?? hit.address;
      d.city = d.city ?? hit.city;
    };
    for (const q of [...new Set(tries)]) {
      const hit = await geocode(q, q === geoName ? near : null, q === d.address ? null : geoName);
      if (hit) {
        accept(hit, hit.isLodging || q === d.address);
        break;
      }
    }
    if (d.lat == null) {
      const hit = await photonLodging([geoName, where].filter(Boolean).join(" "), near);
      if (hit) accept(hit, true);
    }
    if (d.lat == null) {
      const center = near ?? (destination ? await geocode(destination) : null);
      if (center) {
        d.lat = center.lat;
        d.lng = center.lng;
        d.locationPrecision = "approximate";
        warnings.push("Não achei o endereço exato do hotel; o mapa mostra o centro do destino. Confira a localização na revisão.");
      }
    }
  }
  if (d.lat != null && d.lng != null && (!d.address || !d.city)) {
    const r = await reverseGeocode(d.lat, d.lng);
    d.address = d.address ?? r.address;
    d.city = d.city ?? r.city;
  }

  if (ai) {
    for (const a of ai.attractions ?? []) {
      const nm = cleanText(a.name, 80);
      if (!nm || d.nearby.some((n) => n.name.toLowerCase() === nm.toLowerCase())) continue;
      d.nearby.push({
        name: nm,
        kind: /praia|beach/i.test(a.kind + nm) ? "beach" : "attraction",
        lat: 0,
        lng: 0,
        km: a.distance_km != null && a.distance_km >= 0 ? round(a.distance_km) : -1,
        source: "ai",
        note: cleanText(a.note, 140),
      });
    }
  }
  d.meta.briefingAuto = !d.briefing;

  if (d.lat != null && d.lng != null) {
    if (input.enrich !== false) {
      log("nearby + photos");
      await enrichLocation(d, pois, { deadlineMs: 35000 });
    } else {
      // O app faz esta etapa no navegador (os servidores públicos de mapa preferem assim).
      for (const p of pois) {
        d.nearby.push({ name: p.name, kind: "trip", lat: p.lat, lng: p.lng, km: round(haversineKm(d.lat, d.lng, p.lat, p.lng)), source: "trip" });
      }
      applyAutoText(d);
    }
  } else {
    warnings.push("Não consegui localizar o hotel no mapa.");
    applyAutoText(d);
  }
  if (!d.photos.length && !page.blocked) {
    warnings.push("Não encontrei fotos do hotel nessa página. Você pode colar links de fotos na revisão.");
  }

  if (d.lat != null) sources.add(`https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lng}#map=16/${d.lat}/${d.lng}`);
  d.sources = [...sources].slice(0, 12);
  d.photos = d.photos.slice(0, 30);
  return d;
}

export const WARN_OSM =
  'O OpenStreetMap não respondeu agora; distâncias até praia e aeroporto ficaram de fora. Use "Atualizar mapa" mais tarde.';

/** Recalcula categorias automáticas e o resumo automático (mantém o que veio da IA). */
export function applyAutoText(d: HotelData) {
  for (const k of Object.keys(d.categories) as CategoryKey[]) {
    if (d.categories[k]?.source === "auto") delete d.categories[k];
  }
  const auto = autoCategories(d);
  for (const [k, v] of Object.entries(auto)) {
    if (!d.categories[k as CategoryKey] && v) d.categories[k as CategoryKey] = v;
  }
  if (d.meta.briefingAuto || !d.briefing) {
    d.briefing = templateBriefing(d);
    d.meta.briefingAuto = true;
  }
}

/**
 * A partir das coordenadas do hotel: praias, aeroporto, mercado, farmácia, atrações,
 * fotos da região e tempo de carro. Roda no servidor e também no navegador
 * (quando alguém ajusta a localização na revisão ou pede "Atualizar mapa").
 */
export async function enrichLocation(d: HotelData, pois: Poi[], opts: { deadlineMs?: number } = {}): Promise<void> {
  if (d.lat == null || d.lng == null) return;
  const lat = d.lat;
  const lng = d.lng;
  const deadline = Date.now() + (opts.deadlineMs ?? 35000);
  const fromAi = d.nearby.filter((n) => n.source === "ai");
  const [osm, region] = await Promise.all([nearbyFromOsm(lat, lng, deadline), regionPhotos(lat, lng)]);
  d.meta.warnings = d.meta.warnings.filter((w) => w !== WARN_OSM);
  if (!osm.nearby.length && osm.restaurants == null) d.meta.warnings.push(WARN_OSM);
  d.restaurantsWithin1km = osm.restaurants;
  if (region.length) d.regionPhotos = region;

  // Um lugar que já é ponto da viagem (ex.: o aeroporto) aparece uma vez só, como ponto da viagem.
  const tripNames = new Set(pois.map((p) => p.name.toLowerCase()));
  const nearby: Nearby[] = osm.nearby.filter((n) => !tripNames.has(n.name.toLowerCase()));
  for (const p of pois) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    nearby.push({ name: p.name, kind: "trip", lat: p.lat, lng: p.lng, km: round(haversineKm(lat, lng, p.lat, p.lng)), source: "trip" });
  }
  for (const a of fromAi) {
    if (!nearby.some((n) => n.name.toLowerCase() === a.name.toLowerCase())) nearby.push(a);
  }

  // Tempo de carro até aeroporto, pontos da viagem e praias longe demais para ir a pé.
  const targets = nearby
    .filter((n) => n.source !== "ai" && (n.kind === "airport" || n.kind === "trip" || (n.kind === "beach" && n.km > 1.5)))
    .slice(0, 12);
  if (targets.length) {
    const times = await driveTimes({ lat, lng }, targets.map((t) => ({ lat: t.lat, lng: t.lng })));
    targets.forEach((t, i) => {
      const r = times[i];
      if (r) {
        t.driveMin = r.min;
        t.driveKm = r.km;
      }
    });
  }
  d.nearby = nearby;
  applyAutoText(d);
}
