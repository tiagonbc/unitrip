import type { Hotel, Nearby, Photo } from "./types";

export function fmtKm(km: number): string {
  if (km < 0) return "";
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

/** "350 m · 5 min a pé" ou "12 km · 18 min de carro" */
export function fmtDistance(n: Nearby): string {
  if (n.km < 0) return "distância aproximada não informada";
  const parts = [fmtKm(n.km)];
  if (n.km <= 1.6) parts.push(`${Math.max(1, Math.round((n.km * 1.3 * 60) / 4.8))} min a pé`);
  else if (n.driveMin != null) parts.push(`${n.driveMin} min de carro`);
  return parts.join(" · ");
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function parseDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function fmtDateRange(start: string | null, end: string | null): string | null {
  if (!start && !end) return null;
  if (start && !end) {
    const a = parseDate(start);
    return `a partir de ${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  }
  if (!start && end) {
    const b = parseDate(end);
    return `até ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  }
  const a = parseDate(start!);
  const b = parseDate(end!);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
}

export function nights(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const n = Math.round((parseDate(end).getTime() - parseDate(start).getTime()) / 86400000);
  return n > 0 ? n : null;
}

export function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?";
}

const AVATAR_COLORS = ["#0E7C7B", "#E2674A", "#7A5CC0", "#D99A1E", "#2F7DC1", "#C2477A", "#3E9E5B", "#8A6B4E"];
export function colorFor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** Fotos para mostrar: do hotel primeiro; sem nenhuma, as da região. */
export function hotelPhotos(h: Hotel): Photo[] {
  const own = h.data.photos ?? [];
  return own.length ? own : h.data.regionPhotos ?? [];
}

export function coverOf(h: Hotel): string | null {
  return hotelPhotos(h)[0]?.url ?? null;
}

/** true quando o hotel tem fotos próprias (senão o app mostra fotos da região, com aviso). */
export function hasOwnPhotos(h: Hotel): boolean {
  return (h.data.photos ?? []).length > 0;
}

/** Capa da votação: a primeira foto própria de algum hotel; fotos da região só se nenhum tiver. */
export function tripCover(hotels: Hotel[]): string | null {
  return hotels.find(hasOwnPhotos)?.data.photos[0]?.url ?? hotels.map(coverOf).find(Boolean) ?? null;
}

export function nearestBeach(h: Hotel): Nearby | null {
  return (h.data.nearby ?? []).filter((n) => n.kind === "beach" && n.km >= 0).sort((a, b) => a.km - b.km)[0] ?? null;
}

export function airport(h: Hotel): Nearby | null {
  return (h.data.nearby ?? []).find((n) => n.kind === "airport") ?? null;
}

/** "Pé na areia" ou "450 m da praia"; null sem praia por perto. */
export function beachText(h: Hotel): string | null {
  const b = nearestBeach(h);
  if (!b) return null;
  return b.km <= 0.2 ? "Pé na areia" : `${fmtKm(b.km)} da praia`;
}

/** "R$ 650 a R$ 900 por noite" → "R$ 650" (rótulo curto para o pino do mapa). */
export function shortPrice(range: string | null | undefined): string | null {
  const m = range?.match(/R\$\s*(\d[\d.]*(?:,\d{2})?)/);
  return m ? `R$ ${m[1].replace(/,00$/, "")}` : null;
}

/** ["Ana", "Bruno", "você"] → "Ana, Bruno e você" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export function shareUrl(slug: string): string {
  return `${location.origin}${location.pathname}#/v/${slug}`;
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Só deixa passar links http(s) — dados vindos de sites e da IA nunca viram javascript: */
export function safeHref(u: string | null | undefined): string | undefined {
  if (!u) return undefined;
  return /^https?:\/\//i.test(u) ? u : undefined;
}
