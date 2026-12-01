import { BellRing, ClipboardList, Mail, MessageCircle, X } from "lucide-react";
import { useState } from "react";
import { api, EmailNotConfigured } from "../lib/api";
import { plural, shareUrl } from "../lib/format";
import { mailtoUrl, partyLabel, plainText, reminderMessage, sumParty, whatsappUrl } from "../lib/invite";
import type { TripBundle } from "../lib/types";
import { Spinner, useToast } from "./ui";

/**
 * Só para quem organiza: totais de pessoas/quartos, votos por hotel com nomes,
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
  const votedParty = sumParty(voters);

  const byHotel = hotels
    .map((h) => {
      const ps = participants.filter((p) => voteOf(p.id)?.hotel_id === h.id);
      return { h, ps, party: sumParty(ps) };
    })
    .sort((a, b) => b.ps.length - a.ps.length || b.party.people - a.party.people);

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
      const extra = partyLabel({ rooms: r.party.rooms || null, people: r.party.people || null });
      lines.push(`${i + 1}. ${r.h.name}: ${plural(r.ps.length, "voto", "votos")}${names ? ` (${names})` : ""}${extra ? ` · ${extra}` : ""}`);
    });
    const missing = [...joinedPending.map((p) => p.name.split(" ")[0]), ...invitesPending.map((i) => i.email)];
    if (missing.length) lines.push(`Faltam: ${missing.join(", ")}`);
    lines.push(url);
    return lines.join("\n");
  };

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText());
      toast("Resumo copiado: cole no grupo da família");
    } catch {
      toast("Não deu para copiar", "error");
    }
  };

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
      {total.missing > 0 && (
        <p className="muted small">
          {plural(total.missing, "participante não informou", "participantes não informaram")} quartos e pessoas.
        </p>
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
              <>
                <span className="muted small">{partyLabel({ rooms: r.party.rooms || null, people: r.party.people || null }) ?? "quartos e pessoas não informados"}</span>
                <span className="org-names">{r.ps.map((p) => p.name).join(", ")}</span>
              </>
            ) : (
              <span className="muted small">ninguém ainda</span>
            )}
          </li>
        ))}
      </ul>
      {votedParty.people > 0 && (
        <p className="muted small">
          Quem já votou soma {partyLabel({ rooms: votedParty.rooms || null, people: votedParty.people || null })}.
        </p>
      )}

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
