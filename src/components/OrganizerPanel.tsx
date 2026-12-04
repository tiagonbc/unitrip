import { BedDouble, BellRing, ChevronRight, ClipboardList, Copy, Mail, MessageCircle, X } from "lucide-react";
import { useState } from "react";
import { api, EmailNotConfigured } from "../lib/api";
import { groupLabel, priceLabel, quoteRequestText, quoteState, roomsOccupancy, tripRooms } from "../lib/booking";
import { fmtDateRange, plural, shareUrl } from "../lib/format";
import { go } from "../lib/router";
import { mailtoUrl, partyLabel, plainText, reminderMessage, sumParty, whatsappUrl } from "../lib/invite";
import type { TripBundle } from "../lib/types";
import { Spinner, useToast } from "./ui";

/**
 * Só para quem organiza: votos por hotel com nomes (um voto por pessoa), quartos de quem reserva,
 * situação dos convidados por e-mail e lembretes para quem falta.
 */
export function OrganizerPanel({ bundle, token, onChanged }: { bundle: TripBundle; token: string; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { trip, hotels, participants, votes, invites, me } = bundle;
  const url = shareUrl(trip.slug);

  const voteOf = (pid: string) => votes.find((v) => v.participant_id === pid);
  const voters = participants.filter((p) => voteOf(p.id));
  const total = sumParty(participants);
  const group = tripRooms(bundle.group);
  // Quartos: só de quem reserva. Quem vai no quarto de outra pessoa só vota.
  const bookers = participants.filter((p) => p.books_room !== false);
  const riders = participants.filter((p) => p.books_room === false);
  const noList = bookers.filter((p) => !p.has_guests);

  // O voto é de cada pessoa: nada de somar quartos ou pessoas aqui.
  const byHotel = hotels
    .map((h) => ({ h, ps: participants.filter((p) => voteOf(p.id)?.hotel_id === h.id) }))
    .sort((a, b) => b.ps.length - a.ps.length || a.h.name.localeCompare(b.h.name, "pt-BR"));

  // Quem falta: participantes sem voto (menos eu) + convidados que nem entraram.
  const joinedPending = participants.filter((p) => !voteOf(p.id) && p.id !== me?.id);
  const invitesPending = invites.filter((i) => !i.participant_id);
  const pendingEmails = [
    ...new Set([
      ...joinedPending.map((p) => p.email).filter((e): e is string => !!e),
      ...invitesPending.map((i) => i.email),
    ]),
  ];

  const statusOf = (pid: string | null) => {
    if (!pid) return { label: "ainda não entrou", tone: "muted" };
    const v = voteOf(pid);
    if (!v) return { label: "entrou, falta votar", tone: "warn" };
    const h = hotels.find((x) => x.id === v.hotel_id);
    return { label: `votou${h ? `: ${h.name}` : ""}`, tone: "ok" };
  };

  const remindByEmail = async () => {
    if (!pendingEmails.length) return;
    const text = `${reminderMessage(bundle, [])}\n\n${url}`;
    setBusy(true);
    try {
      const r = await api.addInvites(token, pendingEmails);
      try {
        await api.email({ slug: trip.slug, token, kind: "invites", invite_ids: r.ids, message: plainText(reminderMessage(bundle, [])) });
        toast(`Lembrete enviado para ${plural(pendingEmails.length, "pessoa", "pessoas")}`);
      } catch (err) {
        if (!(err instanceof EmailNotConfigured)) throw err;
        window.location.href = mailtoUrl({ bcc: pendingEmails, subject: `Falta seu voto: ${trip.title}`, body: plainText(text) });
        toast("Abrindo seu e-mail com o lembrete pronto.");
      }
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const summaryText = () => {
    const lines = [`*${trip.title}*: ${voters.length} de ${participants.length} votaram`];
    byHotel.forEach((r, i) => {
      const names = r.ps.map((p) => p.name.split(" ")[0]).join(", ");
      lines.push(`${i + 1}. ${r.h.name}: ${plural(r.ps.length, "voto", "votos")}${names ? ` (${names})` : ""}`);
    });
    const missing = [...joinedPending.map((p) => p.name.split(" ")[0]), ...invitesPending.map((i) => i.email)];
    if (missing.length) lines.push(`Faltam: ${missing.join(", ")}`);
    lines.push(url);
    return lines.join("\n");
  };

  const copy = async (text: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(ok);
    } catch {
      toast("Não deu para copiar", "error");
    }
  };
  const copySummary = () => copy(summaryText(), "Resumo copiado: cole no grupo da família");

  /** Lista de hóspedes por quarto, para mandar ao hotel na hora de reservar. */
  const guestListText = () => {
    const lines = [`Hóspedes: ${trip.title}${trip.start_date ? ` (${fmtDateRange(trip.start_date, trip.end_date)})` : ""}`];
    let n = 0;
    for (const p of participants) {
      for (const r of p.guests ?? []) {
        n++;
        const names = r.guests.map((g) => (g.age != null ? `${g.name} (${g.age === 0 ? "bebê" : `${g.age} anos`})` : g.name));
        lines.push(`Quarto ${n}: ${names.join(", ")}`);
      }
    }
    if (noList.length) lines.push(`Sem lista ainda: ${noList.map((p) => p.name).join(", ")}`);
    return lines.join("\n");
  };

  const guestsReminder = () =>
    `${noList.map((p) => p.name.split(" ")[0]).join(", ")}, na viagem *${trip.title}* falta dizer no app se você reserva quarto e, se sim, quem dorme nele (nome de cada hóspede e idade das crianças). Se vai no quarto de outra pessoa, é só responder "não". É com isso que pedimos o preço aos hotéis:\n${url}`;

  const quotes = hotels.map((h) => ({ h, st: quoteState(h.data.quote, trip), price: priceLabel(h, trip) }));
  const missingQuotes = quotes.filter((q) => q.st !== "ok").length;

  const removeInvite = async (id: string, email: string) => {
    if (!window.confirm(`Tirar ${email} da lista de convidados?`)) return;
    try {
      await api.removeInvite(token, id);
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div className="org-panel">
      <h2 className="section-title">
        <ClipboardList size={16} /> Painel do organizador
      </h2>

      <div className="org-stats">
        <div>
          <strong>
            {voters.length}/{participants.length}
          </strong>
          <span>votaram</span>
        </div>
        <div>
          <strong>{total.people || "–"}</strong>
          <span>pessoas</span>
        </div>
        <div>
          <strong>{total.rooms || "–"}</strong>
          <span>quartos</span>
        </div>
        <div>
          <strong>{invites.length}</strong>
          <span>convites</span>
        </div>
      </div>
      {group.rooms.length > 0 && <p className="org-group">Grupo: {groupLabel(group.rooms)}{group.approx ? " (parcial)" : ""}</p>}

      <h3 className="org-sub">
        <BedDouble size={15} aria-hidden /> Hóspedes por quarto
      </h3>
      <ul className="org-guests">
        {bookers.map((p) => (
          <li key={p.id}>
            <div className="org-hotel-top">
              <strong>{p.name}</strong>
              <span className={`org-status ${p.has_guests ? "org-ok" : "org-warn"}`}>
                {p.has_guests && p.guests
                  ? groupLabel(roomsOccupancy(p.guests))
                  : p.books_room
                    ? [partyLabel(p), "falta a lista"].filter(Boolean).join(", ")
                    : "não disse se reserva quarto"}
              </span>
            </div>
            {p.guests?.map((r, i) => (
              <span key={i} className="org-names">
                Quarto {i + 1}: {r.guests.map((g) => (g.age != null ? `${g.name} (${g.age === 0 ? "bebê" : `${g.age}`})` : g.name)).join(", ")}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {riders.length > 0 && <p className="muted small">No quarto de outra pessoa: {riders.map((p) => p.name).join(", ")}.</p>}
      <div className="org-actions">
        {noList.length > 0 && (
          <a className="btn btn-whatsapp btn-block" href={whatsappUrl(guestsReminder())} target="_blank" rel="noreferrer">
            <BellRing size={16} /> Pedir as listas no WhatsApp ({noList.length})
          </a>
        )}
        {participants.some((p) => p.has_guests) && (
          <button className="btn btn-ghost btn-block" onClick={() => copy(guestListText(), "Lista de hóspedes copiada")}>
            <Copy size={16} /> Copiar lista de hóspedes
          </button>
        )}
      </div>

      <h3 className="org-sub">Cotações{trip.start_date ? ` para ${fmtDateRange(trip.start_date, trip.end_date)}` : ""}</h3>
      {!trip.start_date && <p className="muted small">Informe as datas da viagem em Ajustes para pedir as cotações.</p>}
      <ul className="org-quotes">
        {quotes.map(({ h, st, price }) => (
          <li key={h.id}>
            <button className="org-quote-row" onClick={() => go(`v/${trip.slug}/h/${h.id}`)}>
              <span>
                <strong>{h.name}</strong>
                <span className={`org-status ${st === "ok" ? "org-ok" : st === "other-dates" ? "org-warn" : "org-muted"}`}>
                  {st === "ok" ? [price.main, price.sub].filter(Boolean).join(" · ") : st === "other-dates" ? "cotação de outras datas" : price.kind === "estimate" ? `sem cotação (estimativa ${price.main})` : "sem cotação"}
                </span>
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {missingQuotes > 0 && (
        <div className="org-actions">
          <button
            className="btn btn-ghost btn-block"
            onClick={() => copy(quoteRequestText({ trip, hotelName: "hotel", rooms: group.rooms }), "Pedido de cotação copiado")}
          >
            <Copy size={16} /> Copiar pedido de cotação
          </button>
          <p className="field-hint">Em cada hotel, o botão de WhatsApp já manda este pedido com o nome do hotel.</p>
        </div>
      )}

      <h3 className="org-sub">Votos por hotel</h3>
      <ul className="org-hotels">
        {byHotel.map((r) => (
          <li key={r.h.id}>
            <div className="org-hotel-top">
              <strong>{r.h.name}</strong>
              <span className="org-count">{plural(r.ps.length, "voto", "votos")}</span>
            </div>
            {r.ps.length > 0 ? (
              <span className="org-names">{r.ps.map((p) => p.name).join(", ")}</span>
            ) : (
              <span className="muted small">ninguém ainda</span>
            )}
          </li>
        ))}
      </ul>
      <p className="muted small">Cada pessoa tem um voto, reserve quarto ou não.</p>

      {invites.length > 0 && (
        <>
          <h3 className="org-sub">Convidados por e-mail</h3>
          <ul className="org-invites">
            {invites.map((i) => {
              const st = statusOf(i.participant_id);
              return (
                <li key={i.id}>
                  <div>
                    <span className="org-email">{i.email}</span>
                    <span className={`org-status org-${st.tone}`}>{st.label}</span>
                  </div>
                  <button className="icon-btn" aria-label={`Tirar ${i.email} dos convidados`} onClick={() => removeInvite(i.id, i.email)}>
                    <X size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="org-actions">
        {pendingEmails.length > 0 && (
          <button className="btn btn-primary btn-block" onClick={remindByEmail} disabled={busy}>
            {busy ? <Spinner /> : <Mail size={16} />} Lembrar por e-mail quem falta ({pendingEmails.length})
          </button>
        )}
        {(joinedPending.length > 0 || invitesPending.length > 0) && (
          <a
            className="btn btn-whatsapp btn-block"
            href={whatsappUrl(`${reminderMessage(bundle, joinedPending.map((p) => p.name.split(" ")[0]))}\n${url}`)}
            target="_blank"
            rel="noreferrer"
          >
            <BellRing size={16} /> Lembrete no WhatsApp
          </a>
        )}
        <button className="btn btn-ghost btn-block" onClick={copySummary}>
          <MessageCircle size={16} /> Copiar resumo da votação
        </button>
      </div>
    </div>
  );
}
