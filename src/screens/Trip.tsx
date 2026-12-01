import { BedDouble, CalendarDays, Mail, Crown, Heart, Lock, LockOpen, Map as MapIcon, MapPin, Pencil, Plus, Settings, Share2, Trophy, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { HotelCard } from "../components/HotelCard";
import { type MapMarker, MapView } from "../components/MapView";
import { Avatar, AvatarStack, Empty, SafeImg, ScoreRing, Spinner, TopBar, useToast } from "../components/ui";
import { OrganizerPanel } from "../components/OrganizerPanel";
import { JoinSheet, PartySheet, ShareSheet, VoteSheet } from "../components/Voting";
import { api } from "../lib/api";
import { coverOf, fmtDateRange, fmtDistance, fmtKm, nearestBeach, nights, plural } from "../lib/format";
import { go } from "../lib/router";
import { organizerMailto, partyLabel } from "../lib/invite";
import { adminLinkPending, setAdminLinkPending } from "../lib/store";
import { computeScore, fmtDec } from "../lib/score";
import type { Hotel, TripBundle } from "../lib/types";
import type { TripState } from "../lib/useTrip";

type Tab = "hoteis" | "mapa" | "resultado";

export function TripScreen({ state, tab }: { state: TripState; tab: Tab }) {
  const { bundle, token } = state;
  const [joinOpen, setJoinOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [linkPending, setLinkPending] = useState(() => (bundle ? adminLinkPending(bundle.trip.slug) : false));
  const [voteFor, setVoteFor] = useState<Hotel | null>(null);
  const [pendingVote, setPendingVote] = useState<Hotel | null>(null);
  const [sort, setSort] = useState<"ordem" | "nota" | "votos">("ordem");

  if (!bundle) return null;
  const { trip, hotels, participants, votes, me } = bundle;
  const slug = trip.slug;
  const isAdmin = !!me?.is_admin;
  const dates = fmtDateRange(trip.start_date, trip.end_date);
  const n = nights(trip.start_date, trip.end_date);
  const cover = hotels.map(coverOf).find(Boolean);

  const askVote = (h: Hotel) => {
    if (!token || !me) {
      setPendingVote(h);
      setJoinOpen(true);
    } else setVoteFor(h);
  };

  const sorted = [...hotels].map((h, i) => ({ h, i }));
  if (sort === "nota") sorted.sort((a, b) => (computeScore(b.h.data).total ?? -1) - (computeScore(a.h.data).total ?? -1));
  if (sort === "votos") {
    const c = (id: string) => votes.filter((v) => v.hotel_id === id).length;
    sorted.sort((a, b) => c(b.h.id) - c(a.h.id));
  }

  return (
    <div className="page trip">
      <div className="trip-hero">
        {cover ? <SafeImg src={cover} alt="" className="trip-hero-img" eager /> : <div className="trip-hero-img trip-hero-fallback" />}
        <div className="trip-hero-shade" />
        <TopBar
          transparent
          onBack={() => go("")}
          right={
            <>
              <button className="icon-btn on-photo" onClick={() => setShareOpen(true)} aria-label="Convidar">
                <Share2 size={19} />
              </button>
              {isAdmin && (
                <button className="icon-btn on-photo" onClick={() => go(`v/${slug}/ajustes`)} aria-label="Ajustes da votação">
                  <Settings size={19} />
                </button>
              )}
            </>
          }
        />
        <div className="trip-hero-text">
          <span className={`status ${trip.status === "open" ? "status-open" : "status-closed"}`}>
            {trip.status === "open" ? <><LockOpen size={12} /> Votação aberta</> : <><Lock size={12} /> Votação encerrada</>}
          </span>
          <h1>{trip.title}</h1>
          <div className="trip-facts">
            {trip.destination && (
              <span>
                <MapPin size={14} /> {trip.destination}
              </span>
            )}
            {dates && (
              <span>
                <CalendarDays size={14} /> {dates}
                {n ? ` · ${plural(n, "noite", "noites")}` : ""}
              </span>
            )}
          </div>
          <button className="trip-people" onClick={() => setShareOpen(true)}>
            <AvatarStack people={participants} max={6} size={28} />
            <span>
              {plural(participants.length, "participante", "participantes")} · {plural(votes.length, "voto", "votos")}
            </span>
          </button>
        </div>
      </div>

      <nav className="tabs" role="tablist">
        {([
          ["hoteis", "Hotéis", hotels.length],
          ["mapa", "Mapa", null],
          ["resultado", "Resultado", votes.length || null],
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "on" : ""}
            onClick={() => go(`v/${slug}${key === "hoteis" ? "" : `/${key}`}`, { replace: true })}
          >
            {label}
            {count ? <span className="tab-count">{count}</span> : null}
          </button>
        ))}
      </nav>

      {!me && trip.status === "open" && hotels.length > 0 && (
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
        <div className="banner banner-soft">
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

      {me && token && (!me.rooms || !me.people) && (
        <div className="banner banner-soft">
          <div>
            <strong>Quantos quartos e pessoas?</strong>
            <span>Ajuda quem organiza a fechar a reserva.</span>
          </div>
          <button className="btn btn-ghost" onClick={() => setPartyOpen(true)}>
            <BedDouble size={16} /> Informar
          </button>
        </div>
      )}

      {tab === "hoteis" && (
        <section className="section">
          {hotels.length === 0 ? (
            <Empty art="🏨" title="Nenhum hotel ainda">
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
              {hotels.length > 1 && (
                <div className="sortbar">
                  <span>Ordenar</span>
                  {(["ordem", "nota", "votos"] as const).map((s) => (
                    <button key={s} className={sort === s ? "on" : ""} onClick={() => setSort(s)}>
                      {s === "ordem" ? "Adicionados" : s === "nota" ? "Nota" : "Votos"}
                    </button>
                  ))}
                </div>
              )}
              <div className="hotel-list">
                {sorted.map(({ h, i }) => (
                  <HotelCard key={h.id} hotel={h} index={i} bundle={bundle} onVote={askVote} />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tab === "mapa" && <MapTab bundle={bundle} />}
      {tab === "resultado" && <ResultsTab state={state} onJoin={() => setJoinOpen(true)} onEditMe={() => setPartyOpen(true)} />}

      {isAdmin && tab === "hoteis" && hotels.length > 0 && trip.status === "open" && (
        <button className="fab" onClick={() => go(`v/${slug}/adicionar`)} aria-label="Adicionar hotel">
          <Plus size={24} />
        </button>
      )}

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
          onDone={() => {
            setVoteFor(null);
            void state.changed();
          }}
        />
      )}
      <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} bundle={bundle} token={token} onChanged={() => void state.changed()} />
      {token && me && (
        <PartySheet
          open={partyOpen}
          onClose={() => setPartyOpen(false)}
          bundle={bundle}
          token={token}
          onDone={() => {
            setPartyOpen(false);
            void state.changed();
          }}
        />
      )}
    </div>
  );
}

function MapTab({ bundle }: { bundle: TripBundle }) {
  const { trip, hotels } = bundle;
  const [selected, setSelected] = useState<string | null>(hotels[0]?.id ?? null);
  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    hotels.forEach((h, i) => {
      if (h.data.lat != null && h.data.lng != null) {
        list.push({ id: h.id, lat: h.data.lat, lng: h.data.lng, kind: "hotel", label: h.name, badge: String(i + 1), highlight: h.id === selected });
      }
    });
    for (const p of trip.pois ?? []) list.push({ id: `poi:${p.name}`, lat: p.lat, lng: p.lng, kind: "trip", label: p.name });
    if (!list.length && trip.destination_lat != null && trip.destination_lng != null) {
      list.push({ id: "dest", lat: trip.destination_lat, lng: trip.destination_lng, kind: "destination", label: trip.destination ?? "Destino" });
    }
    return list;
  }, [hotels, trip, selected]);

  const h = hotels.find((x) => x.id === selected);
  const idx = hotels.findIndex((x) => x.id === selected);
  const beach = h ? nearestBeach(h) : null;

  return (
    <section className="section">
      <MapView markers={markers} height={360} onMarkerClick={(id) => !id.includes(":") && id !== "dest" && setSelected(id)} />
      <p className="map-legend">
        <span className="pin-mini pin-hotel">1</span> hotéis · <span>⭐</span> lugares importantes da viagem
      </p>
      {h && (
        <button className="map-card" onClick={() => go(`v/${trip.slug}/h/${h.id}`)}>
          {coverOf(h) ? <SafeImg src={coverOf(h)!} alt="" className="map-card-img" /> : <span className="map-card-img">🏨</span>}
          <span className="map-card-text">
            <strong>
              {idx + 1}. {h.name}
            </strong>
            {beach && <small>🏖️ {beach.name}: {fmtDistance(beach)}</small>}
            {(trip.pois ?? []).slice(0, 3).map((p) => {
              const near = h.data.nearby?.find((n) => n.kind === "trip" && n.name === p.name);
              const km = near?.km ?? (h.data.lat != null ? haversine(h.data.lat, h.data.lng!, p.lat, p.lng) : null);
              return km != null ? (
                <small key={p.name}>
                  ⭐ {p.name}: {fmtKm(km)}
                  {near?.driveMin ? ` · ${near.driveMin} min de carro` : ""}
                </small>
              ) : null;
            })}
          </span>
          <ScoreRing score={computeScore(h.data).total} size={44} />
        </button>
      )}
      {hotels.some((x) => x.data.lat == null) && <p className="muted small">Alguns hotéis ainda não têm localização no mapa.</p>}
    </section>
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

function ResultsTab({ state, onJoin, onEditMe }: { state: TripState; onJoin: () => void; onEditMe: () => void }) {
  const toast = useToast();
  const bundle = state.bundle!;
  const { trip, hotels, participants, votes, me } = bundle;
  const [busy, setBusy] = useState(false);
  const isAdmin = !!me?.is_admin;

  const ranking = hotels
    .map((h) => ({ h, votes: votes.filter((v) => v.hotel_id === h.id), score: computeScore(h.data).total }))
    .sort((a, b) => b.votes.length - a.votes.length || (b.score ?? -1) - (a.score ?? -1));
  const max = Math.max(1, ...ranking.map((r) => r.votes.length));
  const leader = ranking[0];
  const tie = ranking.length > 1 && ranking[1].votes.length === leader?.votes.length && leader.votes.length > 0;
  const winner = hotels.find((h) => h.id === trip.winner_hotel_id) ?? null;
  const pending = participants.filter((p) => !votes.some((v) => v.participant_id === p.id));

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

  if (!hotels.length) {
    return (
      <section className="section">
        <Empty art="🗳️" title="Sem hotéis para votar ainda" />
      </section>
    );
  }

  return (
    <section className="section results">
      {winner && (
        <div className="winner">
          <div className="confetti" aria-hidden>
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}
          </div>
          {coverOf(winner) && <SafeImg src={coverOf(winner)!} alt="" className="winner-img" />}
          <div className="winner-text">
            <span>
              <Trophy size={16} /> Hotel escolhido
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
          <Users size={18} />
          <strong>
            {votes.length} de {participants.length} votaram
          </strong>
        </div>
        <div className="progress-bar">
          <span style={{ width: `${participants.length ? (votes.length / participants.length) * 100 : 0}%` }} />
        </div>
        {pending.length > 0 && <p className="muted small">Faltam: {pending.map((p) => p.name.split(" ")[0]).join(", ")}</p>}
        {!me && trip.status === "open" && (
          <button className="btn btn-primary btn-block" onClick={onJoin}>
            Entrar e votar
          </button>
        )}
      </div>

      <h2 className="section-title">Ranking</h2>
      <ol className="ranking">
        {ranking.map((r, i) => (
          <li key={r.h.id} className={i === 0 && r.votes.length > 0 ? "lead" : ""}>
            <button onClick={() => go(`v/${trip.slug}/h/${r.h.id}`)}>
              <span className="rank-pos">{i === 0 && r.votes.length > 0 ? <Crown size={16} /> : i + 1}</span>
              {coverOf(r.h) ? <SafeImg src={coverOf(r.h)!} alt="" className="rank-thumb" /> : <span className="rank-thumb">🏨</span>}
              <span className="rank-main">
                <strong>{r.h.name}</strong>
                <span className="rank-bar">
                  <span style={{ width: `${(r.votes.length / max) * 100}%` }} />
                </span>
                <small>
                  <Heart size={11} fill="currentColor" /> {plural(r.votes.length, "voto", "votos")}
                  {r.score != null && ` · nota ${fmtDec(r.score)}`}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ol>

      {isAdmin && state.token && <OrganizerPanel bundle={bundle} token={state.token} onChanged={() => void state.changed()} />}

      <h2 className="section-title">Quem votou em quê</h2>
      <ul className="who">
        {participants.map((p) => {
          const v = votes.find((x) => x.participant_id === p.id);
          const h = v ? hotels.find((x) => x.id === v.hotel_id) : null;
          const party = partyLabel(p);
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
                {h ? <span>❤ {h.name}</span> : <span className="muted">ainda não votou</span>}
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
          {trip.status === "open" ? (
            <button className="btn btn-dark btn-block btn-lg" disabled={busy || votes.length === 0} onClick={() => setStatus("closed")}>
              {busy ? <Spinner /> : <Lock size={18} />} Encerrar votação e escolher o hotel
            </button>
          ) : (
            <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => setStatus("open")}>
              {busy ? <Spinner /> : <LockOpen size={18} />} Reabrir votação
            </button>
          )}
          {trip.status === "open" && votes.length === 0 && <p className="muted small">Espere pelo menos um voto para encerrar.</p>}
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
    { label: "Praia", get: (h) => { const b = nearestBeach(h); return b ? fmtKm(b.km) : "–"; } },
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
    { label: "Preço", get: (h) => h.data.priceRange ?? "–" },
    { label: "Votos", get: (h) => String(bundle.votes.filter((v) => v.hotel_id === h.id).length) },
  ];
  return (
    <>
      <h2 className="section-title">
        <MapIcon size={16} /> Comparar lado a lado
      </h2>
      <div className="compare-wrap">
        <table className="compare">
          <thead>
            <tr>
              <th />
              {hotels.map((h, i) => (
                <th key={h.id}>
                  <span className="pin-mini pin-hotel">{i + 1}</span>
                  {h.name}
                </th>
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
