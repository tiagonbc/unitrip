import {
  Accessibility,
  AlertTriangle,
  Baby,
  BedDouble,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Coffee,
  Dumbbell,
  ExternalLink,
  EyeOff,
  Flower2,
  Heart,
  Hospital,
  Navigation,
  PawPrint,
  Pencil,
  Pill,
  Plane,
  Plus,
  RefreshCw,
  Share2,
  ShoppingCart,
  Snowflake,
  Sparkles,
  Star,
  Trash2,
  Umbrella,
  UtensilsCrossed,
  WashingMachine,
  Waves,
  Wifi,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Gallery, Lightbox } from "../components/Gallery";
import { type MapMarker, MapView } from "../components/MapView";
import { Avatar, Spinner, TopBar, useToast } from "../components/ui";
import { PriceBox } from "../components/Quote";
import { GuestsSheet, JoinSheet, VoteSheet } from "../components/Voting";
import { setHotelInBallot } from "../components/Ballot";
import { priceLabel } from "../lib/booking";
import { api } from "../lib/api";
import {
  airport,
  deadlineInfo,
  fmtDateRange,
  fmtDistance,
  fmtKm,
  hotelPhotos,
  inBallot,
  isBeachTrip,
  nearestBeach,
  plural,
  safeHref,
  shareUrl,
  votingOpen,
} from "../lib/format";
import { back, go } from "../lib/router";
import { computeScore, fmtDec, scoreLabel } from "../lib/score";
import type { Hotel, Nearby, Photo } from "../lib/types";
import type { TripState } from "../lib/useTrip";
import { enrichLocation } from "../../supabase/functions/unitrip-research/research.ts";

const KIND: Record<string, { label: string; Icon: LucideIcon }> = {
  trip: { label: "Lugar da viagem", Icon: Star },
  beach: { label: "Praia", Icon: Umbrella },
  airport: { label: "Aeroporto", Icon: Plane },
  attraction: { label: "Atração", Icon: Camera },
  supermarket: { label: "Mercado", Icon: ShoppingCart },
  pharmacy: { label: "Farmácia", Icon: Pill },
  hospital: { label: "Hospital", Icon: Hospital },
};

// Ícone por palavra-chave da comodidade (texto livre vindo do site ou da IA).
const AMENITY_ICONS: [RegExp, LucideIcon][] = [
  [/piscina|pool/i, Waves],
  [/wi-?fi|internet/i, Wifi],
  [/estacion|garagem|parking|vaga/i, Car],
  [/caf[eé]|breakfast/i, Coffee],
  [/restaurante|bar\b|aliment|refei|jantar|almo[cç]o|all.?inclusive/i, UtensilsCrossed],
  [/academia|fitness|gin[aá]stica/i, Dumbbell],
  [/spa|sauna|massag/i, Flower2],
  [/crian[cç]|kids|infantil|recrea|beb[eê]|baby/i, Baby],
  [/praia|beach|areia/i, Umbrella],
  [/ar[- ]condicionado|climatiz/i, Snowflake],
  [/pet|cachorro|animal/i, PawPrint],
  [/acess[ií]vel|cadeira de rodas|acessibilidade/i, Accessibility],
  [/transfer|traslado|aeroporto/i, Plane],
  [/lavanderia/i, WashingMachine],
  [/quarto|su[ií]te|cama|ber[cç]o/i, BedDouble],
];
const amenityIcon = (a: string) => AMENITY_ICONS.find(([re]) => re.test(a))?.[1] ?? Check;
const AMENITIES_SHOWN = 6;

