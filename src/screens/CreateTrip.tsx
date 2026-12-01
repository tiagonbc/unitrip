import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Field, Spinner, TopBar, useToast } from "../components/ui";
import { api, type TripInput } from "../lib/api";
import { back, go } from "../lib/router";
import { lastIdentity, rememberTrip, saveIdentity } from "../lib/store";
import { emptyTrip, TripFields } from "./TripForm";

export function CreateTrip() {
  const toast = useToast();
  const me = lastIdentity();
  const [trip, setTrip] = useState<TripInput>(emptyTrip);
  const [name, setName] = useState(me.name);
  const [email, setEmail] = useState(me.email);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip.title.trim()) return toast("Dê um nome para a viagem", "error");
    setBusy(true);
    try {
      const r = await api.createTrip({ ...trip, title: trip.title.trim() }, name.trim(), email.trim());
      saveIdentity(name.trim(), email.trim());
      rememberTrip(r.slug, { token: r.token, title: trip.title.trim(), destination: trip.destination });
      toast("Votação criada! Agora adicione os hotéis.");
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
        <div className="form-intro">
          <Sparkles size={18} />
          <p>Conte para onde vocês vão. Depois é só colar os links dos hotéis que o UniTrip pesquisa o resto.</p>
        </div>
        <TripFields value={trip} onChange={setTrip} />

        <h3 className="form-sub">Quem está criando</h3>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como a família te chama" required maxLength={80} autoComplete="name" />
        </Field>
        <Field label="Seu e-mail" hint="Serve para você entrar de novo em outro celular. Não enviamos e-mails.">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" required autoComplete="email" inputMode="email" />
        </Field>

        <div className="sticky-cta">
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? <Spinner /> : null} Criar votação
          </button>
        </div>
      </form>
    </div>
  );
}
