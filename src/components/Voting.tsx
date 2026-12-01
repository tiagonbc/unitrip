import { Check, Copy, Heart, MessageCircle, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { coverOf, shareUrl } from "../lib/format";
import { lastIdentity, saveIdentity } from "../lib/store";
import type { Hotel, TripBundle } from "../lib/types";
import { Field, SafeImg, Sheet, Spinner, useToast } from "./ui";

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.join(slug, name.trim(), email.trim());
      saveIdentity(name.trim(), email.trim());
      onJoined(r.token);
      toast(`Bem-vindo(a), ${name.trim().split(" ")[0]}!`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Entrar na votação">
      <form className="form compact" onSubmit={submit}>
        <p className="muted">
          Para votar em <strong>{tripTitle}</strong>, diga quem é você. Já entrou antes? Use o mesmo e-mail para recuperar seu voto.
        </p>
        <Field label="Seu nome">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Ex.: Tia Ana" autoComplete="name" />
        </Field>
        <Field label="Seu e-mail">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="voce@email.com" autoComplete="email" inputMode="email" />
        </Field>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <Spinner />} Entrar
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
            placeholder="Ex.: pé na areia e tem clube infantil"
          />
        </Field>
        <button className="btn btn-coral btn-lg btn-block" disabled={busy}>
          {busy ? <Spinner /> : <Heart size={18} fill="currentColor" />} Votar neste hotel
        </button>
      </form>
    </Sheet>
  );
}

export function ShareSheet({ open, onClose, bundle }: { open: boolean; onClose: () => void; bundle: TripBundle }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const url = shareUrl(bundle.trip.slug);
  const text = `Vamos escolher o hotel da viagem "${bundle.trip.title}"? Veja as opções e vote: `;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast("Link copiado");
    } catch {
      toast("Não deu para copiar. Segure o link para copiar.", "error");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Convidar a família">
      <div className="form compact">
        <p className="muted">Mande este link. Cada pessoa entra com nome e e-mail e vota no hotel preferido.</p>
        <div className="share-link">
          <code>{url}</code>
          <button className="icon-btn" onClick={copy} aria-label="Copiar link">
            {copied ? <Check size={18} /> : <Copy size={18} />}
          </button>
        </div>
        <a className="btn btn-whatsapp btn-lg btn-block" href={`https://wa.me/?text=${encodeURIComponent(text + url)}`} target="_blank" rel="noreferrer">
          <MessageCircle size={18} /> Enviar no WhatsApp
        </a>
        {"share" in navigator && (
          <button
            className="btn btn-ghost btn-block"
            onClick={() => navigator.share({ title: bundle.trip.title, text, url }).catch(() => {})}
          >
            <Share2 size={18} /> Outros apps
          </button>
        )}
        <p className="code-hint">
          Código da votação: <strong>{bundle.trip.slug}</strong>
        </p>
      </div>
    </Sheet>
  );
}
