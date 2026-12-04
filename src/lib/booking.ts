// Disponibilidade e cotação: monta, de forma determinística, o link do sistema de reservas do hotel
// com as datas e a ocupação dos quartos, e a mensagem de pedido de cotação para o WhatsApp do hotel.
// Nada aqui adivinha preço: quem diz o preço é o site do hotel (o visitante vê) ou o próprio hotel.
import { fmtDateRange, joinNames, nights, plural, safeHref } from "./format";
import type { Booking, GroupCheck, Hotel, Quote, Room, Trip, TripGroup } from "./types";

/** Ocupação de um quarto, sem nomes. */
export type Occupancy = { adults: number; ages: number[] };

/**
 * Quartos da viagem para pedir preço: as listas de hóspedes e, de quem só disse números,
 * as pessoas repartidas pelos quartos (contadas como adultos). approx = falta informação.
 */
export function tripRooms(g: TripGroup | null | undefined): { rooms: Occupancy[]; approx: boolean } {
  const rooms: Occupancy[] = (g?.rooms ?? []).map((r) => ({ adults: Math.max(r.adults, r.ages.length ? 0 : 1), ages: r.ages }));
  const n = g?.counted_rooms ?? 0;
  if (n > 0) {
    const people = Math.max(g?.counted_people ?? n, n);
    for (let i = 0; i < n; i++) rooms.push({ adults: Math.floor(people / n) + (i < people % n ? 1 : 0), ages: [] });
  }
  return { rooms, approx: n > 0 || (g?.unknown ?? 0) > 0 };
}

/** Ocupação dos quartos de uma lista de hóspedes (com nomes). */
export function roomsOccupancy(rooms: Room[]): Occupancy[] {
  return rooms.map((r) => ({
    adults: r.guests.filter((x) => x.age == null).length,
    ages: r.guests.filter((x) => x.age != null).map((x) => x.age!).sort((a, b) => b - a),
  }));
}

export function totals(rooms: Occupancy[]) {
  const adults = rooms.reduce((a, r) => a + r.adults, 0);
  const ages = rooms.flatMap((r) => r.ages).sort((a, b) => b - a);
  return { rooms: rooms.length, adults, children: ages.length, ages };
}

