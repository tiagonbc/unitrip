// Convites e mensagens: textos para WhatsApp/e-mail e links mailto (plano B quando o e-mail automático não está configurado).
import { api, EmailNotConfigured } from "./api";
import { shareUrl, plural } from "./format";
import { setAdminLinkPending } from "./store";
import type { Participant, TripBundle } from "./types";

export function organizerLink(slug: string, token: string): string {
  return `${shareUrl(slug)}?k=${token}`;
}

/** Mensagem padrão do convite (o organizador pode editar antes de mandar). */
export function defaultInviteMessage(bundle: TripBundle): string {
  const { trip } = bundle;
  const where = trip.destination ? ` para ${trip.destination}` : "";
  return [
    `Oi! Estamos escolhendo o hotel da viagem *${trip.title}*${where}. 🏨`,
    "Veja as opções com fotos, mapa e preços e vote na sua preferida.",
    "É rápido e não precisa criar conta: só nome e e-mail. Cada pessoa vota uma vez; quem reserva quarto diz depois quem dorme nele.",
  ].join("\n");
}

/** Lembrete para quem ainda não votou. */
export function reminderMessage(bundle: TripBundle, names: string[]): string {
  const who = names.length ? `${names.join(", ")}, ` : "";
  return `${who}falta pouco! Ainda não recebemos seu voto no hotel da viagem *${bundle.trip.title}*. Leva 1 minuto:`;
}

/** WhatsApp usa *negrito*; no e-mail os asteriscos só atrapalham. */
export const plainText = (s: string) => s.replace(/\*([^*\n]+)\*/g, "$1");

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function mailtoUrl(o: { to?: string; bcc?: string[]; subject: string; body: string }): string {
  const q = [
    o.bcc?.length ? `bcc=${encodeURIComponent(o.bcc.join(","))}` : "",
    `subject=${encodeURIComponent(o.subject)}`,
    `body=${encodeURIComponent(o.body)}`,
  ].filter(Boolean);
  return `mailto:${o.to ? encodeURIComponent(o.to) : ""}?${q.join("&")}`;
}

/** Separa e-mails colados (vírgula, ponto e vírgula, espaço ou linha), sem repetir. */
export function parseEmails(text: string): { valid: string[]; invalid: string[] } {
  const parts = text.split(/[\s,;]+/).map((x) => x.trim().replace(/^<|>$/g, "").toLowerCase()).filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p)) {
      if (!valid.includes(p)) valid.push(p);
    } else invalid.push(p);
  }
  return { valid, invalid };
}

/** "2 quartos · 5 pessoas" (só o que foi informado). */
export function partyLabel(p: { rooms: number | null; people: number | null }): string | null {
  const bits = [
    p.rooms ? plural(p.rooms, "quarto", "quartos") : null,
    p.people ? plural(p.people, "pessoa", "pessoas") : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : null;
}

export function sumParty(list: Participant[]): { rooms: number; people: number; missing: number } {
  return list.reduce(
    (a, p) => ({ rooms: a.rooms + (p.rooms ?? 0), people: a.people + (p.people ?? 0), missing: a.missing + (p.rooms && p.people ? 0 : 1) }),
    { rooms: 0, people: 0, missing: 0 },
  );
}

export function organizerMailto(o: { slug: string; token: string; email: string; title: string }): string {
  return mailtoUrl({
    to: o.email,
    subject: `Meu link de organizador: ${o.title}`,
    body: `Link de organizador da votação "${o.title}" no UniTrip (só para mim, não encaminhar):
${organizerLink(o.slug, o.token)}

Link para convidar a família:
${shareUrl(o.slug)}
`,
  });
}

/**
 * Manda o link de organizador para o e-mail de quem organiza.
 * "sent": foi pelo servidor; "mailto": envio automático não configurado (a tela oferece o app de e-mail).
 */
export async function sendOrganizerLink(slug: string, token: string): Promise<"sent" | "mailto"> {
  try {
    await api.email({ slug, token, kind: "organizer_link" });
    setAdminLinkPending(slug, false);
    return "sent";
  } catch (err) {
    if (err instanceof EmailNotConfigured) {
      setAdminLinkPending(slug, true);
      return "mailto";
    }
    throw err;
  }
}
