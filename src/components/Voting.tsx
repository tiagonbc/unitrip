import { BedDouble, Check, Copy, Heart, HeartOff, Mail, MessageCircle, Plus, Share2, Trash2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, EmailNotConfigured, isOrganizerEmail } from "../lib/api";
import { coverOf, deadlineInfo, plural, shareUrl } from "../lib/format";
import { defaultInviteMessage, mailtoUrl, parseEmails, plainText, whatsappUrl } from "../lib/invite";
import { lastIdentity, saveIdentity } from "../lib/store";
import type { Hotel, Room, TripBundle } from "../lib/types";
import { Field, SafeImg, Sheet, Spinner, useToast } from "./ui";

type DraftGuest = { name: string; child: boolean; age: string };
type DraftRoom = { guests: DraftGuest[] };

/** Lista salva -> rascunho editável (na primeira vez, um quarto com a própria pessoa). */
function toDraft(rooms: Room[] | null | undefined, firstName: string): DraftRoom[] {
  if (rooms?.length) {
    return rooms.map((r) => ({ guests: r.guests.map((g) => ({ name: g.name, child: g.age != null, age: g.age != null ? String(g.age) : "" })) }));
  }
  return [{ guests: [{ name: firstName, child: false, age: "" }] }];
}

function fromDraft(d: DraftRoom[]): { rooms: Room[]; error: string | null } {
  const rooms: Room[] = [];
  for (const [i, r] of d.entries()) {
    const guests = [];
    for (const g of r.guests) {
      const name = g.name.trim().replace(/\s+/g, " ");
      if (!name) return { rooms, error: `Escreva o nome de cada hóspede do quarto ${i + 1}.` };
      if (g.child && g.age === "") return { rooms, error: `Diga a idade de ${name}: os hotéis cobram criança por idade.` };
      guests.push({ name, age: g.child ? Number(g.age) : null });
    }
    if (guests.length) rooms.push({ guests });
  }
  if (!rooms.length) return { rooms, error: "Coloque pelo menos um quarto com um hóspede." };
  return { rooms, error: null };
}

const AGE_OPTIONS = Array.from({ length: 18 }, (_, a) => ({ value: String(a), label: a === 0 ? "menos de 1 ano" : a === 1 ? "1 ano" : `${a} anos` }));