/** "3 quartos · 5 adultos · 2 crianças (8 e 3 anos)" */
export function groupLabel(rooms: Occupancy[]): string | null {
  if (!rooms.length) return null;
  const t = totals(rooms);
  return [
    plural(t.rooms, "quarto", "quartos"),
    plural(t.adults, "adulto", "adultos"),
    t.children ? `${plural(t.children, "criança", "crianças")} (${agesText(t.ages)})` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function agesText(ages: number[]): string {
  return `${joinNames(ages.map(String))} ${ages.length === 1 && ages[0] === 1 ? "ano" : "anos"}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
const isoParts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
/** 2027-01-12 → 12/01/2027 */
export function dateBR(iso: string): string {
  const [y, m, d] = isoParts(iso);
  return `${pad(d)}/${pad(m)}/${y}`;
}

/**
 * Preenche os marcadores do modelo de link do hotel. Marcadores:
 * - datas: {checkin_iso} {checkout_iso} (2027-01-12), {checkin_br} {checkout_br} (12/01/2027),
 *   {checkin_ddmmyyyy} {checkout_ddmmyyyy} (12012027), {nights};
 * - grupo todo: {rooms}, {adults}, {children}, {child_ages} (8,3);
 * - por quarto (Omnibees): {adults_per_room} (2,2), {children_per_room} (1,0), {child_ages_per_room} (8,- ; idades
 *   do mesmo quarto separadas por ";", quarto sem criança "-");
 * - Foco: {foco_rooms} (2-8!2 = quarto 1 com 2 adultos e criança de 8, quarto 2 com 2 adultos);
 * - só o primeiro quarto (sites que buscam uma unidade por vez): {room1_adults}, {room1_children},
 *   {room1_child_ages} (8,5), {room1_adults_12plus}, {room1_children_0_5}, {room1_children_6_11}.
 */
export function fillTemplate(tpl: string, trip: Pick<Trip, "start_date" | "end_date">, rooms: Occupancy[]): string | null {
  if (!trip.start_date || !trip.end_date) return null;
  const r = rooms.length ? rooms : [{ adults: 2, ages: [] }];
  const t = totals(r);
  const [ci, co] = [trip.start_date, trip.end_date];
  const values: Record<string, string> = {
    checkin_iso: ci,
    checkout_iso: co,
    checkin_br: dateBR(ci),
    checkout_br: dateBR(co),
    checkin_ddmmyyyy: dateBR(ci).replace(/\//g, ""),
    checkout_ddmmyyyy: dateBR(co).replace(/\//g, ""),
    rooms: String(t.rooms),
    adults: String(t.adults),
    children: String(t.children),
    child_ages: t.ages.join(","),
    adults_per_room: r.map((x) => x.adults).join(","),
    children_per_room: r.map((x) => x.ages.length).join(","),
    child_ages_per_room: r.map((x) => (x.ages.length ? x.ages.join(";") : "-")).join(","),
    foco_rooms: r.map((x) => [String(x.adults), ...x.ages.map(String)].join("-")).join("!"),
    room1_adults: String(r[0].adults),
    room1_children: String(r[0].ages.length),
    room1_child_ages: r[0].ages.join(","),
    room1_adults_12plus: String(r[0].adults + r[0].ages.filter((a) => a >= 12).length),
    room1_children_0_5: String(r[0].ages.filter((a) => a <= 5).length),
    room1_children_6_11: String(r[0].ages.filter((a) => a >= 6 && a <= 11).length),
    nights: String(nights(ci, co) ?? ""),
  };
  let missing = false;
  const out = tpl.replace(/\{([a-z0-9_]+)\}/g, (_, k: string) => {
    if (!(k in values)) {
      missing = true;
      return "";
    }
    // Vírgula e ponto e vírgula ficam como estão: os motores leem as listas por quarto assim (ad=2,2&ag=8;5,-).
    return encodeURIComponent(values[k]).replace(/%2C/gi, ",").replace(/%3B/gi, ";");
  });
  return missing ? null : safeHref(out) ?? null;
}

/** Link "Ver disponibilidade": o sistema de reservas com datas e quartos, ou a página de reservas sem datas. */
export function availabilityUrl(b: Booking | null | undefined, trip: Trip, rooms: Occupancy[]): { url: string; dated: boolean } | null {
  if (!b) return null;
  const dated = b.template ? fillTemplate(b.template, trip, rooms) : null;
  if (dated) return { url: dated, dated: true };
  const plain = safeHref(b.url);
  return plain ? { url: plain, dated: false } : null;
}

/** Só dígitos, com DDI do Brasil quando faltar. */
export function cleanPhone(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d.length >= 12 && d.length <= 13 ? d : null;
}

/** Mensagem para pedir cotação ao hotel (WhatsApp ou e-mail). */
export function quoteRequestText(o: { trip: Trip; hotelName: string; rooms: Occupancy[]; meals?: string | null }): string {
  const { trip, rooms } = o;
  const n = nights(trip.start_date, trip.end_date);
  const when =
    trip.start_date && trip.end_date
      ? `de ${dateBR(trip.start_date)} a ${dateBR(trip.end_date)} (${plural(n ?? 0, "noite", "noites")})`
      : "(as datas ainda vamos confirmar)";
  const lines = [`Olá! Gostaria de saber se há disponibilidade e os valores no ${o.hotelName} ${when}.`];
  if (rooms.length) {
    lines.push(`Somos ${groupLabel(rooms)}:`);
    rooms.forEach((r, i) => {
      const bits = [plural(r.adults, "adulto", "adultos"), r.ages.length ? `${plural(r.ages.length, "criança", "crianças")} (${agesText(r.ages)})` : null];
      lines.push(`• Quarto ${i + 1}: ${bits.filter(Boolean).join(" e ")}`);
    });
  }
  if (o.meals) lines.push(`Regime: ${o.meals}.`);
  lines.push("Pode me mandar o valor total, o que está incluído e as condições (crianças, sinal e cancelamento)? Obrigado!");
  return lines.join("\n");
}

export function hotelWhatsappUrl(phone: string, text: string): string | null {
  const p = cleanPhone(phone);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : null;
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const fmtBRL = (n: number) => BRL.format(n);

const hasValue = (q: Quote) => q.roomNight != null || q.total != null || q.perNight != null;

/** A cotação vale para as datas atuais da viagem? */
export function quoteState(q: Quote | null | undefined, trip: Trip): "none" | "ok" | "other-dates" {
  if (!q || (!hasValue(q) && q.available !== false)) return "none";
  if (trip.start_date && trip.end_date && q.checkIn && q.checkOut && (q.checkIn !== trip.start_date || q.checkOut !== trip.end_date)) {
    return "other-dates";
  }
  return "ok";
}

/** "quarto para 2 adultos" (ou "por quarto" se a ocupação não foi dita). */
export const roomBasis = (q: Quote) => (q.basis ? `quarto para ${q.basis.replace(/^quarto( para)?\s*/i, "")}` : "por quarto");

/**
 * Rótulo do preço: sempre a DIÁRIA DE UM QUARTO, qualquer que seja o número de quartos do grupo.
 * Cotação com diária > cotação antiga (valor por noite do grupo) > faixa de preço da pesquisa/planilha.
 */
export function priceLabel(h: Hotel, trip: Trip): { main: string; sub: string | null; kind: "quote" | "estimate" | "none" } {
  const q = h.data.quote;
  const st = quoteState(q, trip);
  if (st !== "none" && q && !hasValue(q)) {
    // O hotel (ou o site dele) disse que não tem vaga nessas datas.
    return { main: "Sem vaga", sub: st === "other-dates" ? `para ${fmtDateRange(q.checkIn, q.checkOut)}` : "nas datas da viagem", kind: "quote" };
  }
  if (st !== "none" && q) {
    const other = st === "other-dates" ? `cotado para ${fmtDateRange(q.checkIn, q.checkOut)}` : null;
    if (q.roomNight != null) {
      // O que a diária inclui (refeições) fica em boardLabel, numa linha própria.
      return { main: `${fmtBRL(q.roomNight)}/diária`, sub: other ?? roomBasis(q), kind: "quote" };
    }
    // Cotação antiga, sem a diária do quarto: mostra o valor do grupo, avisando.
    const n = nights(q.checkIn ?? trip.start_date, q.checkOut ?? trip.end_date);
    const main = q.perNight != null ? `${fmtBRL(q.perNight)}/noite` : fmtBRL(q.total!);
    return { main, sub: other ?? `grupo todo${q.perNight == null && n ? `, ${plural(n, "noite", "noites")}` : ""}`, kind: "quote" };
  }
  if (h.data.priceRange) {
    return { main: h.data.priceRange.replace(/\/\s*noite/gi, "/diária"), sub: "estimativa sem data", kind: "estimate" };
  }
  return { main: "Sem cotação", sub: null, kind: "none" };
}

export type MealPlan = "all" | "full" | "half" | "breakfast" | "none";

/** Regime de refeições de um texto livre ("Pensão completa", "Café da manhã", "Café, almoço, chá e jantar"...). */
export function mealPlan(text: string | null | undefined): MealPlan | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/all.?(fun.?)?inclusive|tudo inclu/.test(t)) return "all";
  if (/pens[aã]o completa|caf[eé], almo[cç]o|almo[cç]o e jantar|jantar de .+ ao almo[cç]o/.test(t)) return "full";
  if (/meia.?pens/.test(t)) return "half";
  if (/sem caf[eé]|sem refei|s[oó] (a )?hospedagem/.test(t)) return "none";
  if (/caf[eé]/.test(t)) return "breakfast";
  return null;
}

const PLAN_TEXT: Record<MealPlan, string> = {
  all: "All inclusive",
  full: "Pensão completa incluída",
  half: "Meia pensão incluída",
  breakfast: "Só café da manhã incluído",
  none: "Sem refeições incluídas",
};

/**
 * O que a diária mostrada inclui e, quando não é pensão completa, quanto sai o mesmo quarto com
 * pensão completa: assim dá para comparar os hotéis direto na lista.
 */
export function boardLabel(h: Hotel): { plan: MealPlan; text: string; fullBoard: string | null } | null {
  const q = h.data.quote;
  const plan = mealPlan(q?.includes) ?? mealPlan(h.data.meals);
  if (!plan) return null;
  const fb = plan === "full" || plan === "all" ? null : q?.fullBoard;
  const fullBoard = fb?.roomNight != null ? `com pensão completa: ${fmtBRL(fb.roomNight)}/diária` : fb?.note ? fb.note : null;
  return { plan, text: PLAN_TEXT[plan], fullBoard };
}

/**
 * Chave para ordenar pela diária de um quarto: cotações primeiro, depois estimativas da pesquisa
 * (menor valor da faixa), e por último quem não tem preço ou está sem vaga.
 * fullBoard: compara a diária com pensão completa (a própria diária, se já inclui; senão a opção
 * de pensão completa registrada); quem não tem esse valor vem depois, pela diária comum.
 */
export function nightlySortKey(h: Hotel, trip: Trip, fullBoard = false): [number, number] {
  const q = h.data.quote;
  const st = quoteState(q, trip);
  const est = st === "none" ? h.data.priceRange?.match(/\d{1,3}(?:\.\d{3})+|\d+/) : null;
  const base: [number, number] =
    st !== "none" && q?.roomNight != null ? [0, q.roomNight] : est ? [1, Number(est[0].replace(/\./g, ""))] : [2, 0];
  if (!fullBoard) return base;
  const plan = mealPlan(q?.includes) ?? mealPlan(h.data.meals);
  if (plan === "full" || plan === "all") return base;
  if (q?.fullBoard?.roomNight != null) return [0, q.fullBoard.roomNight];
  return [base[0] + 3, base[1]];
}

/** "Tem vaga para os 9 quartos" e o tom (ok, bad, warn) da verificação de vaga para o grupo todo. */
export function groupCheckLabel(g: GroupCheck | null | undefined): { text: string; tone: "ok" | "bad" | "warn" } | null {
  if (!g || !g.rooms) return null;
  const n = plural(g.rooms, "quarto", "quartos");
  if (g.status === "yes") return { text: `Tem vaga para os ${n}`, tone: "ok" };
  if (g.status === "no") return { text: `Sem vaga para os ${n}`, tone: "bad" };
  if (g.status === "partial") return { text: `Vaga para os ${n} com ressalvas`, tone: "warn" };
  return { text: `Vaga para os ${n}: perguntar ao hotel`, tone: "warn" };
}

export const ENGINE_LABEL: Record<string, string> = {
  omnibees: "Omnibees",
  foco: "Foco",
  site: "site do hotel",
  whatsapp: "WhatsApp",
};
