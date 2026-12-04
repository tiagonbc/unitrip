import {
  BedDouble,
  Building2,
  CalendarDays,
  ChevronRight,
  Crown,
  Heart,
  LayoutGrid,
  List,
  ListChecks,
  Lock,
  LockOpen,
  Luggage,
  Mail,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plane,
  Plus,
  Settings,
  Share2,
  Star,
  Trophy,
  Umbrella,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { BallotSheet, DeadlineBanner, OutOfBallot } from "../components/Ballot";
import { HotelCard } from "../components/HotelCard";
import { type MapMarker, MapView } from "../components/MapView";
import { Avatar, AvatarStack, Empty, SafeImg, ScoreStar, Spinner, useToast } from "../components/ui";
import { OrganizerPanel } from "../components/OrganizerPanel";
import { GuestsSheet, JoinSheet, ShareSheet, VoteSheet } from "../components/Voting";
import { api } from "../lib/api";
import { fmtBRL, nightlySortKey, priceLabel } from "../lib/booking";
import {
  ballotView,
  beachText,
  coverOf,
  deadlineInfo,
  fmtDateRange,
  fmtKm,
  inBallot,
  isBeachTrip,
  joinNames,
  airport,
  nearestBeach,
  plural,
  shortPrice,
  votingOpen,
} from "../lib/format";
import { go } from "../lib/router";
import { organizerMailto, partyLabel } from "../lib/invite";
import { adminLinkPending, setAdminLinkPending } from "../lib/store";
import { computeScore, fmtDec } from "../lib/score";
import type { Hotel, TripBundle } from "../lib/types";
import type { TripState } from "../lib/useTrip";

type Tab = "hoteis" | "mapa" | "resultado";
type Sort = "ordem" | "diaria" | "pensao" | "votos" | "nota" | "praia" | "aeroporto";

const SORTS: { key: Sort; label: string; Icon: LucideIcon }[] = [
  { key: "ordem", label: "Todos", Icon: LayoutGrid },
  { key: "diaria", label: "Menor diária", Icon: Wallet },
  { key: "pensao", label: "Diária c/ pensão", Icon: Utensils },
  { key: "votos", label: "Mais votados", Icon: Heart },
  { key: "nota", label: "Melhor nota", Icon: Star },
  { key: "praia", label: "Perto da praia", Icon: Umbrella },
  { key: "aeroporto", label: "Perto do aeroporto", Icon: Plane },
];

/** Minutos de carro até o aeroporto; sem a rota, estima 1 min por km. Sem aeroporto, vai para o fim. */
function airportMinutes(h: Hotel): number {
  const a = airport(h);
  return a ? (a.driveMin ?? a.km) : Infinity;
}

export function TripScreen({ state, tab }: { state: TripState; tab: Tab }) {
  const { bundle, token } = state;
  const [joinOpen, setJoinOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [afterVote, setAfterVote] = useState(false);
  const [linkPending, setLinkPending] = useState(() => (bundle ? adminLinkPending(bundle.trip.slug) : false));
  const [voteFor, setVoteFor] = useState<Hotel | null>(null);
  const [pendingVote, setPendingVote] = useState<Hotel | null>(null);
  const [sort, setSort] = useState<Sort>("ordem");
  const [ballotOpen, setBallotOpen] = useState(false);
  const closeBallot = useCallback(() => setBallotOpen(false), []);

  if (!bundle) return null;
  // A família só recebe os hotéis da votação; o organizador recebe todos e vê os de fora à parte.
  const view = ballotView(bundle);
  const { trip, participants, votes, me } = bundle;
  const hotels = view.hotels;
  const outside = bundle.hotels.filter((h) => !inBallot(h));
  const slug = trip.slug;
  const isAdmin = !!me?.is_admin;
  const open = trip.status === "open";
  /** Aberta e dentro do prazo: dá para votar, trocar e tirar o voto. */
  const canVote = votingOpen(trip);
  const deadline = deadlineInfo(trip);
  const myVote = me ? votes.find((v) => v.participant_id === me.id) : undefined;

  const voteCount = (id: string) => votes.filter((v) => v.hotel_id === id).length;
  const maxVotes = Math.max(0, ...hotels.map((h) => voteCount(h.id)));
  const leaders = maxVotes > 0 ? hotels.filter((h) => voteCount(h.id) === maxVotes) : [];
  const leaderId = leaders.length === 1 ? leaders[0].id : null;

  const askVote = (h: Hotel) => {
    if (!token || !me) {
      setPendingVote(h);
      setJoinOpen(true);
    } else setVoteFor(h);
  };

  const sortHotels = (list: Hotel[]) => {
    const out = [...list];
    if (sort === "nota") out.sort((a, b) => (computeScore(b.data).total ?? -1) - (computeScore(a.data).total ?? -1));
    if (sort === "votos") out.sort((a, b) => voteCount(b.id) - voteCount(a.id));
    if (sort === "praia") out.sort((a, b) => (nearestBeach(a)?.km ?? Infinity) - (nearestBeach(b)?.km ?? Infinity));
    if (sort === "aeroporto") out.sort((a, b) => airportMinutes(a) - airportMinutes(b));
    if (sort === "diaria" || sort === "pensao") {
      const key = (h: Hotel) => nightlySortKey(h, trip, sort === "pensao");
      out.sort((a, b) => {
        const [ta, va] = key(a);
        const [tb, vb] = key(b);
        return ta - tb || va - vb;
      });
    }
    return out;
  };
  const sorted = sortHotels(hotels);

  // Quem já votou vem em `voted` (o voto é secreto: participant_id só chega para o organizador).
  const voters = participants.filter((p) => p.voted || votes.some((v) => v.participant_id === p.id));

  const sheets = (
    <>
      <JoinSheet
        open={joinOpen}
        onClose={() => {
          setJoinOpen(false);
          setPendingVote(null);
        }}
        slug={slug}
        tripTitle={trip.title}
        onJoined={(t) => {
          state.setToken(t);
          setJoinOpen(false);
          if (pendingVote) setVoteFor(pendingVote);
          setPendingVote(null);
          void state.changed();
        }}
      />
      {token && me && (
        <VoteSheet
          hotel={voteFor}
          bundle={bundle}
          token={token}
          onClose={() => setVoteFor(null)}
          onCleared={() => {
            setVoteFor(null);
            void state.changed();
          }}
          onDone={() => {
            setVoteFor(null);
            void state.changed();
            // Logo depois do voto: "Você é quem reserva o quarto?" (se ainda não respondeu ou falta a lista).
            if (!me.guests && me.books_room !== false) {
              setAfterVote(true);
              setPartyOpen(true);
            }
          }}
        />
      )}
      {isAdmin && token && ballotOpen && (
        <BallotSheet
          bundle={bundle}
          token={token}
          hotels={sortHotels(bundle.hotels)}
          onClose={closeBallot}
          onSaved={() => {
            setBallotOpen(false);
            void state.changed();
          }}
        />
      )}
      <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} bundle={bundle} token={token} onChanged={() => void state.changed()} />
      {token && me && (
        <GuestsSheet
          open={partyOpen}
          afterVote={afterVote}
          onClose={() => {
            setPartyOpen(false);
            setAfterVote(false);
          }}
          bundle={bundle}
          token={token}
          onDone={() => {
            setPartyOpen(false);
            setAfterVote(false);
            void state.changed();
          }}
        />
      )}
    </>
  );

  if (tab === "mapa") {
    return (
      <div className="page page-map">
        <TripHeader bundle={view} onShare={() => setShareOpen(true)} floating />
        <MapTab bundle={view} />
        <BottomNav slug={slug} tab={tab} votes={votes.length} />
        {sheets}
      </div>
    );
  }

  return (
    <div className="page trip">
      <TripHeader bundle={view} onShare={() => setShareOpen(true)}>
        {tab === "hoteis" && hotels.length > 1 && (
          <nav className="cat-tabs" aria-label="Ordenar hotéis">
            {SORTS.filter((s) => (s.key !== "praia" || isBeachTrip(hotels)) && (s.key !== "aeroporto" || hotels.some(airport))).map(({ key, label, Icon }) => (
              <button key={key} className={sort === key ? "on" : ""} aria-pressed={sort === key} onClick={() => setSort(key)}>
                <Icon size={24} strokeWidth={1.5} aria-hidden />
                {label}
              </button>
            ))}
          </nav>
        )}
      </TripHeader>

      <DeadlineBanner bundle={bundle} />

      {!me && canVote && hotels.length > 0 && (
        <div className="banner">
          <div>
            <strong>Você ainda não está na votação</strong>
            <span>Entre com nome e e-mail para votar.</span>
          </div>
          <button className="btn btn-primary" onClick={() => setJoinOpen(true)}>
            Entrar
          </button>
        </div>
      )}

      {isAdmin && token && me && linkPending && (
        <div className="banner">
          <div>
            <strong>Guarde seu link de organizador</strong>
            <span>Mande para o seu e-mail para não perder a votação.</span>
          </div>
          <a
            className="btn btn-primary"
            href={organizerMailto({ slug, token, email: me.email, title: trip.title })}
            onClick={() => {
              setAdminLinkPending(slug, false);
              setLinkPending(false);
            }}
          >
            <Mail size={16} /> Enviar
          </a>
        </div>
      )}

      {isAdmin && token && (!trip.start_date || !trip.end_date) && (
        <div className="banner">
          <div>
            <strong>Faltam as datas da viagem</strong>
            <span>Sem entrada e saída não dá para ver preço e vaga nos hotéis.</span>
          </div>
          <button className="btn btn-primary" onClick={() => go(`v/${slug}/ajustes`)}>
            <CalendarDays size={16} /> Informar
          </button>
        </div>
      )}

      {/* Depois do voto (o organizador, a qualquer hora): quem reserva quarto diz quem dorme nele. */}
      {me && token && !me.guests && me.books_room !== false && (myVote || isAdmin) && (
        <div className="banner">
          <div>
            <strong>{me.books_room ? "Falta a lista do seu quarto" : "Você é quem reserva o quarto?"}</strong>
            <span>
              {me.books_room
                ? "Nome de cada hóspede e a idade das crianças."
                : "Só quem reserva diz quem dorme nele."}
            </span>
          </div>
          <button className="btn btn-outline" onClick={() => setPartyOpen(true)}>
            <BedDouble size={16} /> {me.books_room ? "Preencher" : "Responder"}
          </button>
        </div>
      )}

      {tab === "hoteis" && (
        <section className="section hotels">
          {hotels.length === 0 && outside.length === 0 ? (
            <Empty art={<Building2 size={40} strokeWidth={1.25} />} title="Nenhum hotel ainda">
              {isAdmin ? (
                <>
                  <p>Cole o link do primeiro hotel e o UniTrip faz a pesquisa.</p>
                  <button className="btn btn-primary btn-lg" onClick={() => go(`v/${slug}/adicionar`)}>
                    <Plus size={18} /> Adicionar hotel
                  </button>
                </>
              ) : (
                <p>Quem criou a votação ainda vai adicionar as opções. Volte daqui a pouco!</p>
              )}
            </Empty>
          ) : (
            <>
              <div className="hotels-intro">
                <div>
                  <p className="overline">{!open ? "Votação encerrada" : canVote ? "Votação aberta" : "Prazo encerrado"}</p>
                  <h1 className="page-title">
                    {plural(hotels.length, "hotel", "hotéis")} {open ? "na disputa" : "na votação"}
                  </h1>
                </div>
                {isAdmin && open && (
                  <button className="btn btn-outline btn-sm" onClick={() => go(`v/${slug}/adicionar`)}>
                    <Plus size={16} /> Hotel
                  </button>
                )}
              </div>
              {hotels.length > 0 && (
                <button className="vote-progress" onClick={() => go(`v/${slug}/resultado`, { replace: true })}>
                  {voters.length > 0 && <AvatarStack people={voters} max={5} size={22} />}
                  <span>
                    {votes.length} de {participants.length} {votes.length === 1 ? "já votou" : "já votaram"}
                    {me && !myVote && canVote ? " · falta você" : ""}
                  </span>
                </button>
              )}
              {isAdmin && token && open && (
                <button className="ballot-entry" onClick={() => setBallotOpen(true)}>
                  <ListChecks size={20} strokeWidth={1.75} aria-hidden />
                  <span>
                    <strong>Montar a votação</strong>
                    <small>
                      {outside.length ? `${hotels.length} de ${bundle.hotels.length} hotéis` : plural(hotels.length, "hotel", "hotéis")}
                      {" · "}
                      {deadline ? (deadline.passed ? `prazo terminou em ${deadline.short}` : `prazo até ${deadline.day}`) : "sem prazo para votar"}
                    </small>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              )}
              <div className="hotel-list">
                {sorted.map((h) => (
                  <HotelCard key={h.id} hotel={h} bundle={view} leader={h.id === leaderId} onVote={askVote} />
                ))}
              </div>
              {isAdmin && outside.length > 0 && (
                <OutOfBallot bundle={bundle} token={token} hotels={sortHotels(outside)} onChanged={() => void state.changed()} />
              )}
            </>
          )}
        </section>
      )}

      {tab === "resultado" && (
        <ResultsTab
          state={state}
          bundle={view}
          onJoin={() => setJoinOpen(true)}
          onEditMe={() => setPartyOpen(true)}
          onShare={() => setShareOpen(true)}
        />
      )}

      {tab === "hoteis" && hotels.length > 0 && (
        <button className="float-pill" onClick={() => go(`v/${slug}/mapa`, { replace: true })}>
          <MapIcon size={16} strokeWidth={1.75} aria-hidden /> Mapa
        </button>
      )}

      <BottomNav slug={slug} tab={tab} votes={votes.length} />
      {sheets}
    </div>
  );
}

/** Cabeçalho fixo: pílula com a viagem (toque para ver quem participa e convidar) e ajustes. */
function TripHeader({
  bundle,
  onShare,
  floating,
  children,
}: {
  bundle: TripBundle;
  onShare: () => void;
  floating?: boolean;
  children?: ReactNode;
}) {
  const { trip, hotels, participants, me } = bundle;
  const dates = fmtDateRange(trip.start_date, trip.end_date)?.replace(/ \d{4}/g, "");
  const meta = [dates, plural(participants.length, "pessoa", "pessoas"), plural(hotels.length, "hotel", "hotéis")].filter(Boolean).join(" · ");
  return (
    <header className={`trip-head ${floating ? "is-floating" : ""}`}>
      <div className="trip-head-row">
        <button className="trip-pill" onClick={onShare} aria-label={`${trip.title}. Ver participantes e convidar`}>
          <MapPin size={20} strokeWidth={1.5} aria-hidden />
          <span className="trip-pill-text">
            <strong>{trip.title}</strong>
            <small>{meta}</small>
          </span>
          <span className="trip-pill-icon" aria-hidden>
            <Share2 size={16} strokeWidth={1.75} />
          </span>
        </button>
        {me?.is_admin && (
          <button className="round-btn" onClick={() => go(`v/${trip.slug}/ajustes`)} aria-label="Ajustes da votação">
            <Settings size={19} strokeWidth={1.75} />
          </button>
        )}
      </div>
      {children}
    </header>
  );
}

function BottomNav({ slug, tab, votes }: { slug: string; tab: Tab; votes: number }) {
  const items: { label: string; Icon: LucideIcon; to: string; on: boolean; count?: number }[] = [
    { label: "Hotéis", Icon: Building2, to: `v/${slug}`, on: tab === "hoteis" || tab === "mapa" },
    { label: "Resultado", Icon: Trophy, to: `v/${slug}/resultado`, on: tab === "resultado", count: votes },
    { label: "Viagens", Icon: Luggage, to: "", on: false },
  ];
  return (
    <nav className="bottom-nav" aria-label="Seções">
      {items.map(({ label, Icon, to, on, count }) => (
        <button key={label} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => go(to, to ? { replace: true } : undefined)}>
          <span className="bottom-nav-icon">
            <Icon size={22} strokeWidth={1.5} aria-hidden />
            {count ? <span className="bottom-nav-count">{count}</span> : null}
          </span>
          {label}
        </button>
      ))}
    </nav>
  );
}

