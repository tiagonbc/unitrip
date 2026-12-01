import { BedDouble, Check, Copy, Heart, Mail, MessageCircle, Minus, Plus, Share2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { api, EmailNotConfigured, isOrganizerEmail, type Party } from "../lib/api";
import { coverOf, shareUrl } from "../lib/format";
import { defaultInviteMessage, mailtoUrl, parseEmails, plainText, whatsappUrl } from "../lib/invite";
import { lastIdentity, saveIdentity } from "../lib/store";
import type { Hotel, TripBundle } from "../lib/types";
import { Field, SafeImg, Sheet, Spinner, useToast } from "./ui";

/** Campo numérico com botões − e +, bom de usar no celular. */
function Stepper({
  label,
  icon,
  value,
  onChange,
  min = 1,
  max,
}: {
  label: string;
  icon: React.ReactNode;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max: number;
}) {
  const v = value ?? 0;
  return (
    <div className="field">
      <span className="field-label">
        {icon} {label}
      </span>
      <div className="stepper">
        <button type="button" className="icon-btn" aria-label={`Menos ${label.toLowerCase()}`} disabled={v <= min} onClick={() => onChange(Math.max(min, v - 1))}>
          <Minus size={18} />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value ?? ""}
          placeholder="–"
          aria-label={label}
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            onChange(Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null);
          }}
        />
        <button type="button" className="icon-btn" aria-label={`Mais ${label.toLowerCase()}`} disabled={v >= max} onClick={() => onChange(Math.min(max, Math.max(min, v + 1)))}>
          <Plus size={18} />
        </button>
      </div>
    </div>
  );
}

/** Quartos e pessoas do grupo de quem vota. */
export function PartyFields({ value, onChange }: { value: Party; onChange: (p: Party) => void }) {
  return (
    <div className="grid-2">
      <Stepper label="Quartos" icon={<BedDouble size={14} />} value={value.rooms} max={20} onChange={(rooms) => onChange({ ...value, rooms })} />
      <Stepper label="Pessoas" icon={<Users size={14} />} value={value.people} max={60} onChange={(people) => onChange({ ...value, people })} />
    </div>
  );
}

export function JoinSheet({
  open,
  onClose,
  slug,
  tripTitle,
  onJoined,
}: {
  open: boolean;
  onClose: () => void;
  slug: string;
  tripTitle: string;
  onJoined: (token: string) => void;
}) {
  const toast = useToast();
  const saved = lastIdentity();
  const [name, setName] = useState(saved.name);
  const [email, setEmail] = useState(saved.email);
  const [party, setParty] = useState<Party>({ rooms: saved.rooms ?? 1, people: saved.people });
  const [busy, setBusy] = useState(false);
  // E-mail do organizador digitado no link comum: o app não entrega o acesso, oferece mandar o link por e-mail.
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [recover, setRecover] = useState<"idle" | "sending" | "sent" | "off">("idle");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!party.rooms || !party.people) return toast("Diga quantos quartos e quantas pessoas", "error");
    setBusy(true);
    try {
      const r = await api.join(slug, name.trim(), email.trim(), party);
      saveIdentity(name.trim(), email.trim(), party);
      onJoined(r.token);
      toast(`Bem-vindo(a), ${name.trim().split(" ")[0]}!`);
    } catch (err) {
      if (isOrganizerEmail(err)) {
        setAdminEmail(email.trim());
        setRecover("idle");
      } else {
        toast(err instanceof Error ? err.message : String(err), "error");
      }
    } finally {
      setBusy(false);
    }
  };

  const sendAdminLink = async () => {
    if (!adminEmail) return;
    setRecover("sending");
    try {
      await api.email({ slug, email: adminEmail, kind: "organizer_recover" });
      setRecover("sent");
    } catch (err) {
      if (err instanceof EmailNotConfigured) return setRecover("off");
      setRecover("idle");
      toast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Entrar na votação">
      <form className="form compact" onSubmit={submit}>
        <p className="muted">
          Para votar em <strong>{tripTitle}</strong> não precisa criar conta. Já entrou antes? Use o mesmo e-mail para recuperar seu voto.
        </p>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Ex.: Tia Ana" autoComplete="name" />
        </Field>
        <Field label="Seu e-mail">
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setAdminEmail(null);
            }}
            required
            placeholder="voce@email.com"
            autoComplete="email"
            inputMode="email"
          />
        </Field>
        {adminEmail && (
          <div className="join-admin" role="alert">
            <strong>Este e-mail é de quem organiza a votação</strong>
            <span>
              Por este link entra só a família. Para entrar como organizador, abra o link de organizador que chegou no seu e-mail quando a
              votação foi criada.
            </span>
            {recover === "sent" ? (
              <span className="join-admin-ok">
                <Check size={16} aria-hidden /> Link enviado para {adminEmail}. Confira também a caixa de spam.
              </span>
            ) : recover === "off" ? (
              <span>O envio automático de e-mail ainda não está ligado. Procure o link de organizador no seu e-mail ou nas suas mensagens.</span>
            ) : (
              <button type="button" className="btn btn-ghost btn-block" disabled={recover === "sending"} onClick={sendAdminLink}>
                {recover === "sending" ? <Spinner /> : <Mail size={16} aria-hidden />} Mandar o link para este e-mail
              </button>
            )}
          </div>
        )}
        <PartyFields value={party} onChange={setParty} />
        <p className="field-hint">Quantos quartos seu grupo precisa e quantas pessoas vão com você (contando você).</p>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Entrar e votar
        </button>
      </form>
    </Sheet>
  );
}

