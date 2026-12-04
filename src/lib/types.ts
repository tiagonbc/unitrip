import type { HotelData, Poi } from "../../supabase/functions/unitrip-research/research.ts";

export type {
  Booking,
  BookingEngine,
  CategoryKey,
  FullBoard,
  GroupCheck,
  HotelData,
  Nearby,
  NearbyKind,
  Photo,
  Poi,
  Quote,
  QuoteSource,
} from "../../supabase/functions/unitrip-research/research.ts";

/** Um hóspede: age null = adulto; 0 a 17 = criança. */
export type Guest = { name: string; age: number | null };
/** Um quarto e quem dorme nele. */
export type Room = { guests: Guest[] };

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
  /** Último dia para votar (AAAA-MM-DD, horário de Brasília); null = sem prazo. */
  vote_deadline?: string | null;
  /** Dá para votar agora: aberta e dentro do prazo (calculado no banco). */
  voting_open?: boolean;
  /** Hoje no horário de Brasília, segundo o banco (AAAA-MM-DD). */
  today?: string;
};

export type Hotel = {
  id: string;
  url: string;
  name: string;
  data: HotelData;
  /** Está na votação? Os que estão fora só chegam para o organizador. */
  in_ballot?: boolean;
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
  /** Reserva quarto? true: manda a lista de hóspedes; false: vai no quarto de outra pessoa; null: não respondeu. */
  books_room?: boolean | null;
  /** Já mandou a lista de hóspedes (todo mundo vê). */
  has_guests: boolean;
  /** Nomes por quarto: só para o organizador e para a própria pessoa. */
  guests: Room[] | null;
  /** Já votou (todo mundo vê; em quem, só o organizador). */
  voted?: boolean;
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
  /** Voto secreto: null para quem não organiza, menos no próprio voto. */
  participant_id: string | null;
  hotel_id: string;
  comment: string | null;
  updated_at: string;
};

export type Me = {
  id: string;
  name: string;
  email: string;
  is_admin: boolean;
  rooms: number | null;
  people: number | null;
  guests: Room[] | null;
  /** Reserva quarto? (veja Participant.books_room) */
  books_room?: boolean | null;
};

/** Resumo do grupo da viagem, sem nomes (todo mundo recebe). */
export type TripGroup = {
  /** Quartos das listas de hóspedes: adultos e idades das crianças. */
  rooms: { adults: number; ages: number[] }[];
  /** Quartos e pessoas de quem só deu números (sem lista). */
  counted_rooms: number;
  counted_people: number;
  /** Participantes que ainda não disseram nada. */
  unknown: number;
};

export type TripBundle = {
  trip: Trip;
  group: TripGroup;
  hotels: Hotel[];
  participants: Participant[];
  votes: Vote[];
  /** Vazio para quem não é organizador. */
  invites: Invite[];
  me: Me | null;
};
