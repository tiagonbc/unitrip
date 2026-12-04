import { Building2, CalendarClock, CalendarDays, Check, EyeOff, Heart, ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import { boardLabel, groupCheckLabel, priceLabel } from "../lib/booking";
import { coverOf, deadlineInfo, fmtDay, inBallot, plural, todayISO, votingOpen } from "../lib/format";
import { go } from "../lib/router";
import type { Hotel, Trip, TripBundle } from "../lib/types";
import { SafeImg, Sheet, Spinner, useToast } from "./ui";

const votesOn = (bundle: TripBundle, id: string) => bundle.votes.filter((v) => v.hotel_id === id).length;

function lostVotesText(n: number) {
  return `${n === 1 ? "1 voto" : `${n} votos`} em hotéis que saem da votação ${n === 1 ? "será apagado" : "serão apagados"}. Quem votou neles vai precisar votar de novo.`;
}

/**
 * Põe um hotel na votação ou tira dele, mantendo os outros como estão.
 * Devolve null se o organizador desistiu na confirmação.
 */
export async function setHotelInBallot(bundle: TripBundle, token: string, hotel: Hotel, on: boolean): Promise<number | null> {
  const current = bundle.hotels.filter(inBallot).map((h) => h.id);
  const ids = on ? [...new Set([...current, hotel.id])] : current.filter((id) => id !== hotel.id);
  if (!ids.length) throw new Error("Deixe pelo menos um hotel na votação.");
  const n = votesOn(bundle, hotel.id);
  if (!on && !window.confirm(`Tirar "${hotel.name}" da votação? A família deixa de ver este hotel.${n ? ` ${lostVotesText(n)}` : ""}`)) return null;
  const r = await api.setBallot(token, ids);
  return r.removed_votes;
}

/** Foto, nome, preço, refeições e vaga do grupo, numa linha compacta. */
function HotelMini({ hotel, trip, votes }: { hotel: Hotel; trip: Trip; votes: number }) {
  const cover = coverOf(hotel);
  const price = priceLabel(hotel, trip);
  const board = boardLabel(hotel);
  const group = groupCheckLabel(hotel.data.quote?.group);
  return (
    <>
      <span className="ballot-thumb">
        {cover ? <SafeImg src={cover} alt="" /> : <Building2 size={20} strokeWidth={1.25} aria-hidden />}
      </span>
      <span className="ballot-main">
        <strong>{hotel.name}</strong>
        <small>{[price.kind === "none" ? "Sem preço" : price.main, board?.text].filter(Boolean).join(" · ")}</small>
        {group && <small className={`ballot-group is-${group.tone}`}>{group.text}</small>}
        {votes > 0 && (
          <small className="ballot-votes">
            <Heart size={11} fill="currentColor" strokeWidth={0} aria-hidden /> {plural(votes, "voto", "votos")}
          </small>
        )}
      </span>
    </>
  );
}

/** Só para o organizador: prazo para votar e quais hotéis da lista vão para a votação. */
export function BallotSheet({
  bundle,
  token,
  hotels,
  onClose,
  onSaved,
}: {
  bundle: TripBundle;
  token: string;
  /** Todos os hotéis, na ordem da tela. */
  hotels: Hotel[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { trip } = bundle;
  const [picked, setPicked] = useState(() => new Set(hotels.filter(inBallot).map((h) => h.id)));
  const [deadline, setDeadline] = useState(trip.vote_deadline ?? "");
  const [busy, setBusy] = useState(false);
  const today = trip.today ?? todayISO();

  const lost = hotels.filter((h) => inBallot(h) && !picked.has(h.id)).reduce((n, h) => n + votesOn(bundle, h.id), 0);
  const ballotChanged = hotels.some((h) => inBallot(h) !== picked.has(h.id));
  const deadlineChanged = (deadline || null) !== (trip.vote_deadline ?? null);
  const deadlineBad = !!deadline && (deadline < today || (!!trip.start_date && deadline > trip.start_date));

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const save = async () => {
    if (!picked.size) return toast("Marque pelo menos um hotel", "error");
    if (!ballotChanged && !deadlineChanged) return onClose();
    if (lost > 0 && !window.confirm(`${lostVotesText(lost)} Salvar assim?`)) return;
    setBusy(true);
    try {
      // O prazo primeiro: se ele tinha passado, o novo prazo libera a troca de hotéis.
      if (deadlineChanged) await api.setDeadline(token, deadline || null);
      const removed = ballotChanged ? (await api.setBallot(token, [...picked])).removed_votes : 0;
      const parts = [
        ballotChanged ? `${plural(picked.size, "hotel", "hotéis")} na votação` : null,
        deadlineChanged ? (deadline ? `prazo até ${fmtDay(deadline)}` : "sem prazo") : null,
        removed ? plural(removed, "voto apagado", "votos apagados") : null,
      ].filter(Boolean);
      toast(`Pronto: ${parts.join(" · ")}`);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Montar a votação">
      <section className="ballot-sec">
        <h3 className="ballot-sub">
          <CalendarClock size={17} aria-hidden /> Prazo para votar
        </h3>
        <div className="ballot-deadline">
          <div className="input-icon">
            <CalendarDays size={17} />
            <input
              type="date"
              aria-label="Último dia para votar"
              value={deadline}
              min={today}
              max={trip.start_date ?? undefined}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </div>
          {deadline && (
            <button type="button" className="text-btn" onClick={() => setDeadline("")}>
              Sem prazo
            </button>
          )}
        </div>
        <p className={`field-hint ${deadlineBad ? "is-bad" : ""}`}>
          {deadlineBad
            ? deadline < today
              ? "Escolha um dia de hoje em diante."
              : "O prazo precisa terminar antes da viagem."
            : deadline
              ? `Dá para votar, trocar e tirar o voto até ${fmtDay(deadline)}, 23h59. Depois, os votos ficam como estão.`
              : "Sem prazo, a votação fica aberta até você encerrar."}
        </p>
      </section>

      <section className="ballot-sec">
        <div className="ballot-head">
          <h3 className="ballot-sub">
            <ListChecks size={17} aria-hidden /> Hotéis na votação
          </h3>
          <span className="muted small">
            {picked.size} de {hotels.length}
          </span>
        </div>
        <p className="field-hint">A família vê e vota só nos marcados. Os outros ficam guardados só para você.</p>
        <div className="ballot-quick">
          <button type="button" className="text-btn" onClick={() => setPicked(new Set(hotels.map((h) => h.id)))}>
            Marcar todos
          </button>
          <button type="button" className="text-btn" onClick={() => setPicked(new Set())}>
            Desmarcar todos
          </button>
        </div>
        <ul className="ballot-list">
          {hotels.map((h) => {
            const on = picked.has(h.id);
            return (
              <li key={h.id}>
                <label className={`ballot-row ${on ? "on" : ""}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(h.id)} />
                  <HotelMini hotel={h} trip={trip} votes={votesOn(bundle, h.id)} />
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="sheet-foot">
        {lost > 0 && <p className="ballot-warn">{lostVotesText(lost)}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || !picked.size || deadlineBad} onClick={save}>
          {busy ? <Spinner /> : <Check size={18} />} {picked.size ? `Salvar · ${plural(picked.size, "hotel", "hotéis")}` : "Marque pelo menos um hotel"}
        </button>
      </div>
    </Sheet>
  );
}

/** Só para o organizador: hotéis guardados que a família não vê. */
export function OutOfBallot({
  bundle,
  token,
  hotels,
  onChanged,
}: {
  bundle: TripBundle;
  token: string | null;
  hotels: Hotel[];
  onChanged: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = !!token && votingOpen(bundle.trip);

  const putBack = async (h: Hotel) => {
    if (!token) return;
    setBusy(h.id);
    try {
      await setHotelInBallot(bundle, token, h, true);
      toast(`${h.name} entrou na votação`);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="ballot-out">
      <h2 className="section-title">
        <EyeOff size={18} aria-hidden /> Fora da votação <span className="muted">({hotels.length})</span>
      </h2>
      <p className="muted small">Só você vê estes hotéis. A família não vê nem vota neles.</p>
      <ul className="ballot-list">
        {hotels.map((h) => (
          <li key={h.id} className="ballot-row is-out">
            <button className="ballot-open" onClick={() => go(`v/${bundle.trip.slug}/h/${h.id}`)}>
              <HotelMini hotel={h} trip={bundle.trip} votes={0} />
            </button>
            {canEdit && (
              <button className="btn btn-outline btn-sm" disabled={busy === h.id} onClick={() => putBack(h)} aria-label={`Colocar ${h.name} na votação`}>
                {busy === h.id ? <Spinner size={14} /> : <Plus size={15} />} Votação
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Aviso no topo: quantos dias faltam para o prazo de votação (ou que ele já passou). */
export function DeadlineBanner({ bundle }: { bundle: TripBundle }) {
  const { trip, me, votes } = bundle;
  const info = deadlineInfo(trip);
  if (!info || trip.status !== "open") return null;
  const voted = !!me && votes.some((v) => v.participant_id === me.id);

  const title = info.passed
    ? `O prazo para votar terminou em ${info.short}`
    : info.days === 0
      ? "Último dia para votar: hoje, até 23h59"
      : info.days === 1
        ? `Falta 1 dia: a votação termina amanhã, ${info.day}`
        : `Faltam ${info.days} dias: a votação termina ${info.day}`;
  const sub = info.passed
    ? me?.is_admin
      ? "Os votos não mudam mais. Encerre a votação no Resultado para escolher o hotel, ou mude o prazo."
      : "Os votos não mudam mais. Quem organiza vai anunciar o hotel escolhido."
    : !me
      ? null // o aviso "Você ainda não está na votação" já pede nome e e-mail
      : voted
        ? "Até lá você pode trocar ou tirar seu voto."
        : "Você ainda não votou.";

  return (
    <div className={`deadline ${info.passed ? "is-passed" : info.days <= 2 ? "is-soon" : ""}`} role="status">
      <CalendarClock size={20} strokeWidth={1.75} aria-hidden />
      <div>
        <strong>{title}</strong>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