/** Editar os próprios dados (nome, quartos, pessoas). */
export function PartySheet({
  open,
  onClose,
  bundle,
  token,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  bundle: TripBundle;
  token: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const me = bundle.me;
  const [name, setName] = useState(me?.name ?? "");
  const [party, setParty] = useState<Party>({ rooms: me?.rooms ?? null, people: me?.people ?? null });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && me) {
      setName(me.name);
      setParty({ rooms: me.rooms, people: me.people });
    }
  }, [open, me]);

  if (!me) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.updateMe(token, name.trim(), party);
      saveIdentity(name.trim(), me.email, party);
      toast("Dados atualizados");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Seus dados">
      <form className="form compact" onSubmit={submit}>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
        </Field>
        <PartyFields value={party} onChange={setParty} />
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Salvar
        </button>
      </form>
    </Sheet>
  );
}

export function VoteSheet({
  hotel,
  bundle,
  token,
  onClose,
  onDone,
}: {
  hotel: Hotel | null;
  bundle: TripBundle;
  token: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const myVote = bundle.me ? bundle.votes.find((v) => v.participant_id === bundle.me!.id) : undefined;
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setComment(myVote && hotel && myVote.hotel_id === hotel.id ? (myVote.comment ?? "") : "");
  }, [hotel, myVote]);

  if (!hotel) return null;
  const previous = myVote && myVote.hotel_id !== hotel.id ? bundle.hotels.find((h) => h.id === myVote.hotel_id) : null;
  const cover = coverOf(hotel);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.vote(token, hotel.id, comment.trim() || null);
      toast(`Voto registrado: ${hotel.name}`);
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Confirmar voto">
      <form className="form compact" onSubmit={submit}>
        <div className="vote-target">
          {cover ? <SafeImg src={cover} alt="" className="vote-thumb" /> : <span className="vote-thumb">🏨</span>}
          <div>
            <strong>{hotel.name}</strong>
            {previous && <small>Seu voto atual é em {previous.name}. Ele será trocado.</small>}
          </div>
        </div>
        <Field label="Por que esse? (opcional)">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Ex.: tem lagoa e pensão completa"
          />
        </Field>
        <button className="btn btn-coral btn-lg btn-block" disabled={busy}>
          {busy ? <Spinner /> : <Heart size={18} fill="currentColor" />} Votar neste hotel
        </button>
      </form>
    </Sheet>
  );
}

