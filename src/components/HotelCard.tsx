import { Heart, Plane, Sparkles, Umbrella } from "lucide-react";
import { airport, fmtKm, hasOwnPhotos, hotelPhotos, nearestBeach } from "../lib/format";
import { go } from "../lib/router";
import { computeScore, fmtDec, scoreLabel } from "../lib/score";
import type { Hotel, Participant, TripBundle } from "../lib/types";
import { Gallery } from "./Gallery";
import { AvatarStack, Chip, ScoreRing, Stars } from "./ui";

export function HotelCard({
  hotel,
  index,
  bundle,
  onVote,
}: {
  hotel: Hotel;
  index: number;
  bundle: TripBundle;
  onVote: (h: Hotel) => void;
}) {
  const d = hotel.data;
  const score = computeScore(d);
  const voters = bundle.votes
    .filter((v) => v.hotel_id === hotel.id)
    .map((v) => bundle.participants.find((p) => p.id === v.participant_id))
    .filter((p): p is Participant => !!p);
  const mine = !!bundle.me && bundle.votes.some((v) => v.participant_id === bundle.me!.id && v.hotel_id === hotel.id);
  const beach = nearestBeach(hotel);
  const air = airport(hotel);
  const winner = bundle.trip.winner_hotel_id === hotel.id;
  const open = bundle.trip.status === "open";
  const detail = () => go(`v/${bundle.trip.slug}/h/${hotel.id}`);

  return (
    <article className={`hotel-card ${mine ? "is-mine" : ""} ${winner ? "is-winner" : ""}`}>
      <Gallery
        photos={hotelPhotos(hotel)}
        alt={hotel.name}
        onOpen={detail}
        overlay={
          <>
            <span className="hc-index">{index + 1}</span>
            {winner && <span className="hc-flag hc-flag-win">🏆 Escolhido</span>}
            {!winner && mine && <span className="hc-flag">❤ Seu voto</span>}
            {!hasOwnPhotos(hotel) && hotelPhotos(hotel).length > 0 && <span className="region-flag">Fotos da região, não do hotel</span>}
            {voters.length > 0 && (
              <span className="hc-votes-pill">
                <Heart size={13} fill="currentColor" /> {voters.length}
              </span>
            )}
          </>
        }
      />
      <div className="hc-body">
        <button className="hc-head" onClick={detail}>
          <div className="hc-title">
            <h3>{hotel.name}</h3>
            <div className="hc-meta">
              <Stars n={d.stars} />
              <span>{[d.category, d.city].filter(Boolean).join(" · ") || d.sourceHost}</span>
            </div>
          </div>
          <div className="hc-score">
            <ScoreRing score={score.total} size={52} />
            <small>{scoreLabel(score.total, score.coverage)}</small>
          </div>
        </button>
        <div className="chips">
          {beach && (
            <Chip tone="sea">
              <Umbrella size={13} /> {beach.km <= 0.2 ? "Pé na areia" : `${fmtKm(beach.km)} da praia`}
            </Chip>
          )}
          {d.rating && (
            <Chip tone="sun">
              ★ {fmtDec(d.rating.value)}/{d.rating.scale}
              {d.rating.count ? ` (${d.rating.count.toLocaleString("pt-BR")})` : ""}
            </Chip>
          )}
          {air && (
            <Chip>
              <Plane size={13} /> {air.driveMin ? `${air.driveMin} min` : fmtKm(air.km)}
            </Chip>
          )}
          {d.meals && <Chip tone="coral">🍽 {d.meals}</Chip>}
          {d.priceRange && <Chip>{d.priceRange}</Chip>}
          {d.meta.aiUsed && (
            <Chip tone="plain">
              <Sparkles size={12} /> IA
            </Chip>
          )}
        </div>
        {d.summary && <p className="hc-summary">{d.summary}</p>}
        {d.organizerNote && (
          <p className="hc-note">
            <strong>Organizador:</strong> {d.organizerNote}
          </p>
        )}
        <div className="hc-foot">
          <div className="hc-voters">
            {voters.length > 0 ? (
              <>
                <AvatarStack people={voters} />
                <span>{voters.length === 1 ? `${voters[0].name.split(" ")[0]} votou` : `${voters.length} votos`}</span>
              </>
            ) : (
              <span className="muted">Nenhum voto ainda</span>
            )}
          </div>
          {open && (
            <button className={`btn ${mine ? "btn-voted" : "btn-coral"}`} onClick={() => onVote(hotel)}>
              <Heart size={16} fill={mine ? "currentColor" : "none"} /> {mine ? "Seu voto" : "Votar"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