/** Quem dorme em cada quarto: nome de cada hóspede e, se for criança, a idade. */
function GuestsEditor({ value, onChange }: { value: DraftRoom[]; onChange: (v: DraftRoom[]) => void }) {
  const setRoom = (ri: number, room: DraftRoom) => onChange(value.map((r, i) => (i === ri ? room : r)));
  const setGuest = (ri: number, gi: number, patch: Partial<DraftGuest>) =>
    setRoom(ri, { guests: value[ri].guests.map((g, i) => (i === gi ? { ...g, ...patch } : g)) });
  return (
    <div className="rooms-editor">
      {value.map((room, ri) => (
        <fieldset key={ri} className="room-card">
          <legend className="room-head">
            <BedDouble size={16} aria-hidden /> <strong>Quarto {ri + 1}</strong>
            <span className="muted small">{plural(room.guests.length, "hóspede", "hóspedes")}</span>
            {value.length > 1 && (
              <button type="button" className="icon-btn" aria-label={`Tirar o quarto ${ri + 1}`} onClick={() => onChange(value.filter((_, i) => i !== ri))}>
                <Trash2 size={16} />
              </button>
            )}
          </legend>
          {room.guests.map((g, gi) => (
            <div key={gi} className="guest-row">
              <div className="guest-line">
                <input
                  value={g.name}
                  onChange={(e) => setGuest(ri, gi, { name: e.target.value })}
                  placeholder={ri === 0 && gi === 0 ? "Seu nome" : "Nome do hóspede"}
                  aria-label={`Nome do hóspede ${gi + 1} do quarto ${ri + 1}`}
                  maxLength={80}
                  autoComplete="off"
                />
                {room.guests.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Tirar ${g.name || "hóspede"} do quarto ${ri + 1}`}
                    onClick={() => setRoom(ri, { guests: room.guests.filter((_, i) => i !== gi) })}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="guest-kid">
                <label>
                  <input type="checkbox" checked={g.child} onChange={(e) => setGuest(ri, gi, { child: e.target.checked, age: e.target.checked ? g.age : "" })} />
                  Criança
                </label>
                {g.child && (
                  <select value={g.age} onChange={(e) => setGuest(ri, gi, { age: e.target.value })} aria-label={`Idade de ${g.name || "criança"}`}>
                    <option value="">Idade…</option>
                    {AGE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          ))}
          {room.guests.length < 12 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRoom(ri, { guests: [...room.guests, { name: "", child: false, age: "" }] })}>
              <Plus size={16} aria-hidden /> Hóspede neste quarto
            </button>
          )}
        </fieldset>
      ))}
      {value.length < 20 && (
        <button type="button" className="btn btn-outline btn-block" onClick={() => onChange([...value, { guests: [{ name: "", child: false, age: "" }] }])}>
          <Plus size={16} aria-hidden /> Outro quarto
        </button>
      )}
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
  const [busy, setBusy] = useState(false);
  // E-mail do organizador digitado no link comum: o app não entrega o acesso, oferece mandar o link por e-mail.
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [recover, setRecover] = useState<"idle" | "sending" | "sent" | "off">("idle");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.join(slug, name.trim(), email.trim(), { rooms: null, people: null });
      saveIdentity(name.trim(), email.trim());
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
          Para votar em <strong>{tripTitle}</strong> não precisa criar conta: só nome e e-mail. Já entrou antes? Use o mesmo e-mail para recuperar seu voto.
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
        <p className="field-hint">Cada pessoa tem um voto. Se você reserva quarto, depois diz quem dorme nele.</p>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Entrar e votar
        </button>
      </form>
    </Sheet>
  );
}

/**
 * Depois do voto: "Você é quem reserva o quarto?". O voto é de cada pessoa; a lista de quem dorme
 * em cada quarto fica só com quem reserva, para o mesmo quarto não ser contado duas vezes.
 */
export function GuestsSheet({
  open,
  onClose,
  bundle,
  token,
  onDone,
  afterVote = false,
}: {
  open: boolean;
  onClose: () => void;
  bundle: TripBundle;
  token: string;
  onDone: () => void;
  afterVote?: boolean;
}) {
  const toast = useToast();
  const me = bundle.me;
  const [name, setName] = useState(me?.name ?? "");
  const [draft, setDraft] = useState<DraftRoom[]>(() => toDraft(me?.guests, me?.name ?? ""));
  const [step, setStep] = useState<"ask" | "list">("ask");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && me) {
      setName(me.name);
      setDraft(toDraft(me.guests, me.name));
      setStep(me.books_room || me.guests ? "list" : "ask");
    }
    // Só ao abrir: não apaga o que a pessoa digita quando a votação atualiza.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!me) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { rooms, error } = fromDraft(draft);
    if (error) return toast(error, "error");
    setBusy(true);
    try {
      const r = await api.setGuests(token, rooms);
      if (name.trim() && name.trim() !== me.name) await api.updateMe(token, name.trim(), { rooms: r.rooms, people: r.people });
      saveIdentity(name.trim() || me.name, me.email);
      toast(afterVote ? "Pronto! Lista do seu quarto enviada" : "Lista de hóspedes atualizada");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const yesBooking = () => {
    setStep("list");
    // Guarda o "sim" já: se a pessoa deixar a lista para depois, o aviso pede só a lista.
    api.setBooksRoom(token, true).catch(() => {});
  };

  const notBooking = async () => {
    if (me.guests && !window.confirm("Apagar a lista de hóspedes que você mandou? Você continua com o seu voto.")) return;
    setBusy(true);
    try {
      await api.setBooksRoom(token, false);
      toast(afterVote ? "Pronto! Seu voto está contado." : "Certo: você vai no quarto de outra pessoa.");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const title = afterVote ? "Voto registrado!" : step === "ask" ? "Seu quarto" : "Quem dorme no seu quarto";

  if (step === "ask")
    return (
      <Sheet open={open} onClose={onClose} title={title}>
        <div className="form compact">
          <p className="room-ask">Você é quem reserva o quarto?</p>
          <p className="muted">
            Cada pessoa tem um voto. Quem reserva o quarto diz quem dorme nele, para o mesmo quarto não ser contado duas vezes.
          </p>
          <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={yesBooking}>
            <BedDouble size={18} /> Sim, eu reservo
          </button>
          <button type="button" className="btn btn-outline btn-lg btn-block" disabled={busy} onClick={notBooking}>
            {busy ? <Spinner /> : <Users size={18} />} Não, vou no quarto de outra pessoa
          </button>
          {afterVote && (
            <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
              Respondo depois
            </button>
          )}
        </div>
      </Sheet>
    );

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <form className="form compact" onSubmit={submit}>
        <p className="muted">
          Diga quem dorme no quarto que você reserva (ou nos quartos, se for mais de um), com a idade das crianças. É com isso que{" "}
          {bundle.trip.start_date ? "o organizador pede o preço" : "o organizador vai pedir o preço"} aos hotéis.
        </p>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
        </Field>
        <GuestsEditor value={draft} onChange={setDraft} />
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Salvar lista de hóspedes
        </button>
        {afterVote && (
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
            Faço depois
          </button>
        )}
        <button type="button" className="text-btn room-switch" disabled={busy} onClick={notBooking}>
          Não reservo quarto: vou no de outra pessoa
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
  onCleared,
}: {
  hotel: Hotel | null;
  bundle: TripBundle;
  token: string;
  onClose: () => void;
  onDone: () => void;
  /** Depois de tirar o voto. */
  onCleared?: () => void;
}) {
  const toast = useToast();
  const myVote = bundle.me ? bundle.votes.find((v) => v.participant_id === bundle.me!.id) : undefined;
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<"vote" | "clear" | null>(null);

  useEffect(() => {
    setComment(myVote && hotel && myVote.hotel_id === hotel.id ? (myVote.comment ?? "") : "");
  }, [hotel, myVote]);

  if (!hotel) return null;
  const previous = myVote && myVote.hotel_id !== hotel.id ? bundle.hotels.find((h) => h.id === myVote.hotel_id) : null;
  const mine = myVote?.hotel_id === hotel.id;
  const cover = coverOf(hotel);
  const deadline = deadlineInfo(bundle.trip);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("vote");
    try {
      await api.vote(token, hotel.id, comment.trim() || null);
      toast(mine ? "Comentário salvo" : `Voto registrado: ${hotel.name}`);
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };

  /** Mudou de ideia: tira o voto e pode votar de novo até o prazo. */
  const clear = async () => {
    setBusy("clear");
    try {
      await api.clearVote(token);
      toast(deadline && !deadline.passed ? `Voto retirado. Dá para votar de novo até ${deadline.day}.` : "Voto retirado. Dá para votar de novo quando quiser.");
      (onCleared ?? onClose)();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open onClose={onClose} title={mine ? "Seu voto" : "Confirmar voto"}>
      <form className="form compact" onSubmit={submit}>
        <div className="vote-target">
          {cover ? <SafeImg src={cover} alt="" className="vote-thumb" /> : <span className="vote-thumb">🏨</span>}
          <div>
            <strong>{hotel.name}</strong>
            {previous && <small>Seu voto atual é em {previous.name}. Ele será trocado.</small>}
            {mine && <small>Você votou neste hotel. Mudou de ideia? Tire o voto ou vote em outro.</small>}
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
        <button className="btn btn-coral btn-lg btn-block" disabled={!!busy}>
          {busy === "vote" ? <Spinner /> : <Heart size={18} fill="currentColor" />} {mine ? "Salvar comentário" : "Votar neste hotel"}
        </button>
        {mine && (
          <button type="button" className="btn btn-danger-ghost btn-block" disabled={!!busy} onClick={clear}>
            {busy === "clear" ? <Spinner /> : <HeartOff size={18} />} Tirar meu voto
          </button>
        )}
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
        <Field label="Mensagem" hint="Vai junto com o link. Quem recebe só informa nome e e-mail, e cada pessoa vota uma vez.">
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