export function ShareSheet({
  open,
  onClose,
  bundle,
  token,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  bundle: TripBundle;
  token: string | null;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState(() => defaultInviteMessage(bundle));
  const [emails, setEmails] = useState("");
  const [sending, setSending] = useState(false);
  const url = shareUrl(bundle.trip.slug);
  const isAdmin = !!bundle.me?.is_admin && !!token;
  const fullText = `${message.trim()}\n\n${url}`;

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast(`${what} copiado`);
    } catch {
      toast("Não deu para copiar. Segure o texto para copiar.", "error");
    }
  };

  const sendEmails = async () => {
    if (!token) return;
    const { valid, invalid } = parseEmails(emails);
    if (!valid.length) return toast(invalid.length ? `E-mail inválido: ${invalid[0]}` : "Digite pelo menos um e-mail", "error");
    setSending(true);
    try {
      const r = await api.addInvites(token, valid);
      try {
        const sent = await api.email({ slug: bundle.trip.slug, token, kind: "invites", invite_ids: r.ids, message: plainText(message.trim()) });
        toast(`Convite enviado para ${sent.sent - 1} ${sent.sent - 1 === 1 ? "pessoa" : "pessoas"} (você recebeu uma cópia)`);
      } catch (err) {
        if (!(err instanceof EmailNotConfigured)) throw err;
        // Plano B: abre o app de e-mail do celular com tudo preenchido.
        window.location.href = mailtoUrl({
          bcc: valid,
          subject: `Vote no hotel da viagem ${bundle.trip.title}`,
          body: plainText(fullText),
        });
        toast("Abrindo seu e-mail com o convite pronto: é só tocar em Enviar.");
      }
      setEmails("");
      if (invalid.length) toast(`Ignorados (inválidos): ${invalid.join(", ")}`, "error");
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Convidar para votar">
      <div className="form compact">
        <Field label="Mensagem" hint="Vai junto com o link. Quem recebe só informa nome, e-mail, quartos e pessoas.">
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={1000} />
        </Field>
        <a className="btn btn-whatsapp btn-lg btn-block" href={whatsappUrl(fullText)} target="_blank" rel="noreferrer">
          <MessageCircle size={18} /> Enviar no WhatsApp
        </a>
        <div className="share-link">
          <code>{url}</code>
          <button className="icon-btn" onClick={() => copy(url, "Link")} aria-label="Copiar link">
            {copied ? <Check size={18} /> : <Copy size={18} />}
          </button>
        </div>
        <div className="grid-2">
          <button className="btn btn-ghost" onClick={() => copy(fullText, "Mensagem")}>
            <Copy size={16} /> Copiar mensagem
          </button>
          {"share" in navigator ? (
            <button className="btn btn-ghost" onClick={() => navigator.share({ title: bundle.trip.title, text: message.trim(), url }).catch(() => {})}>
              <Share2 size={16} /> Outros apps
            </button>
          ) : (
            <span />
          )}
        </div>

        {isAdmin && (
          <div className="invite-mail">
            <h3 className="form-sub">
              <Mail size={17} /> Convidar por e-mail
            </h3>
            <Field label="E-mails dos convidados" hint="Separe por vírgula ou um por linha. Você acompanha quem já votou na aba Resultado.">
              <textarea
                value={emails}
                onChange={(e) => setEmails(e.target.value)}
                rows={3}
                placeholder={"tia.ana@gmail.com, primo.joao@hotmail.com"}
                inputMode="email"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </Field>
            <button className="btn btn-primary btn-block" onClick={sendEmails} disabled={sending || !emails.trim()}>
              {sending ? <Spinner /> : <Mail size={16} />} Enviar convites por e-mail
            </button>
            {bundle.invites.length > 0 && (
              <p className="muted small">
                {bundle.invites.length} {bundle.invites.length === 1 ? "convidado" : "convidados"} por e-mail até agora.
              </p>
            )}
          </div>
        )}
        <p className="code-hint">
          Código da votação: <strong>{bundle.trip.slug}</strong>
        </p>
      </div>
    </Sheet>
  );
}
