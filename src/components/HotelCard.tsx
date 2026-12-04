import { Crown, Heart, Trophy, Utensils } from "lucide-react";
import { airport, beachText, fmtKm, hasOwnPhotos, hotelPhotos, inBallot, isBeachTrip, plural, votingOpen } from "../lib/format";
import { go } from "../lib/router";
import { computeScore, fmtDec, scoreLabel } from "../lib/score";
import type { Hotel, Participant, TripBundle } from "../lib/types";
import { Gallery } from "./Gallery";
import { boardLabel, groupCheckLabel, priceLabel } from "../lib/booking";
import { AvatarStack, ScoreStar } from "./ui";

/** Cartão editorial: foto 4:3, coração para votar e três linhas de texto direto no fundo. */
export function HotelCard({
  hotel,
  bundle,
  leader,
  onVote,
}: {
  hotel: Hotel;
  bundle: TripBundle;
  /** Único hotel com mais votos (sem empate). */
  leader: boolean;
  onVote: (h: Hotel) => void;
}) {
  const d = hotel.data;
  const price = priceLabel(hotel, bundle.trip);
  const group = groupCheckLabel(d.quote?.group);
  const board = boardLabel(hotel);
  const score = computeScore(d);
  const hotelVotes = bundle.votes.filter((v) => v.hotel_id === hotel.id);
  // Voto secreto: só o organizador recebe quem votou; os outros veem só a contagem.
  const voters = hotelVotes
    .map((v) => bundle.participants.find((p) => p.id === v.participant_id))
    .filter((p): p is Participant => !!p);
  const showVoters = !!bundle.me?.is_admin && voters.length > 0;
  const mine = !!bundle.me && bundle.votes.some((v) => v.participant_id === bundle.me!.id && v.hotel_id === hotel.id);
  const winner = bundle.trip.winner_hotel_id === hotel.id;
  // Coração só enquanto dá para votar (aberta, dentro do prazo) e se o hotel está na votação.
  const open = votingOpen(bundle.trip) && inBallot(hotel);
  const detail = () => go(`v/${bundle.trip.slug}/h/${hotel.id}`);
  const photos = hotelPhotos(hotel);
  const regionOnly = !hasOwnPhotos(hotel) && photos.length > 0;

  const air = airport(hotel);
  const place = [d.category, d.city].filter(Boolean).join(" · ") || d.sourceHost;
  const facts = [
    isBeachTrip(bundle.hotels) ? beachText(hotel) : null,
    d.rating ? `hóspedes ${fmtDec(d.rating.value)}/${d.rating.scale}` : null,
    air ? `aeroporto ${air.driveMin ? `${air.driveMin} min` : fmtKm(air.km)}` : null,
    // As refeições vão na linha do preço (board); aqui só se o texto não disser o regime.
    board ? null : d.meals,
  ].filter(Boolean) as string[];

  const badge = winner
    ? { Icon: Trophy, text: "Escolhido" }
    : mine
      ? { Icon: Heart, text: "Seu voto" }
      : leader
        ? { Icon: Crown, text: "Mais votado" }
        : null;

  return (
    <article className={`hotel-card ${mine ? "is-mine" : ""} ${winner ? "is-winner" : ""}`}>
      <div className="hc-media">
        <Gallery
          photos={photos}
          alt={hotel.name}
          onOpen={detail}
          showCount={false}
          overlay={
            <>
              {badge && (
                <span className="hc-badge">
                  <badge.Icon size={14} aria-hidden /> {badge.text}
                </span>
              )}
              {regionOnly && <span className="region-flag">Fotos da região, não do hotel</span>}
            </>
          }
        />
        {open && (
          <button
            className={`hc-heart ${mine ? "on" : ""}`}
            onClick={() => onVote(hotel)}
            aria-pressed={mine}
            aria-label={mine ? `Seu voto está em ${hotel.name}` : `Votar em ${hotel.name}`}
          >
            <Heart size={18} strokeWidth={1.75} fill={mine ? "currentColor" : "none"} />
          </button>
        )}
      </div>

      <div className="hc-body">
        <div className="hc-row">
          <h3 className="hc-name">
            <button className="stretch" onClick={detail}>
              {hotel.name}
            </button>
          </h3>
          <ScoreStar score={score.total} label={scoreLabel(score.total, score.coverage)} />
        </div>
        {place && <p className="hc-place">{place}</p>}
        {facts.length > 0 && <p className="hc-facts">{facts.join(" · ")}</p>}
        {group && <p className={`hc-group hc-group-${group.tone}`}>{group.text}</p>}
        {d.organizerNote && (
          <p className="hc-note">
            <strong>Quem organiza:</strong> {d.organizerNote}
          </p>
        )}
        <div className="hc-foot">
          {price.kind !== "none" ? (
            <span className={`hc-price${price.kind === "estimate" ? " hc-price-est" : ""}`}>
              {price.main}
              {price.sub && <small>{price.sub}</small>}
            </span>
          ) : (
            <span className="hc-price hc-price-none">Sem cotação</span>
          )}
          <span className="hc-voters">
            {hotelVotes.length > 0 ? (
              <>
                {showVoters && <AvatarStack people={voters} max={3} size={20} />}
                {plural(hotelVotes.length, "voto", "votos")}
              </>
            ) : (
              "Nenhum voto ainda"
            )}
          </span>
        </div>
        {board && (
          <p className={`hc-board hc-board-${board.plan}`}>
            <Utensils size={14} aria-hidden />
            <span>
              {board.text}
              {board.fullBoard && (
                <>
                  {" · "}
                  <strong>{board.fullBoard}</strong>
                </>
              )}
            </span>
          </p>
        )}
      </div>
    </article>
  );
}
