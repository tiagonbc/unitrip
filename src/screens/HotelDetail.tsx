import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Heart,
  Navigation,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Gallery, Lightbox } from "../components/Gallery";
import { type MapMarker, MapView } from "../components/MapView";
import { Avatar, Chip, ScoreRing, Spinner, Stars, TopBar, useToast } from "../components/ui";
import { JoinSheet, VoteSheet } from "../components/Voting";
import { api } from "../lib/api";
import { fmtDistance, hotelPhotos, safeHref } from "../lib/format";
import { back, go } from "../lib/router";
import { computeScore, fmtDec, scoreLabel } from "../lib/score";
import type { Hotel, Nearby, Photo } from "../lib/types";
import type { TripState } from "../lib/useTrip";
import { enrichLocation } from "../../supabase/functions/unitrip-research/research.ts";

const KIND_LABEL: Record<string, string> = {
  beach: "🏖️ Praia",
  airport: "✈️ Aeroporto",
  supermarket: "🛒 Mercado",
  pharmacy: "💊 Farmácia",
  hospital: "🏥 Hospital",
  attraction: "📸 Atração",
  trip: "⭐ Da viagem",
};

export function HotelDetail({ state, hotelId }: { state: TripState; hotelId: string }) {
  const toast = useToast();
  const bundle = state.bundle!;
  const { trip, me } = bundle;
  const hotel = bundle.hotels.find((h) => h.id === hotelId);
  const [lightbox, setLightbox] = useState<{ photos: Photo[]; start: number } | null>(null);
  const [voteOpen, setVoteOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAllBrief, setShowAllBrief] = useState(false);

  const markers = useMemo<MapMarker[]>(() => {
    if (!hotel || hotel.data.lat == null || hotel.data.lng == null) return [];
    const list: MapMarker[] = [
      { id: "hotel", lat: hotel.data.lat, lng: hotel.data.lng, kind: "hotel", label: hotel.name, highlight: true },
    ];
    for (const n of hotel.data.nearby ?? []) {
      if (n.source === "ai" || (n.lat === 0 && n.lng === 0)) continue;
      if (n.kind === "pharmacy" || n.kind === "hospital") continue;
      const kind: MapMarker["kind"] = n.kind === "supermarket" ? "shop" : (n.kind as MapMarker["kind"]);
      if (n.km > 25) continue; // não afasta demais o zoom (aeroporto e pontos distantes ficam só na lista)
      list.push({ id: `${n.kind}:${n.name}`, lat: n.lat, lng: n.lng, kind, label: n.name });
    }
    return list;
  }, [hotel]);

  if (!hotel) {
    return (
      <div className="page">
        <TopBar onBack={() => go(`v/${trip.slug}`)} title="Hotel" />
        <p className="section muted">Esse hotel não está mais na votação.</p>
      </div>
    );
  }

  const d = hotel.data;
  const score = computeScore(d);
  const photos = hotelPhotos(hotel);
  const ownPhotos = (d.photos ?? []).length > 0;
  const myVote = me ? bundle.votes.find((v) => v.participant_id === me.id) : undefined;
  const mine = myVote?.hotel_id === hotel.id;
  const hotelVotes = bundle.votes.filter((v) => v.hotel_id === hotel.id);
  const isAdmin = !!me?.is_admin;
  const open = trip.status === "open";
  const briefParas = (d.briefing ?? "").split(/\n\s*\n/).filter(Boolean);
  const nearby = groupNearby(d.nearby ?? []);
  const gmaps = d.lat != null ? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}` : null;
  const waze = d.lat != null ? `https://waze.com/ul?ll=${d.lat},${d.lng}&navigate=yes` : null;

  const save = async (next: Hotel["data"], msg: string) => {
    if (!state.token) return;
    await api.updateHotel(state.token, hotel.id, hotel.name, next);
    toast(msg);
    await state.changed();
  };

  const refreshMap = async () => {
    setBusy("map");
    try {
      const next = structuredClone(d);
      await enrichLocation(next, trip.pois ?? [], { deadlineMs: 45000 });
      await save(next, next.nearby.some((n) => n.source === "osm") ? "Mapa e distâncias atualizados" : "O mapa ainda não respondeu. Tente mais tarde.");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!state.token || !window.confirm(`Remover "${hotel.name}" da votação? Os votos nele serão apagados.`)) return;
    setBusy("del");
    try {
      await api.deleteHotel(state.token, hotel.id);
      toast("Hotel removido");
      await state.changed();
      go(`v/${trip.slug}`, { replace: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
      setBusy(null);
    }
  };

  return (
    <div className="page detail">
      <div className="detail-hero">
        <Gallery
          photos={photos}
          alt={hotel.name}
          ratio="1 / 0.9"
          rounded={false}
          onOpen={(i) => setLightbox({ photos, start: i })}
          overlay={!ownPhotos && photos.length > 0 ? <span className="region-flag">Fotos da região, não do hotel</span> : undefined}
        />
        <TopBar transparent onBack={() => back(`v/${trip.slug}`)} />
      </div>

      <section className="detail-head">
        <div className="detail-title">
          <div>
            <h1>{hotel.name}</h1>
            <div className="hc-meta">
              <Stars n={d.stars} size={14} />
              <span>{[d.category, d.city].filter(Boolean).join(" · ")}</span>
            </div>
          </div>
          <div className="detail-score">
            <ScoreRing score={score.total} size={64} />
            <small>{scoreLabel(score.total, score.coverage)}</small>
          </div>
        </div>
        <div className="chips">
          {d.rating && (
            <Chip tone="sun">
              ★ {fmtDec(d.rating.value)}/{d.rating.scale}
              {d.rating.count ? ` · ${d.rating.count.toLocaleString("pt-BR")} avaliações` : ""}
              {d.rating.source ? ` · ${d.rating.source}` : ""}
            </Chip>
          )}
          {d.meals && <Chip tone="coral">🍽 {d.meals}</Chip>}
          {d.priceRange && <Chip>{d.priceRange}</Chip>}
          {d.meta.aiUsed && (
            <Chip tone="plain">
              <Sparkles size={12} /> Pesquisado com IA
            </Chip>
          )}
        </div>
        {!ownPhotos && photos.length > 0 && <p className="muted small">Sem fotos do hotel: mostrando fotos da região.</p>}
      </section>

      {d.organizerNote && (
        <section className="section card org-note">
          <h2 className="section-title">Observação de quem organiza</h2>
          <p>{d.organizerNote}</p>
        </section>
      )}

      {(d.summary || briefParas.length > 0) && (
        <section className="section card">
          <h2 className="section-title">Briefing</h2>
          {d.summary && <p className="lead-text">{d.summary}</p>}
          {briefParas.length > 0 && (
            <div className={`brief ${showAllBrief ? "open" : ""}`}>
              {briefParas.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          )}
          {briefParas.join(" ").length > 360 && (
            <button className="link-btn" onClick={() => setShowAllBrief((v) => !v)}>
              {showAllBrief ? "Mostrar menos" : "Ler tudo"}
            </button>
          )}
        </section>
      )}

      <section className="section card">
        <h2 className="section-title">Por que essa nota?</h2>
        {score.parts.length === 0 ? (
          <p className="muted">Ainda não há informação suficiente para dar uma nota.</p>
        ) : (
          <ul className="bars">
            {score.parts.map((p) => (
              <li key={p.key}>
                <div className="bar-top">
                  <span>
                    {p.emoji} {p.label}
                  </span>
                  <strong>{fmtDec(p.score)}</strong>
                </div>
                <div className="bar">
                  <span style={{ width: `${p.score * 10}%` }} />
                </div>
                {p.note && <small>{p.note}</small>}
              </li>
            ))}
          </ul>
        )}
        {score.coverage > 0 && score.coverage < 0.5 && (
          <p className="muted small">Nota preliminar: faltam dados de algumas categorias.</p>
        )}
        <p className="muted small">
          A nota UniTrip é uma média ponderada (hóspedes e localização pesam mais). É só uma referência: quem decide é o voto.
        </p>
      </section>

      {(d.highlights.length > 0 || d.watchouts.length > 0) && (
        <section className="section card">
          {d.highlights.length > 0 && (
            <>
              <h2 className="section-title">Destaques</h2>
              <ul className="pros">
                {d.highlights.map((x) => (
                  <li key={x}>
                    <CheckCircle2 size={16} /> {x}
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.watchouts.length > 0 && (
            <>
              <h2 className="section-title">Pontos de atenção</h2>
              <ul className="cons">
                {d.watchouts.map((x) => (
                  <li key={x}>
                    <AlertTriangle size={16} /> {x}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="section card">
        <h2 className="section-title">Localização</h2>
        {d.lat != null ? (
          <>
            <MapView markers={markers} height={240} />
            {d.address && <p className="address">{d.address}</p>}
            {d.locationPrecision === "approximate" && (
              <p className="warn small">
                <AlertTriangle size={14} /> Localização aproximada. {isAdmin ? "Ajuste em Editar." : ""}
              </p>
            )}
            <div className="row-btns">
              {gmaps && (
                <a className="btn btn-ghost" href={gmaps} target="_blank" rel="noreferrer">
                  <Navigation size={16} /> Google Maps
                </a>
              )}
              {waze && (
                <a className="btn btn-ghost" href={waze} target="_blank" rel="noreferrer">
                  Waze
                </a>
              )}
            </div>
          </>
        ) : (
          <p className="muted">Ainda sem localização no mapa.</p>
        )}

        {nearby.length > 0 && (
          <>
            <h3 className="sub-title">Distâncias</h3>
            <ul className="distances">
              {nearby.map((n) => (
                <li key={`${n.kind}-${n.name}`}>
                  <span className="dist-kind">{KIND_LABEL[n.kind] ?? n.kind}</span>
                  <span className="dist-name">
                    {n.name}
                    {n.note && <small>{n.note}</small>}
                  </span>
                  <span className="dist-val">{fmtDistance(n)}</span>
                </li>
              ))}
            </ul>
            <p className="muted small">Distâncias em linha reta; tempos de carro estimados pelo OSRM.</p>
          </>
        )}
        {d.restaurantsWithin1km != null && (
          <p className="small">
            🍴 {d.restaurantsWithin1km >= 50 ? "50+" : d.restaurantsWithin1km} restaurantes, cafés e bares a até 1 km
          </p>
        )}
        {isAdmin && d.lat != null && (
          <button className="btn btn-ghost btn-block" onClick={refreshMap} disabled={busy === "map"}>
            {busy === "map" ? <Spinner /> : <RefreshCw size={16} />} Atualizar mapa e distâncias
          </button>
        )}
      </section>

      {d.amenities.length > 0 && (
        <section className="section card">
          <h2 className="section-title">Comodidades</h2>
          <div className="chips wrap">
            {d.amenities.map((a) => <Chip key={a}>{a}</Chip>)}
          </div>
        </section>
      )}

      {d.regionPhotos.length > 0 && ownPhotos && (
        <section className="section">
          <h2 className="section-title">Fotos da região</h2>
          <div className="photo-grid">
            {d.regionPhotos.slice(0, 9).map((p, i) => (
              <button key={p.url} onClick={() => setLightbox({ photos: d.regionPhotos, start: i })}>
                <img src={p.url} alt={p.caption ?? "Foto da região"} loading="lazy" referrerPolicy="no-referrer" />
              </button>
            ))}
          </div>
          <p className="muted small">Fotos de Wikimedia Commons tiradas perto do hotel (toque para ver os créditos).</p>
        </section>
      )}

      <section className="section card">
        <h2 className="section-title">Votos neste hotel ({hotelVotes.length})</h2>
        {hotelVotes.length === 0 ? (
          <p className="muted">Ninguém votou neste ainda.</p>
        ) : (
          <ul className="who">
            {hotelVotes.map((v) => {
              const p = bundle.participants.find((x) => x.id === v.participant_id);
              if (!p) return null;
              return (
                <li key={v.participant_id}>
                  <Avatar id={p.id} name={p.name} size={34} />
                  <div>
                    <strong>{p.name}</strong>
                    {v.comment ? <q>{v.comment}</q> : <span className="muted">votou sem comentar</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="section sources">
        {d.meta.warnings.length > 0 && isAdmin && (
          <ul className="warn-list">
            {d.meta.warnings.map((w) => (
              <li key={w}>
                <AlertTriangle size={14} /> {w}
              </li>
            ))}
          </ul>
        )}
        <a className="src-link" href={safeHref(hotel.url)} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Abrir página original ({d.sourceHost})
        </a>
        <p className="muted small">
          Pesquisado em {new Date(d.meta.researchedAt).toLocaleDateString("pt-BR")}. Confira preço e disponibilidade no site antes de reservar.
        </p>
        {isAdmin && (
          <div className="row-btns">
            <button className="btn btn-ghost" onClick={() => go(`v/${trip.slug}/editar/${hotel.id}`)}>
              <Pencil size={16} /> Editar
            </button>
            <button className="btn btn-danger-ghost" onClick={remove} disabled={busy === "del"}>
              {busy === "del" ? <Spinner /> : <Trash2 size={16} />} Remover
            </button>
          </div>
        )}
      </section>

      {open && (
        <div className="vote-bar">
          <div>
            <strong>{hotelVotes.length} {hotelVotes.length === 1 ? "voto" : "votos"}</strong>
            <small>{mine ? "Você votou neste" : myVote ? "Seu voto está em outro hotel" : "Gostou? Vote!"}</small>
          </div>
          <button
            className={`btn btn-lg ${mine ? "btn-voted" : "btn-coral"}`}
            onClick={() => (me && state.token ? setVoteOpen(true) : setJoinOpen(true))}
          >
            <Heart size={18} fill={mine ? "currentColor" : "none"} /> {mine ? "Seu voto" : "Votar"}
          </button>
        </div>
      )}

      {lightbox && <Lightbox photos={lightbox.photos} start={lightbox.start} onClose={() => setLightbox(null)} />}
      {state.token && me && voteOpen && (
        <VoteSheet
          hotel={hotel}
          bundle={bundle}
          token={state.token}
          onClose={() => setVoteOpen(false)}
          onDone={() => {
            setVoteOpen(false);
            void state.changed();
          }}
        />
      )}
      <JoinSheet
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        slug={trip.slug}
        tripTitle={trip.title}
        onJoined={(t) => {
          state.setToken(t);
          setJoinOpen(false);
          setVoteOpen(true);
        }}
      />
    </div>
  );
}

/** Ordem de leitura: pontos da viagem, praias, aeroporto, atrações, serviços. */
function groupNearby(list: Nearby[]): Nearby[] {
  const order = ["trip", "beach", "airport", "attraction", "supermarket", "pharmacy", "hospital"];
  return [...list].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.km < 0 ? 1 : b.km < 0 ? -1 : a.km - b.km));
}
