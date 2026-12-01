import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type { HotelData, Poi, TripBundle } from "./types";

const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function friendly(message: string): string {
  const m = message.replace(/^unitrip:\s*/i, "");
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Sem conexão. Confira a internet e tente de novo.";
  return m.charAt(0).toUpperCase() + m.slice(1);
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(friendly(error.message));
  return data as T;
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
  getTrip: (slug: string, token: string | null) =>
    rpc<TripBundle | null>("unitrip_get_trip", { p_slug: slug, p_token: token }),

  createTrip: (t: TripInput, name: string, email: string) =>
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

  join: (slug: string, name: string, email: string) =>
    rpc<{ token: string; participant_id: string }>("unitrip_join", { p_slug: slug, p_name: name, p_email: email }),

  vote: (token: string, hotelId: string, comment: string | null) =>
    rpc("unitrip_vote", { p_token: token, p_hotel_id: hotelId, p_comment: comment }),

  clearVote: (token: string) => rpc("unitrip_clear_vote", { p_token: token }),

  addHotel: (token: string, url: string, name: string, data: HotelData) =>
    rpc<{ id: string }>("unitrip_add_hotel", { p_token: token, p_url: url, p_name: name, p_data: data }),

  updateHotel: (token: string, id: string, name: string, data: HotelData) =>
    rpc("unitrip_update_hotel", { p_token: token, p_hotel_id: id, p_name: name, p_data: data }),

  deleteHotel: (token: string, id: string) => rpc("unitrip_delete_hotel", { p_token: token, p_hotel_id: id }),

  setStatus: (token: string, status: "open" | "closed", winner: string | null) =>
    rpc("unitrip_set_status", { p_token: token, p_status: status, p_winner: winner }),

  removeParticipant: (token: string, participantId: string) =>
    rpc("unitrip_remove_participant", { p_token: token, p_participant_id: participantId }),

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
