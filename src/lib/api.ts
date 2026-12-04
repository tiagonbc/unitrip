import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type { HotelData, Poi, Quote, Room, TripBundle } from "./types";

const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function friendly(message: string): string {
  const m = message.replace(/^unitrip:\s*/i, "");
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Sem conexão. Confira a internet e tente de novo.";
  return m.charAt(0).toUpperCase() + m.slice(1);
}

/** Erro de uma função do banco, com o código SQLSTATE (ex.: UTADM). */
export class ApiError extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

/** O e-mail digitado em "Entrar na votação" é do organizador: ele precisa do link de organizador. */
export const isOrganizerEmail = (e: unknown) => e instanceof ApiError && e.code === "UTADM";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ApiError(friendly(error.message), error.code ?? null);
  return data as T;
}

/** Quantos quartos e quantas pessoas o participante leva (null = não informado). */
export type Party = { rooms: number | null; people: number | null };

export class EmailNotConfigured extends Error {
  constructor() {
    super("O envio automático de e-mail ainda não foi configurado.");
  }
}

export type TripInput = {
  title: string;
  destination: string | null;
  destinationLat: number | null;
  destinationLng: number | null;
  start: string | null;
  end: string | null;
  notes: string | null;
  pois: Poi[];
};

export const api = {
  getTrip: async (slug: string, token: string | null) => {
    const b = await rpc<TripBundle | null>("unitrip_get_trip", { p_slug: slug, p_token: token });
    if (b) {
      b.invites = b.invites ?? [];
      b.group = b.group ?? { rooms: [], counted_rooms: 0, counted_people: 0, unknown: 0 };
    }
    return b;
  },

  createTrip: (t: TripInput, name: string, email: string, party: Party = { rooms: null, people: null }) =>
    rpc<{ slug: string; token: string; participant_id: string }>("unitrip_create_trip", {
      p_title: t.title,
      p_destination: t.destination,
      p_destination_lat: t.destinationLat,
      p_destination_lng: t.destinationLng,
      p_start: t.start || null,
      p_end: t.end || null,
      p_notes: t.notes,
      p_pois: t.pois,
      p_name: name,
      p_email: email,
      p_rooms: party.rooms,
      p_people: party.people,
    }),

  updateTrip: (token: string, t: TripInput) =>
    rpc("unitrip_update_trip", {
      p_token: token,
      p_title: t.title,
      p_destination: t.destination,
      p_destination_lat: t.destinationLat,
      p_destination_lng: t.destinationLng,
      p_start: t.start || null,
      p_end: t.end || null,
      p_notes: t.notes,
      p_pois: t.pois,
    }),

  join: (slug: string, name: string, email: string, party: Party) =>
    rpc<{ token: string; participant_id: string }>("unitrip_join", {
      p_slug: slug,
      p_name: name,
      p_email: email,
      p_rooms: party.rooms,
      p_people: party.people,
    }),

  /** Lista de hóspedes por quarto; o banco recalcula quartos e pessoas. */
  setGuests: (token: string, rooms: Room[]) =>
    rpc<{ ok: true; rooms: number; people: number }>("unitrip_set_guests", { p_token: token, p_rooms: rooms }),

  /** "Você é quem reserva o quarto?" Não: apaga a lista e os totais dessa pessoa. */
  setBooksRoom: (token: string, books: boolean) =>
    rpc<{ ok: true; books_room: boolean }>("unitrip_set_books_room", { p_token: token, p_books: books }),

  updateMe: (token: string, name: string, party: Party) =>
    rpc("unitrip_update_me", { p_token: token, p_name: name, p_rooms: party.rooms, p_people: party.people }),

  addInvites: (token: string, emails: string[]) =>
    rpc<{ ids: string[]; invalid: string[] }>("unitrip_add_invites", { p_token: token, p_emails: emails }),

  removeInvite: (token: string, id: string) => rpc("unitrip_remove_invite", { p_token: token, p_invite_id: id }),

  /**
   * Manda e-mail pelo servidor (Gmail). Se o envio ainda não foi configurado,
   * lança EmailNotConfigured e a tela oferece o app de e-mail do celular.
   */
  async email(
    body:
      | { slug: string; token: string; kind: "organizer_link" }
      | { slug: string; token: string; kind: "invites"; invite_ids: string[]; message?: string }
      | { slug: string; email: string; kind: "organizer_recover" },
  ) {
    let res: Response;
    try {
      res = await fetch(`${URL}/functions/v1/unitrip-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new Error(friendly(e instanceof Error ? e.message : String(e)));
    }
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; sent?: number; error?: string; configured?: boolean };
    if (json.configured === false) throw new EmailNotConfigured();
    if (!res.ok || !json.ok) throw new Error(json.error ?? `O e-mail não foi enviado (erro ${res.status}).`);
    return { sent: json.sent ?? 0 };
  },

  vote: (token: string, hotelId: string, comment: string | null) =>
    rpc("unitrip_vote", { p_token: token, p_hotel_id: hotelId, p_comment: comment }),

  clearVote: (token: string) => rpc("unitrip_clear_vote", { p_token: token }),

  addHotel: (token: string, url: string, name: string, data: HotelData) =>
    rpc<{ id: string }>("unitrip_add_hotel", { p_token: token, p_url: url, p_name: name, p_data: data }),

  updateHotel: (token: string, id: string, name: string, data: HotelData) =>
    rpc("unitrip_update_hotel", { p_token: token, p_hotel_id: id, p_name: name, p_data: data }),

  deleteHotel: (token: string, id: string) => rpc("unitrip_delete_hotel", { p_token: token, p_hotel_id: id }),

  /** O organizador escolhe os hotéis da votação; votos em hotéis que saem são apagados. */
  setBallot: (token: string, hotelIds: string[]) =>
    rpc<{ ok: true; removed_votes: number }>("unitrip_set_ballot", { p_token: token, p_hotel_ids: hotelIds }),

  /** Último dia para votar (AAAA-MM-DD) ou null para tirar o prazo. */
  setDeadline: (token: string, deadline: string | null) => rpc("unitrip_set_deadline", { p_token: token, p_deadline: deadline }),

  setStatus: (token: string, status: "open" | "closed", winner: string | null) =>
    rpc("unitrip_set_status", { p_token: token, p_status: status, p_winner: winner }),

  removeParticipant: (token: string, participantId: string) =>
    rpc("unitrip_remove_participant", { p_token: token, p_participant_id: participantId }),

  /** A IA lê a resposta do hotel (texto colado pelo organizador) e devolve a cotação para conferir. */
  async readQuote(body: { slug: string; token: string; text: string; checkIn: string | null; checkOut: string | null }): Promise<Partial<Quote>> {
    let res: Response;
    try {
      res = await fetch(`${URL}/functions/v1/unitrip-research`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
        body: JSON.stringify({ ...body, mode: "quote" }),
      });
    } catch (e) {
      throw new Error(friendly(e instanceof Error ? e.message : String(e)));
    }
    const json = (await res.json().catch(() => ({}))) as { quote?: Partial<Quote>; error?: string };
    if (!res.ok || !json.quote) throw new Error(json.error ?? `Não deu para ler a cotação (erro ${res.status}).`);
    return json.quote;
  },

  /** Pesquisa o hotel no servidor (página + IA + localização). */
  async research(body: {
    slug: string;
    token: string;
    url: string;
    name?: string;
    coords?: { lat: number; lng: number };
  }): Promise<HotelData> {
    let res: Response;
    try {
      res = await fetch(`${URL}/functions/v1/unitrip-research`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new Error(friendly(e instanceof Error ? e.message : String(e)));
    }
    const json = (await res.json().catch(() => ({}))) as { data?: HotelData; error?: string };
    if (!res.ok || !json.data) throw new Error(json.error ?? `A pesquisa falhou (erro ${res.status}).`);
    return json.data;
  },
};

/** Canal em tempo real: avisa os outros celulares quando algo muda na votação. */
export function tripChannel(slug: string, onChange: () => void): { notify: () => void; close: () => void } {
  let ch: RealtimeChannel | null = null;
  try {
    ch = supabase.channel(`unitrip-${slug}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "changed" }, () => onChange()).subscribe();
  } catch {
    ch = null;
  }
  return {
    notify: () => {
      void ch?.send({ type: "broadcast", event: "changed", payload: { at: Date.now() } });
    },
    close: () => {
      if (ch) void supabase.removeChannel(ch);
    },
  };
}
