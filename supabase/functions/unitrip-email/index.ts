// Edge Function: e-mails do UniTrip, enviados pelo Gmail (SMTP com senha de app).
// POST { slug, token, kind: "organizer_link" }               -> manda o link de organizador para o próprio organizador
// POST { slug, token, kind: "invites", invite_ids, message? } -> manda o convite para votar aos convidados escolhidos
// POST { slug, email, kind: "organizer_recover" }            -> organizador perdeu o link: se o e-mail for o dele,
//                                                               manda o link de organizador para esse mesmo e-mail
// As duas primeiras só o organizador (participante admin) pode chamar. Segredos: GMAIL_USER e GMAIL_APP_PASSWORD.
// Sem os segredos, responde 503 com { configured: false } e o app abre o e-mail do celular no lugar.
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Limites para o link do organizador vazado não virar fonte de spam (o Gmail aceita ~500/dia).
const RECIPIENTS_PER_TRIP_PER_DAY = 80;
const RECIPIENTS_GLOBAL_PER_DAY = 400;
const ORGANIZER_LINK_PER_TRIP_PER_DAY = 5;

const APP_URL = (Deno.env.get("UNITRIP_APP_URL") || "https://tiagonbc.github.io/unitrip/").replace(/#.*$/, "");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Texto de uma linha para assunto/nome (sem quebras que permitam injetar cabeçalhos). */
const oneLine = (s: string, max = 120) => s.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function layout(title: string, bodyHtml: string, button: { label: string; url: string }, footer: string) {
  return `<!doctype html><html><body style="margin:0;background:#f6efe4;font-family:Arial,Helvetica,sans-serif;color:#1f2a2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6efe4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px 24px">
<tr><td style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#0e7c86;font-weight:bold">UniTrip</td></tr>
<tr><td style="font-size:22px;font-weight:bold;padding:6px 0 14px">${esc(title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.55">${bodyHtml}</td></tr>
<tr><td style="padding:22px 0 8px"><a href="${esc(button.url)}" style="display:inline-block;background:#ff6b57;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 22px;border-radius:12px;font-size:16px">${esc(button.label)}</a></td></tr>
<tr><td style="font-size:12px;color:#6b7478;padding-top:6px;word-break:break-all">Se o botão não abrir, copie: ${esc(button.url)}</td></tr>
<tr><td style="font-size:12px;color:#6b7478;padding-top:18px;border-top:1px solid #eee;margin-top:18px">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let body: { slug?: string; token?: string; email?: string; kind?: string; invite_ids?: string[]; message?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo inválido" }, 400);
  }
  const { slug, token, kind } = body;
  const recover = kind === "organizer_recover";
  const askedEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!slug || (recover ? !askedEmail : !token) || (kind !== "organizer_link" && kind !== "invites" && !recover)) {
    return json({ error: "Faltam dados (slug, token ou e-mail, kind)" }, 400);
  }
  // A recuperação manda o mesmo e-mail do link de organizador e divide o mesmo limite diário.
  const mode: "organizer_link" | "invites" = recover ? "organizer_link" : (kind as "organizer_link" | "invites");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const cols = "id, name, email, token, is_admin, trip_id, unitrip_trips!inner(slug, title, destination)";
  let me;
  if (recover) {
    // O link só vai para o e-mail já cadastrado do organizador; quem pede não recebe o token.
    const { data: admins } = await db
      .from("unitrip_participants")
      .select(cols)
      .eq("is_admin", true)
      .eq("unitrip_trips.slug", slug)
      .limit(5);
    me = (admins ?? []).find((a) => a.email.toLowerCase() === askedEmail) ?? null;
    if (!me) return json({ error: "Este e-mail não é de quem organiza esta votação." }, 404);
  } else {
    ({ data: me } = await db.from("unitrip_participants").select(cols).eq("token", token).eq("unitrip_trips.slug", slug).maybeSingle());
    if (!me || !me.is_admin) return json({ error: "Só quem criou a votação pode mandar e-mails." }, 403);
  }
  const trip = me.unitrip_trips as unknown as { slug: string; title: string; destination: string | null };

  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) {
    return json({ error: "O envio de e-mail ainda não foi configurado.", configured: false }, 503);
  }

  // Destinatários
  let to: string;
  let bcc: string[] = [];
  let inviteIds: string[] = [];
  if (mode === "organizer_link") {
    to = me.email;
  } else {
    const ids = (Array.isArray(body.invite_ids) ? body.invite_ids : []).filter((x) => typeof x === "string").slice(0, 100);
    if (!ids.length) return json({ error: "Escolha pelo menos um convidado." }, 400);
    const { data: invites } = await db.from("unitrip_invites").select("id, email").eq("trip_id", me.trip_id).in("id", ids);
    if (!invites?.length) return json({ error: "Convidados não encontrados." }, 404);
    to = me.email; // o organizador recebe uma cópia; convidados vão em cópia oculta
    bcc = invites.map((i) => i.email);
    inviteIds = invites.map((i) => i.id);
  }
  const recipients = 1 + bcc.length;

  // Limites
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const [{ data: tripLog }, { data: allLog }] = await Promise.all([
    db.from("unitrip_email_log").select("kind, recipients").eq("trip_id", me.trip_id).eq("ok", true).gte("created_at", dayAgo),
    db.from("unitrip_email_log").select("recipients").eq("ok", true).gte("created_at", dayAgo),
  ]);
  const tripCount = (tripLog ?? []).reduce((a, r) => a + (r.recipients ?? 0), 0);
  const globalCount = (allLog ?? []).reduce((a, r) => a + (r.recipients ?? 0), 0);
  if (mode === "organizer_link" && (tripLog ?? []).filter((r) => r.kind === "organizer_link").length >= ORGANIZER_LINK_PER_TRIP_PER_DAY) {
    return json({ error: "O link já foi enviado várias vezes hoje. Confira sua caixa de entrada e o spam." }, 429);
  }
  if (tripCount + recipients > RECIPIENTS_PER_TRIP_PER_DAY || globalCount + recipients > RECIPIENTS_GLOBAL_PER_DAY) {
    return json({ error: "Limite diário de e-mails atingido. Use o WhatsApp ou tente amanhã." }, 429);
  }

  const voteUrl = `${APP_URL}#/v/${trip.slug}`;
  const title = oneLine(trip.title, 100);
  const organizer = oneLine(me.name, 60);
  let subject: string;
  let html: string;
  let text: string;

  if (mode === "organizer_link") {
    const adminUrl = `${voteUrl}?k=${me.token}`;
    subject = `Seu link de organizador: ${title}`;
    html = layout(
      `Guarde este link, ${organizer.split(" ")[0]}`,
      `Você criou a votação <strong>${esc(title)}</strong>${trip.destination ? ` (${esc(oneLine(trip.destination, 80))})` : ""}.<br><br>
O botão abaixo abre a votação <strong>como organizador</strong> em qualquer celular ou computador: adicionar hotéis, ver quem votou e encerrar a votação.<br><br>
<strong>Não encaminhe este e-mail.</strong> Para convidar a família, use o link de votação:<br><a href="${esc(voteUrl)}">${esc(voteUrl)}</a>${recover ? "<br><br>Alguém pediu este link agora na tela de entrada da votação. Se não foi você, é só ignorar: o link só chega para o seu e-mail." : ""}`,
      { label: "Abrir como organizador", url: adminUrl },
      "Você recebeu este e-mail porque criou uma votação no UniTrip.",
    );
    text = `Você criou a votação "${title}" no UniTrip.\n\nLink de organizador (só para você, não encaminhe):\n${adminUrl}\n\nLink para convidar a família:\n${voteUrl}\n`;
  } else {
    const msg = typeof body.message === "string" ? body.message.trim().slice(0, 1000) : "";
    subject = `${organizer} quer sua opinião: hotel da viagem ${title}`;
    html = layout(
      `Vote no hotel: ${title}`,
      `${msg ? `${esc(msg).replace(/\n/g, "<br>")}<br><br>` : ""}<strong>${esc(organizer)}</strong> está organizando a viagem <strong>${esc(title)}</strong>${trip.destination ? ` para ${esc(oneLine(trip.destination, 80))}` : ""} e quer saber qual hotel você prefere.<br><br>
É rápido: abra o link, veja as fotos e os detalhes de cada opção e vote. Não precisa criar conta, só informar <strong>nome e e-mail</strong>. Depois do voto, diga quem vai em cada quarto (nome de cada hóspede e idade das crianças).`,
      { label: "Ver hotéis e votar", url: voteUrl },
      `Convite enviado por ${esc(organizer)} pelo UniTrip. Responda este e-mail para falar com quem organiza.`,
    );
    text = `${msg ? msg + "\n\n" : ""}${organizer} está organizando a viagem "${title}" e quer saber qual hotel você prefere.\n\nVeja as opções e vote (só nome e e-mail; depois diga quem vai em cada quarto):\n${voteUrl}\n`;
  }

  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: { name: "UniTrip", address: user },
      to,
      bcc: bcc.length ? bcc : undefined,
      replyTo: mode === "invites" ? { name: organizer, address: me.email } : undefined,
      subject,
      text,
      html,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`[email ${slug}] falhou: ${msg}`);
    await db.from("unitrip_email_log").insert({ trip_id: me.trip_id, kind: mode, recipients, ok: false });
    const auth = /Invalid login|Username and Password not accepted|535/i.test(msg);
    return json({ error: auth ? "O Gmail recusou a senha de app. Confira os segredos GMAIL_USER e GMAIL_APP_PASSWORD." : "Não deu para enviar o e-mail agora." }, 502);
  }

  await db.from("unitrip_email_log").insert({ trip_id: me.trip_id, kind: mode, recipients, ok: true });
  if (inviteIds.length) {
    const { data: rows } = await db.from("unitrip_invites").select("id, send_count").in("id", inviteIds);
    await Promise.all(
      (rows ?? []).map((r) =>
        db.from("unitrip_invites").update({ last_sent_at: new Date().toISOString(), send_count: (r.send_count ?? 0) + 1 }).eq("id", r.id)
      ),
    );
  }
  return json({ ok: true, sent: recipients });
});
