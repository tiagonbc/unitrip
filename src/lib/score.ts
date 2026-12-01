import type { CategoryKey, HotelData } from "./types";

export type ScorePart = {
  key: CategoryKey | "avaliacao";
  label: string;
  emoji: string;
  score: number;
  weight: number;
  note: string;
  source: "ai" | "auto" | "guests";
};

export const CATEGORY_META: Record<CategoryKey | "avaliacao", { label: string; emoji: string; weight: number }> = {
  avaliacao: { label: "Nota dos hóspedes", emoji: "💬", weight: 0.25 },
  localizacao: { label: "Localização", emoji: "📍", weight: 0.25 },
  conforto: { label: "Conforto", emoji: "🛏️", weight: 0.12 },
  lazer: { label: "Lazer", emoji: "🏊", weight: 0.12 },
  familia: { label: "Família e crianças", emoji: "👨‍👩‍👧", weight: 0.1 },
  gastronomia: { label: "Comida", emoji: "🍽️", weight: 0.08 },
  custo_beneficio: { label: "Custo-benefício", emoji: "💰", weight: 0.08 },
};

export type Score = {
  total: number | null;
  parts: ScorePart[];
  /** 0..1: quanto do peso total tinha dado de verdade. */
  coverage: number;
};

/**
 * Nota UniTrip (0 a 10): média ponderada das categorias que temos.
 * Categorias sem informação ficam de fora e o peso é redistribuído.
 */
export function computeScore(d: HotelData | null | undefined): Score {
  if (!d) return { total: null, parts: [], coverage: 0 };
  const parts: ScorePart[] = [];
  if (d.rating && d.rating.scale > 0) {
    const v = Math.max(0, Math.min(10, (d.rating.value / d.rating.scale) * 10));
    parts.push({
      key: "avaliacao",
      ...CATEGORY_META.avaliacao,
      score: Math.round(v * 10) / 10,
      note: `${fmtDec(d.rating.value)}/${d.rating.scale}${d.rating.count ? ` em ${d.rating.count.toLocaleString("pt-BR")} avaliações` : ""}${d.rating.source ? ` · ${d.rating.source}` : ""}`,
      source: "guests",
    });
  }
  for (const key of Object.keys(CATEGORY_META) as (CategoryKey | "avaliacao")[]) {
    if (key === "avaliacao") continue;
    const c = d.categories?.[key];
    if (!c || typeof c.score !== "number") continue;
    parts.push({ key, ...CATEGORY_META[key], score: c.score, note: c.note, source: c.source });
  }
  const totalWeight = Object.values(CATEGORY_META).reduce((a, b) => a + b.weight, 0);
  const w = parts.reduce((a, p) => a + p.weight, 0);
  if (!parts.length || w === 0) return { total: null, parts, coverage: 0 };
  const total = parts.reduce((a, p) => a + p.score * p.weight, 0) / w;
  return { total: Math.round(total * 10) / 10, parts, coverage: w / totalWeight };
}

export function scoreLabel(total: number | null, coverage = 1): string {
  if (total == null) return "Sem nota";
  // Com poucos dados (ex.: só a localização), não dá para chamar de "Excelente".
  if (coverage < 0.35) return "Nota parcial";
  if (total >= 9) return "Excepcional";
  if (total >= 8) return "Excelente";
  if (total >= 7) return "Muito bom";
  if (total >= 6) return "Bom";
  return "Razoável";
}

export function fmtDec(n: number, digits = 1): string {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