function MapTab({ bundle }: { bundle: TripBundle }) {
  const { trip, hotels, votes } = bundle;
  const located = hotels.filter((h) => h.data.lat != null && h.data.lng != null);
  const [selected, setSelected] = useState<string | null>(located[0]?.id ?? null);
  const cards = useRef<HTMLDivElement>(null);

  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    hotels.forEach((h, i) => {
      if (h.data.lat == null || h.data.lng == null) return;
      const s = computeScore(h.data).total;
      const q = h.data.quote;
      const pill =
        (q?.roomNight != null ? shortBRL(q.roomNight) : shortPrice(h.data.priceRange)) ??
        (s != null ? `★ ${fmtDec(s)}` : String(i + 1));
      list.push({ id: h.id, lat: h.data.lat, lng: h.data.lng, kind: "hotel", label: h.name, pill, highlight: h.id === selected });
    });
    for (const p of trip.pois ?? []) list.push({ id: `poi:${p.name}`, lat: p.lat, lng: p.lng, kind: "trip", label: p.name });
    if (!list.length && trip.destination_lat != null && trip.destination_lng != null) {
      list.push({ id: "dest", lat: trip.destination_lat, lng: trip.destination_lng, kind: "destination", label: trip.destination ?? "Destino" });
    }
    return list;
  }, [hotels, trip, selected]);

  const pick = (id: string) => {
    setSelected(id);
    cards.current
      ?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const missing = hotels.length - located.length;
  const beachTrip = isBeachTrip(hotels);

  return (
    <div className="map-screen">
      <MapView
        markers={markers}
        height="100%"
        wheelZoom
        fitPadding={{ top: 96, bottom: 210, x: 48 }}
        onMarkerClick={(id) => !id.includes(":") && id !== "dest" && pick(id)}
      />
      <button className="float-pill map-list-pill" onClick={() => go(`v/${trip.slug}`, { replace: true })}>
        <List size={16} strokeWidth={1.75} aria-hidden /> Lista
      </button>
      {located.length > 0 ? (
        <div className="map-cards" ref={cards}>
          {located.map((h) => {
            const s = computeScore(h.data).total;
            const n = votes.filter((v) => v.hotel_id === h.id).length;
            const cover = coverOf(h);
            return (
              <button
                key={h.id}
                data-id={h.id}
                className={`map-card ${h.id === selected ? "on" : ""}`}
                onClick={() => go(`v/${trip.slug}/h/${h.id}`)}
                onFocus={() => setSelected(h.id)}
              >
                <span className="map-card-img">
                  {cover ? <SafeImg src={cover} alt="" /> : <Building2 size={26} strokeWidth={1.25} aria-hidden />}
                </span>
                <span className="map-card-text">
                  <strong>{h.name}</strong>
                  <span className="map-card-line">
                    <ScoreStar score={s} />
                    <span>{(beachTrip ? beachText(h) : null) ?? h.data.city ?? h.data.category}</span>
                  </span>
                  {priceLabel(h, bundle.trip).kind !== "none" && <span className="map-card-price">{priceLabel(h, bundle.trip).main}</span>}
                  <span className="map-card-line">{n ? plural(n, "voto", "votos") : "Nenhum voto ainda"}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="map-note">Os hotéis ainda não têm localização no mapa.</p>
      )}
      {missing > 0 && located.length > 0 && <p className="map-note map-note-top">{plural(missing, "hotel ainda sem", "hotéis ainda sem")} localização</p>}
    </div>
  );
}

function haversine(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export { haversine };

function ResultsTab({
  state,
  bundle,
  onJoin,
  onEditMe,
  onShare,
}: {
  state: TripState;
  /** Só os hotéis da votação. */
  bundle: TripBundle;
  onJoin: () => void;
  onEditMe: () => void;
  onShare: () => void;
}) {
  const toast = useToast();
  const { trip, hotels, participants, votes, me } = bundle;
  const [busy, setBusy] = useState(false);
  const isAdmin = !!me?.is_admin;
  const open = trip.status === "open";
  const canVote = votingOpen(trip);

  const ranking = hotels
    .map((h) => ({ h, votes: votes.filter((v) => v.hotel_id === h.id), score: computeScore(h.data).total }))
    .sort((a, b) => b.votes.length - a.votes.length || (b.score ?? -1) - (a.score ?? -1));
  const max = Math.max(1, ...ranking.map((r) => r.votes.length));
  const leader = ranking[0];
  const tie = ranking.length > 1 && ranking[1].votes.length === leader?.votes.length && leader.votes.length > 0;
  const winner = hotels.find((h) => h.id === trip.winner_hotel_id) ?? null;
  const pending = participants.filter((p) => !p.voted && !votes.some((v) => v.participant_id === p.id));
  const pct = participants.length ? Math.round((votes.length / participants.length) * 100) : 0;

  const setStatus = async (status: "open" | "closed") => {
    if (!state.token) return;
    const winnerId = status === "closed" ? (leader?.h.id ?? null) : null;
    if (status === "closed") {
      const msg = tie
        ? `Há empate em votos. O desempate será pela nota UniTrip: ${leader.h.name}. Encerrar a votação?`
        : `Encerrar a votação com ${leader?.h.name ?? "nenhum hotel"} como escolhido?`;
      if (!window.confirm(msg)) return;
    }
    setBusy(true);
    try {
      await api.setStatus(state.token, status, winnerId);
      toast(status === "closed" ? "Votação encerrada 🎉" : "Votação reaberta");
      await state.changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const head = (
    <div className="results-head">
      <h1 className="page-title page-title-lg">Resultado</h1>
      <span className={`status-pill ${canVote ? "is-open" : ""}`}>
        <span className="status-dot" aria-hidden />
        {!open ? "Votação encerrada" : canVote ? "Votação aberta" : "Prazo encerrado"}
      </span>
    </div>
  );

  if (!hotels.length) {
    return (
      <section className="section results">
        {head}
        <Empty art={<Trophy size={40} strokeWidth={1.25} />} title="Sem hotéis para votar ainda" />
      </section>
    );
  }

  return (
    <section className="section results">
      {head}

      {winner && (
        <div className="winner">
          <div className="confetti" aria-hidden>
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}
          </div>
          {coverOf(winner) && <SafeImg src={coverOf(winner)!} alt="" className="winner-img" />}
          <div className="winner-text">
            <span>
              <Trophy size={15} /> Hotel escolhido
            </span>
            <strong>{winner.name}</strong>
            <button className="btn btn-light" onClick={() => go(`v/${trip.slug}/h/${winner.id}`)}>
              Ver detalhes
            </button>
          </div>
        </div>
      )}

      <div className="progress-card">
        <div className="progress-top">
          <strong>
            {votes.length} de {participants.length} votaram
          </strong>
          <span className="muted">{pct}%</span>
        </div>
        <div className="progress-bar">
          <span style={{ width: `${pct}%` }} />
        </div>
        {pending.length > 0 && (
          <div className="progress-pending">
            <AvatarStack people={pending} max={4} size={24} />
            <span>Faltam {joinNames(pending.map((p) => (p.id === me?.id ? "você" : p.name.split(" ")[0])))}</span>
          </div>
        )}
        {pending.length > 0 && canVote && me && (
          <button className="text-btn" onClick={onShare}>
            Convidar quem falta
          </button>
        )}
        {!me && canVote && (
          <button className="btn btn-primary btn-block" onClick={onJoin}>
            Entrar e votar
          </button>
        )}
      </div>

      <h2 className="section-title">Ranking</h2>
      <ol className="ranking">
        {ranking.map((r, i) => {
          const lead = i === 0 && r.votes.length > 0 && !tie;
          return (
            <li key={r.h.id} className={lead ? "lead" : ""}>
              <button onClick={() => go(`v/${trip.slug}/h/${r.h.id}`)}>
                <span className="rank-pos">{lead ? <Crown size={18} strokeWidth={1.75} aria-label="1º lugar" /> : i + 1}</span>
                {coverOf(r.h) ? (
                  <SafeImg src={coverOf(r.h)!} alt="" className="rank-thumb" />
                ) : (
                  <span className="rank-thumb">
                    <Building2 size={22} strokeWidth={1.25} aria-hidden />
                  </span>
                )}
                <span className="rank-main">
                  <strong>{r.h.name}</strong>
                  <span className="rank-bar">
                    <span style={{ width: `${(r.votes.length / max) * 100}%` }} />
                  </span>
                  <small>
                    {plural(r.votes.length, "voto", "votos")}
                    {r.score != null && ` · nota ${fmtDec(r.score)}`}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {isAdmin && state.token && <OrganizerPanel bundle={bundle} token={state.token} onChanged={() => void state.changed()} />}

      <h2 className="section-title">{isAdmin ? "Quem votou em quê" : "Quem já votou"}</h2>
      {!isAdmin && <p className="muted small">O voto é secreto: só quem organiza vê em quem cada pessoa votou.</p>}
      <ul className="who">
        {participants.map((p) => {
          const v = votes.find((x) => x.participant_id === p.id);
          const h = v ? hotels.find((x) => x.id === v.hotel_id) : null;
          // Quartos só de quem reserva; o voto é de cada pessoa.
          const rooms = p.books_room === false ? null : partyLabel(p);
          const party = rooms ? `reserva ${rooms}` : null;
          return (
            <li key={p.id}>
              <Avatar id={p.id} name={p.name} size={36} />
              <div>
                <strong>
                  {p.name}
                  {p.id === me?.id && <em> (você)</em>}
                  {p.is_admin && <span className="tag">organiza</span>}
                </strong>
                {isAdmin && p.email && <span className="muted small who-email">{p.email}</span>}
                {party && <span className="who-party">{party}</span>}
                {h ? (
                  <span className="who-vote">
                    <Heart size={12} fill="currentColor" strokeWidth={0} aria-hidden /> {h.name}
                  </span>
                ) : p.voted ? (
                  <span className="who-vote">
                    <Heart size={12} fill="currentColor" strokeWidth={0} aria-hidden /> Já votou
                  </span>
                ) : (
                  <span className="muted">Ainda não votou</span>
                )}
                {v?.comment && <q>{v.comment}</q>}
              </div>
              {p.id === me?.id && state.token && (
                <button className="icon-btn" aria-label="Editar meus dados" onClick={onEditMe}>
                  <Pencil size={16} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <Compare bundle={bundle} />

      {isAdmin && (
        <div className="admin-box">
          {open ? (
            <button className="btn btn-primary btn-block btn-lg" disabled={busy || votes.length === 0} onClick={() => setStatus("closed")}>
              {busy ? <Spinner /> : <Lock size={18} />} Encerrar votação e escolher o hotel
            </button>
          ) : (
            <button className="btn btn-outline btn-block" disabled={busy} onClick={() => setStatus("open")}>
              {busy ? <Spinner /> : <LockOpen size={18} />} Reabrir votação
            </button>
          )}
          <p className="muted small center">
            {open && votes.length === 0 ? "Espere pelo menos um voto para encerrar." : "Em caso de empate, vence a maior nota UniTrip."}
          </p>
        </div>
      )}
    </section>
  );
}

function Compare({ bundle }: { bundle: TripBundle }) {
  const { hotels, trip } = bundle;
  if (hotels.length < 2) return null;
  const rows: { label: string; get: (h: Hotel) => string }[] = [
    { label: "Nota UniTrip", get: (h) => { const s = computeScore(h.data).total; return s == null ? "–" : fmtDec(s); } },
    { label: "Hóspedes", get: (h) => (h.data.rating ? `${fmtDec(h.data.rating.value)}/${h.data.rating.scale}` : "–") },
    { label: "Estrelas", get: (h) => (h.data.stars ? "★".repeat(Math.round(h.data.stars)) : "–") },
    ...(isBeachTrip(hotels) ? [{ label: "Praia", get: (h: Hotel) => { const b = nearestBeach(h); return b ? fmtKm(b.km) : "–"; } }] : []),
    {
      label: "Aeroporto",
      get: (h) => { const a = h.data.nearby?.find((n) => n.kind === "airport"); return a ? (a.driveMin ? `${a.driveMin} min` : fmtKm(a.km)) : "–"; },
    },
    ...(trip.pois ?? []).slice(0, 4).map((p) => ({
      label: p.name,
      get: (h: Hotel) => {
        if (h.data.lat == null || h.data.lng == null) return "–";
        const n = h.data.nearby?.find((x) => x.kind === "trip" && x.name === p.name);
        return n?.driveMin ? `${fmtKm(n.km)} · ${n.driveMin}′` : fmtKm(haversine(h.data.lat, h.data.lng, p.lat, p.lng));
      },
    })),
    { label: "Alimentação", get: (h) => h.data.meals ?? "–" },
    {
      label: "Preço",
      get: (h) => {
        const p = priceLabel(h, trip);
        return p.kind === "none" ? "Sem cotação" : p.sub ? `${p.main} (${p.sub})` : p.main;
      },
    },
    { label: "Votos", get: (h) => String(bundle.votes.filter((v) => v.hotel_id === h.id).length) },
  ];
  return (
    <>
      <h2 className="section-title">Comparar lado a lado</h2>
      <div className="compare-wrap">
        <table className="compare">
          <thead>
            <tr>
              <th />
              {hotels.map((h) => (
                <th key={h.id}>{h.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th>{r.label}</th>
                {hotels.map((h) => <td key={h.id}>{r.get(h)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** R$ 4.380 → "R$ 4,4 mil" no pino do mapa (curto). */
function shortBRL(n: number): string {
  return n >= 10_000 ? `R$ ${Math.round(n / 1000)} mil` : n >= 1000 ? `R$ ${(n / 1000).toFixed(1).replace(".", ",")} mil` : fmtBRL(n);
}
