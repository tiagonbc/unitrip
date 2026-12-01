import { Copy, KeyRound, Mail, Trash2 } from "lucide-react";
import { useState } from "react";
import { Avatar, Spinner, TopBar, useToast } from "../components/ui";
import { api, type TripInput } from "../lib/api";
import { organizerLink, organizerMailto, partyLabel, sendOrganizerLink } from "../lib/invite";
import { back, go } from "../lib/router";
import type { TripState } from "../lib/useTrip";
import { datesError, TripFields } from "./TripForm";

export function TripSettings({ state }: { state: TripState }) {
  const toast = useToast();
  const bundle = state.bundle!;
  const { trip, me, participants } = bundle;
  const [form, setForm] = useState<TripInput>({
    title: trip.title,
    destination: trip.destination,
    destinationLat: trip.destination_lat,
    destinationLng: trip.destination_lng,
    start: trip.start_date,
    end: trip.end_date,
    notes: trip.notes,
    pois: trip.pois ?? [],
  });
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);

  if (!me?.is_admin || !state.token) {
    go(`v/${trip.slug}`, { replace: true });
    return null;
  }
  const token = state.token;
  const adminLink = organizerLink(trip.slug, token);

  const emailLink = async () => {
    setSending(true);
    try {
      const how = await sendOrganizerLink(trip.slug, token);
      if (how === "sent") toast(`Link enviado para ${me.email}`);
      else window.location.href = organizerMailto({ slug: trip.slug, token, email: me.email, title: trip.title });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSending(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = datesError(form);
    if (bad) return toast(bad, "error");
    setBusy(true);
    try {
      await api.updateTrip(token, form);
      toast("Viagem atualizada");
      await state.changed();
      back(`v/${trip.slug}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const removePerson = async (id: string, name: string) => {
    if (!window.confirm(`Tirar ${name} da votação? O voto dessa pessoa será apagado.`)) return;
    try {
      await api.removeParticipant(token, id);
      toast(`${name} saiu da votação`);
      await state.changed();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div className="page">
      <TopBar title="Ajustes da votação" onBack={() => back(`v/${trip.slug}`)} />
      <form className="form" onSubmit={save}>
        <TripFields value={form} onChange={setForm} />
        <p className="muted small">
          Mudou os lugares importantes? Abra cada hotel e toque em "Atualizar mapa e distâncias" para recalcular os tempos de carro.
        </p>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Salvar viagem
        </button>
      </form>

      <section className="section card">
        <h2 className="section-title">Participantes ({participants.length})</h2>
        <ul className="who">
          {participants.map((p) => (
            <li key={p.id}>
              <Avatar id={p.id} name={p.name} size={36} />
              <div>
                <strong>
                  {p.name}
                  {p.is_admin && <span className="tag">organiza</span>}
                </strong>
                <span className="muted">{p.email}</span>
                {partyLabel(p) && <span className="who-party">{partyLabel(p)}</span>}
              </div>
              {p.id !== me.id && (
                <button className="icon-btn" aria-label={`Remover ${p.name}`} onClick={() => removePerson(p.id, p.name)}>
                  <Trash2 size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="section card">
        <h2 className="section-title">
          <KeyRound size={16} /> Seu acesso de organizador
        </h2>
        <p className="muted small">
          Guarde este link só para você: ele abre a votação já como organizador em outro celular ou computador. Não mande para a família.
        </p>
        <button
          className="btn btn-ghost btn-block"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(adminLink);
              toast("Link de organizador copiado");
            } catch {
              toast("Não deu para copiar", "error");
            }
          }}
        >
          <Copy size={16} /> Copiar link de organizador
        </button>
        <button className="btn btn-ghost btn-block" onClick={emailLink} disabled={sending}>
          {sending ? <Spinner /> : <Mail size={16} />} Mandar para meu e-mail
        </button>
        <p className="muted small who-email">Vai para {me.email}</p>
      </section>
    </div>
  );
}
