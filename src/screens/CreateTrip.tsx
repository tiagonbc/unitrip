import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Field, Spinner, TopBar, useToast } from "../components/ui";
import { PartyFields } from "../components/Voting";
import { api, type Party, type TripInput } from "../lib/api";
import { sendOrganizerLink } from "../lib/invite";
import { back, go } from "../lib/router";
import { lastIdentity, rememberTrip, saveIdentity } from "../lib/store";
import { emptyTrip, TripFields } from "./TripForm";

export function CreateTrip() {
  const toast = useToast();
  const me = lastIdentity();
  const [trip, setTrip] = useState<TripInput>(emptyTrip);
  const [name, setName] = useState(me.name);
  const [email, setEmail] = useState(me.email);
  const [party, setParty] = useState<Party>({ rooms: me.rooms ?? 1, people: me.people });
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip.title.trim()) return toast("Dê um nome para a viagem", "error");
    setBusy(true);
    try {
      const r = await api.createTrip({ ...trip, title: trip.title.trim() }, name.trim(), email.trim(), party);
      saveIdentity(name.trim(), email.trim(), party);
      rememberTrip(r.slug, { token: r.token, title: trip.title.trim(), destination: trip.destination });
      toast("Votação criada! Agora adicione os hotéis.");
      // Link de organizador por e-mail, sem segurar a navegação.
      sendOrganizerLink(r.slug, r.token)
        .then((how) => how === "sent" && toast(`Mandamos seu link de organizador para ${email.trim()}`, "info"))
        .catch(() => toast("Não deu para mandar o link por e-mail agora. Ele fica em Ajustes.", "error"));
      go(`v/${r.slug}/adicionar`, { replace: true });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <TopBar title="Nova votação" onBack={() => back("")} />
      <form className="form" onSubmit={submit}>
        <h1 className="page-title page-title-lg">Para onde vai a família?</h1>
        <div className="form-intro">
          <Sparkles size={18} />
          <p>Conte para onde vocês vão. Depois é só colar os links dos hotéis que o UniTrip pesquisa o resto.</p>
        </div>
        <TripFields value={trip} onChange={setTrip} />

        <h3 className="form-sub">Quem está criando</h3>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como a família te chama" required maxLength={80} autoComplete="name" />
        </Field>
        <Field label="Seu e-mail" hint="Mandamos para ele o seu link de organizador, para você não perder a votação.">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" required autoComplete="email" inputMode="email" />
        </Field>
        <PartyFields value={party} onChange={setParty} />
        <p className="field-hint">Quartos e pessoas do seu grupo (contando você).</p>

        <div className="sticky-cta">
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? <Spinner /> : null} Criar votação
          </button>
        </div>
      </form>
    </div>
  );
}
