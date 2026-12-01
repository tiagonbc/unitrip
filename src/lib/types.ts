import type { HotelData, Poi } from "../../supabase/functions/unitrip-research/research.ts";

export type { CategoryKey, HotelData, Nearby, NearbyKind, Photo, Poi } from "../../supabase/functions/unitrip-research/research.ts";

export type Trip = {
  id: string;
  slug: string;
  title: string;
  destination: string | null;
  destination_lat: number | null;
  destination_lng: number | null;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
  pois: Poi[];
  status: "open" | "closed";
  winner_hotel_id: string | null;
  created_at: string;
};

export type Hotel = {
  id: string;
  url: string;
  name: string;
  data: HotelData;
  created_at: string;
  updated_at: string;
};

export type Participant = {
  id: string;
  name: string;
  is_admin: boolean;
  created_at: string;
  email: string | null;
  rooms: number | null;
  people: number | null;
};

/** Convidado por e-mail (só o organizador recebe esta lista). */
export type Invite = {
  id: string;
  email: string;
  created_at: string;
  last_sent_at: string | null;
  send_count: number;
  participant_id: string | null;
};

export type Vote = {
  participant_id: string;
  hotel_id: string;
  comment: string | null;
  updated_at: string;
};

export type Me = { id: string; name: string; email: string; is_admin: boolean; rooms: number | null; people: number | null };

export type TripBundle = {
  trip: Trip;
  hotels: Hotel[];
  participants: Participant[];
  votes: Vote[];
  /** Vazio para quem não é organizador. */
  invites: Invite[];
  me: Me | null;
};