export function HotelDetail({ state, hotelId }: { state: TripState; hotelId: string }) {
  const toast = useToast();
  const bundle = state.bundle!;
  const { trip, me } = bundle;
  const hotel = bundle.hotels.find((h) => h.id === hotelId);
  const [lightbox, setLightbox] = useState<{ photos: Photo[]; start: number } | null>(null);
  const [voteOpen, setVoteOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAllBrief, setShowAllBrief] = useState(false);
  const [showAllAmenities, setShowAllAmenities] = useState(false);

  // Viagem no interior: sem distância até "praias" (orlas de lagoa) no detalhe.
  const beachTrip = isBeachTrip(bundle.hotels);

  const markers = useMemo<MapMarker[]>(() => {
    if (!hotel || hotel.data.lat == null || hotel.data.lng == null) return [];
    const list: MapMarker[] = [
      { id: "hotel", lat: hotel.data.lat, lng: hotel.data.lng, kind: "hotel", label: hotel.name, highlight: true },
    ];
    for (const n of hotel.data.nearby ?? []) {
      if (n.source === "ai" || (n.lat === 0 && n.lng === 0)) continue;
      if (n.kind === "pharmacy" || n.kind === "hospital") continue;
      if (n.kind === "beach" && !beachTrip) continue;
      const kind: MapMarker["kind"] = n.kind === "supermarket" ? "shop" : (n.kind as MapMarker["kind"]);
      if (n.km > 25) continue; // não afasta demais o zoom (aeroporto e pontos distantes ficam só na lista)
      list.push({ id: `${n.kind}:${n.name}`, lat: n.lat, lng: n.lng, kind, label: n.name });
    }
    return list;
  }, [hotel, beachTrip]);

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
  const inVote = inBallot(hotel);
  /** Dá para votar neste hotel agora: votação aberta, dentro do prazo e hotel na votação. */
  const open = votingOpen(trip) && inVote;
  const deadline = deadlineInfo(trip);
  const briefParas = (d.briefing ?? "").split(/\n\s*\n/).filter(Boolean);
  const lead = d.summary ?? briefParas[0] ?? null;
  const moreParas = d.summary ? briefParas : briefParas.slice(1);
  const nearby = groupNearby((d.nearby ?? []).filter((n) => beachTrip || n.kind !== "beach"));
  const gmaps = d.lat != null ? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}` : null;
  const waze = d.lat != null ? `https://waze.com/ul?ll=${d.lat},${d.lng}&navigate=yes` : null;
  const beach = beachTrip ? nearestBeach(hotel) : null;
  const air = airport(hotel);
  const dates = fmtDateRange(trip.start_date, trip.end_date);
  const price = priceLabel(hotel, trip);
  const amenities = showAllAmenities ? d.amenities : d.amenities.slice(0, AMENITIES_SHOWN);

  const overline = [d.category, d.stars ? plural(Math.round(d.stars), "estrela", "estrelas") : null].filter(Boolean).join(" · ");
  const metrics = (
    [
      score.total != null ? { key: "nota", value: fmtDec(score.total), suffix: null, label: "Nota UniTrip", star: true } : null,
      d.rating
        ? {
            key: "hosp",
            value: fmtDec(d.rating.value),
            suffix: `/${d.rating.scale}`,
            label: d.rating.count ? `Hóspedes · ${d.rating.count.toLocaleString("pt-BR")}` : "Hóspedes",
            star: false,
          }
        : null,
      beach ? { key: "praia", value: fmtKm(beach.km), suffix: null, label: "da praia", star: false } : null,
      air ? { key: "aero", value: air.driveMin ? `${air.driveMin} min` : fmtKm(air.km), suffix: null, label: "do aeroporto", star: false } : null,
    ].filter(Boolean) as { key: string; value: string; suffix: string | null; label: string; star: boolean }[]
  ).slice(0, 3);

  const askVote = () => (me && state.token ? setVoteOpen(true) : setJoinOpen(true));

  const shareHotel = async () => {
    const url = `${shareUrl(trip.slug)}/h/${hotel.id}`;
    try {
      if (navigator.share) await navigator.share({ title: hotel.name, text: `${hotel.name} · ${trip.title}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Link do hotel copiado");
      }
    } catch {
      // Compartilhamento cancelado: nada a fazer.
    }
  };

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

  /** Organizador: põe o hotel na votação ou tira (fica guardado, só ele vê). */
  const toggleBallot = async (on: boolean) => {
    if (!state.token) return;
    setBusy("ballot");
    try {
      const removed = await setHotelInBallot(bundle, state.token, hotel, on);
      if (removed === null) return;
      toast(on ? "Hotel colocado na votação" : `Hotel fora da votação${removed ? ` · ${plural(removed, "voto apagado", "votos apagados")}` : ""}`);
      await state.changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (
      !state.token ||
      !window.confirm(`Apagar "${hotel.name}" de vez? A pesquisa, as fotos e os votos nele serão perdidos. Para só esconder da família, use "Tirar da votação".`)
    )
      return;
    setBusy("del");
    try {
      await api.deleteHotel(state.token, hotel.id);
      toast("Hotel apagado");
      await state.changed();
      go(`v/${trip.slug}`, { replace: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
      setBusy(null);
    }
  };

  return (
    <div className={`page detail ${open ? "has-vote-bar" : ""}`}>
      <div className="detail-hero">
        <Gallery
          photos={photos}
          alt={hotel.name}
          ratio="1 / 1"
          rounded={false}
          onOpen={(i) => setLightbox({ photos, start: i })}
          overlay={!ownPhotos && photos.length > 0 ? <span className="region-flag">Fotos da região, não do hotel</span> : undefined}
        />
        <TopBar
          transparent
          onBack={() => back(`v/${trip.slug}`)}
          right={
            <>
              <button className="icon-btn" onClick={shareHotel} aria-label="Compartilhar este hotel">
                <Share2 size={18} strokeWidth={1.75} />
              </button>
              {open && (
                <button className={`icon-btn ${mine ? "is-on" : ""}`} onClick={askVote} aria-label={mine ? "Seu voto está neste hotel" : "Votar neste hotel"} aria-pressed={mine}>
                  <Heart size={18} strokeWidth={1.75} fill={mine ? "currentColor" : "none"} />
                </button>
              )}
            </>
          }
        />
      </div>

      <div className="detail-sheet">
        {isAdmin && !inVote && (
          <div className="ballot-flag">
            <EyeOff size={18} aria-hidden />
            <div>
              <strong>Fora da votação</strong>
              <span>Só você vê este hotel. A família não vê nem vota nele.</span>
            </div>
            {votingOpen(trip) && (
              <button className="btn btn-primary btn-sm" disabled={busy === "ballot"} onClick={() => toggleBallot(true)}>
                {busy === "ballot" ? <Spinner size={14} /> : <Plus size={15} />} Colocar
              </button>
            )}
          </div>
        )}
        <section className="detail-head">
          {overline && <p className="overline">{overline}</p>}
          <h1 className="detail-name">{hotel.name}</h1>
          {(d.city || d.address) && <p className="detail-place">{d.city ?? d.address}</p>}

          {metrics.length > 0 && (
            <div className="metrics" style={{ gridTemplateColumns: `repeat(${metrics.length}, minmax(0, 1fr))` }}>
              {metrics.map((m) => (
                <div key={m.key} className="metric">
                  <strong>
                    {m.star && <Star size={14} fill="currentColor" strokeWidth={0} className="metric-star" aria-hidden />}
                    {m.value}
                    {m.suffix && <small>{m.suffix}</small>}
                  </strong>
                  <span>{m.label}</span>
                </div>
              ))}
            </div>
          )}

          {(d.meals || d.meta.aiUsed) && (
            <div className="chips wrap">
              {d.meals && <span className="chip">{d.meals}</span>}
              {d.meta.aiUsed && (
                <span className="chip">
                  <Sparkles size={12} aria-hidden /> Pesquisado com IA
                </span>
              )}
            </div>
          )}
          {!ownPhotos && photos.length > 0 && <p className="muted small">Sem fotos do hotel: mostrando fotos da região.</p>}

          {lead && (
            <div className="detail-desc">
              <p className="detail-lead">{lead}</p>
              {showAllBrief && moreParas.map((p, i) => <p key={i}>{p}</p>)}
              {moreParas.length > 0 && (
                <button className="text-btn" onClick={() => setShowAllBrief((v) => !v)}>
                  {showAllBrief ? "Mostrar menos" : "Ler tudo"}
                </button>
              )}
            </div>
          )}
        </section>

        <PriceBox hotel={hotel} bundle={bundle} token={state.token} onChanged={() => void state.changed()} />

        {d.organizerNote && (
          <section className="d-sec">
            <div className="org-note">
              <p className="overline">Quem organiza diz</p>
              <p>{d.organizerNote}</p>
            </div>
          </section>
        )}

        {(d.highlights.length > 0 || d.watchouts.length > 0) && (
          <section className="d-sec">
            {d.highlights.length > 0 && (
              <>
                <h2 className="section-title">Destaques</h2>
                <ul className="pros">
                  {d.highlights.map((x) => (
                    <li key={x}>
                      <CheckCircle2 size={18} strokeWidth={1.5} aria-hidden /> {x}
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
                      <AlertTriangle size={18} strokeWidth={1.5} aria-hidden /> {x}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {d.amenities.length > 0 && (
          <section className="d-sec">
            <h2 className="section-title">O que o hotel oferece</h2>
            <ul className="amenities">
              {amenities.map((a) => {
                const Icon = amenityIcon(a);
                return (
                  <li key={a}>
                    <Icon size={20} strokeWidth={1.5} aria-hidden /> {a}
                  </li>
                );
              })}
            </ul>
            {d.amenities.length > AMENITIES_SHOWN && (
              <button className="btn btn-outline btn-block" onClick={() => setShowAllAmenities((v) => !v)}>
                {showAllAmenities ? "Mostrar menos" : `Ver as ${d.amenities.length} comodidades`}
              </button>
            )}
          </section>
        )}

        <section className="d-sec">
          <div className="section-title-row">
            <h2 className="section-title">{score.total != null ? `Por que nota ${fmtDec(score.total)}?` : "Por que essa nota?"}</h2>
            {score.total != null && <span className="muted small">{scoreLabel(score.total, score.coverage)}</span>}
          </div>
          {score.parts.length === 0 ? (
            <p className="muted">Ainda não há informação suficiente para dar uma nota.</p>
          ) : (
            <ul className="bars">
              {score.parts.map((p) => (
                <li key={p.key}>
                  <div className="bar-top">
                    <span>{p.label}</span>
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
          {score.coverage > 0 && score.coverage < 0.5 && <p className="muted small">Nota preliminar: faltam dados de algumas categorias.</p>}
          <p className="muted small">Hóspedes e localização pesam mais. É só uma referência: quem decide é o voto.</p>
        </section>

        <section className="d-sec">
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
                  <a className="btn btn-outline" href={gmaps} target="_blank" rel="noreferrer">
                    <Navigation size={16} /> Google Maps
                  </a>
                )}
                {waze && (
                  <a className="btn btn-outline" href={waze} target="_blank" rel="noreferrer">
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
                {nearby.map((n) => {
                  const k = KIND[n.kind] ?? { label: n.kind, Icon: Check };
                  return (
                    <li key={`${n.kind}-${n.name}`} className={n.kind === "trip" ? "is-trip" : ""}>
                      <k.Icon size={20} strokeWidth={1.5} className="dist-icon" fill={n.kind === "trip" ? "currentColor" : "none"} aria-hidden />
                      <span className="dist-name">
                        {n.name}
                        <small>{n.note ?? k.label}</small>
                      </span>
                      <span className="dist-val">{fmtDistance(n)}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="muted small">Distâncias em linha reta; tempos de carro estimados pelo OSRM.</p>
            </>
          )}
          {d.restaurantsWithin1km != null && (
            <p className="small dist-extra">
              <UtensilsCrossed size={15} strokeWidth={1.5} aria-hidden />
              {d.restaurantsWithin1km >= 50 ? "50+" : d.restaurantsWithin1km} restaurantes, cafés e bares a até 1 km
            </p>
          )}
          {isAdmin && d.lat != null && (
            <button className="btn btn-outline btn-block" onClick={refreshMap} disabled={busy === "map"}>
              {busy === "map" ? <Spinner /> : <RefreshCw size={16} />} Atualizar mapa e distâncias
            </button>
          )}
        </section>

        {d.regionPhotos.length > 0 && ownPhotos && (
          <section className="d-sec">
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

        <section className="d-sec">
          <h2 className="section-title">
            Votos neste hotel <span className="muted">· {hotelVotes.length}</span>
          </h2>
          {hotelVotes.length === 0 ? (
            <p className="muted">Ninguém votou neste ainda.</p>
          ) : (
            <ul className="vote-cards">
              {hotelVotes.map((v, i) => {
                const p = bundle.participants.find((x) => x.id === v.participant_id);
                if (!p) {
                  // Voto secreto: para quem não organiza, os votos dos outros vêm sem nome.
                  if (!v.comment) return null;
                  return (
                    <li key={`anon-${i}`}>
                      <div>
                        <strong>Comentário de quem votou</strong>
                        <q>{v.comment}</q>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={p.id}>
                    <Avatar id={p.id} name={p.name} size={36} />
                    <div>
                      <strong>
                        {p.name}
                        {p.id === me?.id && <em> (você)</em>}
                      </strong>
                      {v.comment ? <q>{v.comment}</q> : <span className="muted">Votou sem comentar.</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {!isAdmin && hotelVotes.length > 0 && (
            <p className="muted small">O voto é secreto: só quem organiza vê quem votou em cada hotel.</p>
          )}
        </section>

        <section className="d-sec sources">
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
              <button className="btn btn-outline" onClick={() => go(`v/${trip.slug}/editar/${hotel.id}`)}>
                <Pencil size={16} /> Editar
              </button>
              {inVote && votingOpen(trip) && (
                <button className="btn btn-outline" onClick={() => toggleBallot(false)} disabled={busy === "ballot"}>
                  {busy === "ballot" ? <Spinner /> : <EyeOff size={16} />} Tirar da votação
                </button>
              )}
              <button className="btn btn-danger-ghost" onClick={remove} disabled={busy === "del"}>
                {busy === "del" ? <Spinner /> : <Trash2 size={16} />} Apagar
              </button>
            </div>
          )}
        </section>
      </div>

      {open && (
        <div className="vote-bar">
          <div className="vote-bar-text">
            <strong>{price.kind === "none" ? plural(hotelVotes.length, "voto", "votos") : price.main}</strong>
            <small>
              {mine
                ? "Você votou neste"
                : myVote
                  ? "Seu voto está em outro hotel"
                  : deadline && !deadline.passed
                    ? deadline.days === 0
                      ? "Último dia para votar"
                      : `Vote até ${deadline.day}`
                    : price.kind !== "none"
                      ? plural(hotelVotes.length, "voto", "votos") + (dates ? ` · ${dates}` : "")
                      : (dates ?? "Gostou? Vote!")}
            </small>
          </div>
          <button className={`btn btn-lg ${mine ? "btn-voted" : "btn-primary"}`} onClick={askVote}>
            <Heart size={18} strokeWidth={1.75} fill={mine ? "currentColor" : "none"} /> {mine ? "Seu voto" : "Votar"}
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
          onCleared={() => {
            setVoteOpen(false);
            void state.changed();
          }}
          onDone={() => {
            setVoteOpen(false);
            void state.changed();
            if (!me.guests && me.books_room !== false) setGuestsOpen(true);
          }}
        />
      )}
      {state.token && me && (
        <GuestsSheet
          open={guestsOpen}
          afterVote
          onClose={() => setGuestsOpen(false)}
          bundle={bundle}
          token={state.token}
          onDone={() => {
            setGuestsOpen(false);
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
