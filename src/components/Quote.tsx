// Preço e disponibilidade de um hotel: cotação registrada, link do sistema de reservas com as datas
// e o grupo da viagem, e o pedido de cotação pelo WhatsApp do hotel.
import { CalendarCheck, ExternalLink, MessageCircle, Pencil, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import {
  availabilityUrl,
  boardLabel,
  cleanPhone,
  dateBR,
  fmtBRL,
  groupCheckLabel,
  groupLabel,
  hotelWhatsappUrl,
  mealPlan,
  priceLabel,
  quoteRequestText,
  quoteState,
  tripRooms,
} from "../lib/booking";
import { fmtDateRange, nights, plural, safeHref } from "../lib/format";
import type { Hotel, Quote, QuoteSource, TripBundle } from "../lib/types";
import { Field, Sheet, Spinner, useToast } from "./ui";

const SOURCES: { value: QuoteSource; label: string }[] = [
  { value: "whatsapp", label: "WhatsApp do hotel" },
  { value: "site", label: "Site de reservas do hotel" },
  { value: "telefone", label: "Telefone" },
  { value: "email", label: "E-mail" },
  { value: "planilha", label: "Planilha da família" },
  { value: "outro", label: "Outro" },
];
const SOURCE_LABEL = Object.fromEntries(SOURCES.map((s) => [s.value, s.label])) as Record<QuoteSource, string>;

/** "R$ 4.500,00", "4500", "4.500" → 4500 */
export function parseBRL(s: string): number | null {
  let t = s.replace(/R\$|\s/gi, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}
const moneyText = (n: number | null | undefined) => (n != null ? String(n).replace(".", ",") : "");
const today = () => new Date().toLocaleDateString("sv-SE");

/** Seção "Preço e disponibilidade" do detalhe do hotel. */
export function PriceBox({ hotel, bundle, token, onChanged }: { hotel: Hotel; bundle: TripBundle; token: string | null; onChanged: () => void }) {
  const { trip } = bundle;
  const isAdmin = !!bundle.me?.is_admin && !!token;
  const [editing, setEditing] = useState(false);
  const { rooms } = tripRooms(bundle.group);
  const q = hotel.data.quote;
  const st = quoteState(q, trip);
  const price = priceLabel(hotel, trip);
  const gc = groupCheckLabel(q?.group);
  const board = boardLabel(hotel);
  const avail = availabilityUrl(hotel.data.booking, trip, rooms);
  const wa = hotel.data.booking?.whatsapp
    ? hotelWhatsappUrl(hotel.data.booking.whatsapp, quoteRequestText({ trip, hotelName: hotel.name, rooms, meals: hotel.data.meals }))
    : null;
  const dates = fmtDateRange(trip.start_date, trip.end_date);
  const group = groupLabel(rooms);

  return (
    <section className="d-sec">
      <h2 className="section-title">Preço e disponibilidade</h2>
      <div className={`quote-box quote-${price.kind}`}>
        <div className="quote-main">
          <strong>{price.main}</strong>
          {price.sub && <span>{price.sub}</span>}
        </div>
        {board && (
          <p className={`quote-board quote-board-${board.plan}`}>
            {board.text}
            {board.fullBoard && <strong>{board.fullBoard}</strong>}
            {board.fullBoard && q?.fullBoard?.roomNight != null && q.fullBoard.note && <span>{q.fullBoard.note}</span>}
          </p>
        )}
        {gc && (
          <p className={`quote-group quote-group-${gc.tone}`}>
            {gc.text}
            {q?.group?.note && <span>{q.group.note}</span>}
            {q?.group?.checkedAt && <small>Conferido em {dateBR(q.group.checkedAt)}</small>}
          </p>
        )}
        {q && st !== "none" && (
          <ul className="quote-facts">
            {q.roomNight != null && q.total != null && (
              <li>
                Total informado para o grupo: {fmtBRL(q.total)}
                {nights(q.checkIn, q.checkOut) ? ` (${plural(nights(q.checkIn, q.checkOut)!, "noite", "noites")})` : ""}
              </li>
            )}
            {q.includes && <li>Inclui: {q.includes}</li>}
            {q.available === true && <li className="quote-ok">O hotel confirmou vaga</li>}
            {q.available === false && <li className="quote-bad">O hotel disse que não tem vaga</li>}
            {q.note && <li>{q.note}</li>}
            <li className="muted small">
              {[q.source ? SOURCE_LABEL[q.source] : null, q.quotedAt ? `cotado em ${dateBR(q.quotedAt)}` : null].filter(Boolean).join(" · ")}
            </li>
          </ul>
        )}
        {st === "other-dates" && q && (
          // Pode ser que as datas da viagem mudaram ou que o hotel só vendeu outro período (ex.: mínimo de diárias).
          <p className="quote-warn">
            Esta cotação é de {fmtDateRange(q.checkIn, q.checkOut)}, não das datas da viagem ({dates}). Confira o motivo acima ou peça de novo.
          </p>
        )}
        {price.kind === "estimate" && <p className="muted small">Valor de referência, sem as datas da viagem. Confirme com o hotel.</p>}
      </div>

      <div className="quote-actions">
        {avail && (
          <a className="btn btn-primary btn-block" href={avail.url} target="_blank" rel="noopener noreferrer">
            <CalendarCheck size={16} aria-hidden /> Ver disponibilidade no site do hotel <ExternalLink size={14} aria-hidden />
          </a>
        )}
        {avail && (
          <p className="field-hint">
            {avail.dated
              ? `Abre o sistema de reservas do hotel já com ${dates}${group ? ` e ${group}` : ""}.`
              : dates
                ? "Abre a página de reservas do hotel; escolha as datas lá."
                : "Abre a página de reservas do hotel. A viagem ainda não tem datas."}
            {hotel.data.booking?.note ? ` ${hotel.data.booking.note}` : ""}
          </p>
        )}
        {isAdmin && wa && (
          <a className="btn btn-outline btn-block" href={wa} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={16} aria-hidden /> Pedir cotação no WhatsApp do hotel
          </a>
        )}
        {isAdmin && (
          <button className="btn btn-ghost btn-block" onClick={() => setEditing(true)}>
            <Pencil size={16} aria-hidden /> {st === "none" ? "Registrar cotação" : "Atualizar cotação"}
          </button>
        )}
        {!avail && !isAdmin && <p className="muted small">Quem organiza vai pedir o preço ao hotel para as datas da viagem.</p>}
      </div>

      {isAdmin && token && (
        <QuoteSheet
          open={editing}
          onClose={() => setEditing(false)}
          hotel={hotel}
          bundle={bundle}
          token={token}
          onDone={() => {
            setEditing(false);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

type Draft = {
  roomNight: string;
  basis: string;
  total: string;
  includes: string;
  fullBoard: string;
  checkIn: string;
  checkOut: string;
  available: "" | "yes" | "no";
  source: QuoteSource | "";
  quotedAt: string;
  note: string;
  whatsapp: string;
  bookingUrl: string;
};

function toDraft(hotel: Hotel, bundle: TripBundle): Draft {
  const q = hotel.data.quote;
  const b = hotel.data.booking;
  return {
    roomNight: moneyText(q?.roomNight),
    basis: (q?.basis ?? "").replace(/^quarto( para)?\s*/i, ""),
    total: moneyText(q?.total),
    includes: q?.includes ?? hotel.data.meals ?? "",
    fullBoard: moneyText(q?.fullBoard?.roomNight),
    checkIn: q?.checkIn ?? bundle.trip.start_date ?? "",
    checkOut: q?.checkOut ?? bundle.trip.end_date ?? "",
    available: q?.available === true ? "yes" : q?.available === false ? "no" : "",
    source: q?.source ?? (b?.whatsapp ? "whatsapp" : ""),
    quotedAt: q?.quotedAt ?? today(),
    note: q?.note ?? "",
    whatsapp: b?.whatsapp ?? "",
    bookingUrl: b?.url ?? "",
  };
}

/** Registrar a cotação do hotel (à mão ou colando a resposta do hotel para a IA ler). */
function QuoteSheet({
  open,
  onClose,
  hotel,
  bundle,
  token,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  hotel: Hotel;
  bundle: TripBundle;
  token: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const [d, setD] = useState<Draft>(() => toDraft(hotel, bundle));
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"save" | "ai" | "del" | null>(null);

  useEffect(() => {
    if (open) {
      setD(toDraft(hotel, bundle));
      setReply("");
    }
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const n = nights(d.checkIn || null, d.checkOut || null);
  const total = parseBRL(d.total);
  const roomNight = parseBRL(d.roomNight);
  const fullBoard = parseBRL(d.fullBoard);
  const plan = mealPlan(d.includes);
  // Só pede o preço com pensão completa quando a diária não a inclui.
  const askFullBoard = plan !== "full" && plan !== "all";

  const readWithAi = async () => {
    if (reply.trim().length < 10) return toast("Cole a resposta do hotel primeiro", "error");
    setBusy("ai");
    try {
      const r = await api.readQuote({ slug: bundle.trip.slug, token, text: reply.trim(), checkIn: bundle.trip.start_date, checkOut: bundle.trip.end_date });
      setD((x) => ({
        ...x,
        roomNight: r.roomNight != null ? moneyText(r.roomNight) : x.roomNight,
        basis: r.basis ?? x.basis,
        total: r.total != null ? moneyText(r.total) : x.total,
        includes: r.includes ?? x.includes,
        checkIn: r.checkIn ?? x.checkIn,
        checkOut: r.checkOut ?? x.checkOut,
        available: r.available === true ? "yes" : r.available === false ? "no" : x.available,
        note: r.note ?? x.note,
      }));
      toast("A IA preencheu a cotação. Confira antes de salvar.", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (d.roomNight && roomNight == null) return toast("Diária inválida", "error");
    if (d.total && total == null) return toast("Total do grupo inválido", "error");
    if (askFullBoard && d.fullBoard && fullBoard == null) return toast("Diária com pensão completa inválida", "error");
    if (roomNight == null && d.available !== "no") return toast("Informe a diária de um quarto (ou marque que não tem vaga)", "error");
    if ((d.checkIn || d.checkOut) && !n) return toast("A saída precisa ser depois da entrada", "error");
    const phone = d.whatsapp.trim() ? cleanPhone(d.whatsapp) : null;
    if (d.whatsapp.trim() && !phone) return toast("WhatsApp inválido: use DDD e número", "error");
    const url = d.bookingUrl.trim() ? safeHref(d.bookingUrl.trim()) ?? null : null;
    if (d.bookingUrl.trim() && !url) return toast("O link de reservas precisa começar com https://", "error");
    const prevFullBoard = hotel.data.quote?.fullBoard ?? null;

    const quote: Quote = {
      roomNight,
      total,
      perNight: null,
      includes: d.includes.trim() || null,
      checkIn: d.checkIn || null,
      checkOut: d.checkOut || null,
      available: d.available === "yes" ? true : d.available === "no" ? false : null,
      source: d.source || null,
      quotedAt: d.quotedAt || today(),
      note: d.note.trim().slice(0, 400) || null,
      basis: d.basis.trim().replace(/^quarto( para)?\s*/i, "").slice(0, 80) || null,
      // A verificação de vaga para o grupo todo não está no formulário: fica como estava.
      group: hotel.data.quote?.group ?? null,
      fullBoard: !askFullBoard
        ? null
        : fullBoard != null
          ? { roomNight: fullBoard, note: prevFullBoard?.note ?? null }
          : // Campo vazio: some com o preço, mas guarda um aviso sem preço (ex.: "não oferece pensão completa").
            prevFullBoard?.roomNight == null
            ? prevFullBoard
            : null,
    };
    const prev = hotel.data.booking;
    const keepTemplate = prev?.template && prev.url === url;
    const booking = {
      engine: prev?.engine ?? (url ? "site" : phone ? "whatsapp" : null),
      url,
      template: keepTemplate ? prev!.template : null,
      whatsapp: phone,
      note: keepTemplate ? (prev?.note ?? null) : null,
    };
    setBusy("save");
    try {
      await api.updateHotel(token, hotel.id, hotel.name, { ...hotel.data, quote, booking });
      toast("Cotação salva");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };

  const removeQuote = async () => {
    if (!window.confirm("Apagar a cotação deste hotel?")) return;
    setBusy("del");
    try {
      await api.updateHotel(token, hotel.id, hotel.name, { ...hotel.data, quote: null });
      toast("Cotação apagada");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={`Cotação: ${hotel.name}`}>
      <form className="form compact" onSubmit={save}>
        <Field label="Resposta do hotel (opcional)" hint="Cole aqui a mensagem do hotel e a IA preenche os campos. Confira antes de salvar.">
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} maxLength={6000} placeholder="Ex.: Diária do apartamento para casal R$ 595,00 com café da manhã..." />
        </Field>
        <button type="button" className="btn btn-outline btn-block" onClick={readWithAi} disabled={busy !== null || reply.trim().length < 10}>
          {busy === "ai" ? <Spinner /> : <Sparkles size={16} aria-hidden />} Ler a resposta com IA
        </button>

        <div className="grid-2">
          <Field label="Diária do quarto (R$)">
            <input inputMode="decimal" value={d.roomNight} onChange={(e) => set({ roomNight: e.target.value })} placeholder="595" />
          </Field>
          <Field label="Quarto para">
            <input value={d.basis} onChange={(e) => set({ basis: e.target.value })} list="unitrip-quote-basis" maxLength={80} placeholder="2 adultos" />
            <datalist id="unitrip-quote-basis">
              <option value="2 adultos" />
              <option value="2 adultos e 1 criança" />
              <option value="2 adultos e 2 crianças" />
              <option value="4 pessoas" />
            </datalist>
          </Field>
        </div>
        <p className="field-hint">O app mostra sempre a diária de um quarto, qualquer que seja o número de quartos do grupo.</p>
        <Field label="Total do grupo (R$, opcional)" hint="Só se o hotel mandou o valor da estadia de todos os quartos.">
          <input inputMode="decimal" value={d.total} onChange={(e) => set({ total: e.target.value })} placeholder="13.540" />
        </Field>
        <Field label="O que inclui">
          <input value={d.includes} onChange={(e) => set({ includes: e.target.value })} list="unitrip-quote-meals" maxLength={80} placeholder="Pensão completa" />
          <datalist id="unitrip-quote-meals">
            <option value="Café da manhã" />
            <option value="Meia pensão" />
            <option value="Pensão completa" />
            <option value="All inclusive" />
          </datalist>
        </Field>
        {askFullBoard && (
          <Field
            label="Diária com pensão completa (R$, opcional)"
            hint="O mesmo quarto com café, almoço e jantar, para comparar com os hotéis que já incluem as refeições."
          >
            <input inputMode="decimal" value={d.fullBoard} onChange={(e) => set({ fullBoard: e.target.value })} placeholder="600" />
          </Field>
        )}
        <div className="grid-2">
          <Field label="Entrada cotada">
            <input type="date" value={d.checkIn} onChange={(e) => set({ checkIn: e.target.value })} />
          </Field>
          <Field label="Saída cotada">
            <input type="date" value={d.checkOut} onChange={(e) => set({ checkOut: e.target.value })} />
          </Field>
        </div>
        {n && <p className="field-hint">{plural(n, "noite", "noites")}</p>}
        <div className="grid-2">
          <Field label="Tem vaga?">
            <select value={d.available} onChange={(e) => set({ available: e.target.value as Draft["available"] })}>
              <option value="">Não disse</option>
              <option value="yes">Sim</option>
              <option value="no">Não</option>
            </select>
          </Field>
          <Field label="Dia da cotação">
            <input type="date" value={d.quotedAt} onChange={(e) => set({ quotedAt: e.target.value })} />
          </Field>
        </div>
        <Field label="Onde cotou">
          <select value={d.source} onChange={(e) => set({ source: e.target.value as Draft["source"] })}>
            <option value="">Escolha…</option>
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condições">
          <textarea value={d.note} onChange={(e) => set({ note: e.target.value })} rows={3} maxLength={400} placeholder="Crianças até 5 anos não pagam; sinal de 30%; cancelamento grátis até 15 dias antes" />
        </Field>

        <h3 className="form-sub">Contato do hotel</h3>
        <Field label="WhatsApp do hotel" hint="Para o botão de pedir cotação.">
          <input inputMode="tel" value={d.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} placeholder="(31) 99999-9999" />
        </Field>
        <Field label="Página de reservas" hint="Endereço do motor de reservas do hotel, se tiver.">
          <input inputMode="url" value={d.bookingUrl} onChange={(e) => set({ bookingUrl: e.target.value })} placeholder="https://" />
        </Field>

        <button className="btn btn-primary btn-lg btn-block" disabled={busy !== null}>
          {busy === "save" && <Spinner />} Salvar cotação
        </button>
        {hotel.data.quote && (
          <button type="button" className="btn btn-danger-ghost btn-block" onClick={removeQuote} disabled={busy !== null}>
            {busy === "del" ? <Spinner /> : <Trash2 size={16} aria-hidden />} Apagar cotação
          </button>
        )}
      </form>
    </Sheet>
  );
}
