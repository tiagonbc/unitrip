import { AlertTriangle, Check, ClipboardPaste, ImagePlus, Link2, MapPin, RotateCcw, Search, Sparkles, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type MapMarker, MapView } from "../components/MapView";
import { PlaceSearch } from "../components/PlaceSearch";
import { Field, ScoreRing, Spinner, TopBar, useToast } from "../components/ui";
import { api } from "../lib/api";
import { fmtDistance } from "../lib/format";
import { back, go } from "../lib/router";
import { computeScore, fmtDec, scoreLabel } from "../lib/score";
import type { HotelData, Photo } from "../lib/types";
import type { TripState } from "../lib/useTrip";
import { enrichLocation, geocode } from "../../supabase/functions/unitrip-research/research.ts";

type Phase = "input" | "working" | "review";

const STEPS = [
  "Lendo a página do hotel",
  "Pesquisando fotos, avaliações e estrutura",
  "Localizando no mapa",
  "Medindo distâncias até praia, aeroporto e pontos da viagem",
  "Montando o briefing e a nota",
];

export function AddHotel({ state, editId }: { state: TripState; editId?: string }) {
  const toast = useToast();
  const bundle = state.bundle!;
  const { trip, me } = bundle;
  const editing = editId ? bundle.hotels.find((h) => h.id === editId) : undefined;

  const [phase, setPhase] = useState<Phase>(editing ? "review" : "input");
  const [url, setUrl] = useState(editing?.url ?? "");
  const [step, setStep] = useState(0);
  const [data, setData] = useState<HotelData | null>(editing ? structuredClone(editing.data) : null);
  const [name, setName] = useState(editing?.name ?? "");
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [photoUrl, setPhotoUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
  }, []);

  if (!me?.is_admin || !state.token) {
    return (
      <div className="page">
        <TopBar title="Adicionar hotel" onBack={() => go(`v/${trip.slug}`)} />
        <p className="section muted">Só quem criou a votação pode adicionar hotéis.</p>
      </div>
    );
  }
  const token = state.token;

  const research = async (override?: { name?: string; coords?: { lat: number; lng: number } }) => {
    setError(null);
    setPhase("working");
    setStep(0);
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(() => setStep((s) => Math.min(s + 1, 2)), 3500);
    // "Refazer" do mesmo link: a posição exata que já existia (achada antes ou marcada no mapa) continua valendo.
    const prev = data && sameLink(data.url, url.trim()) ? data : null;
    const keepCoords =
      !override?.coords && prev?.locationPrecision === "exact" && prev.lat != null && prev.lng != null ? { lat: prev.lat, lng: prev.lng } : undefined;
    try {
      const d = await api.research({ slug: trip.slug, token, url: url.trim(), ...override, ...(keepCoords ? { coords: keepCoords } : {}) });
      if (timer.current) window.clearInterval(timer.current);
      setStep(2);
      // O servidor não achou o endereço exato? Tenta de novo daqui (o mapa público às vezes recusa servidores).
      if (d.locationPrecision !== "exact" && !override?.coords && !keepCoords) await locateFromBrowser(d, trip);
      setStep(3);
      if (d.lat != null) await enrichLocation(d, trip.pois ?? [], { deadlineMs: 45000 });
      setStep(4);
      // "Refazer" do mesmo link não apaga o que o organizador preencheu: cotação, alimentação,
      // observação, link de reservas e fotos coladas à mão.
      if (prev && prev.url === d.url) keepOrganizerFields(d, prev);
      d.photos = graphicsLast(d.photos);
      setData(d);
      setName(d.name);
      setRemoved(new Set());
      setPhase("review");
    } catch (e) {
      if (timer.current) window.clearInterval(timer.current);
      setError(e instanceof Error ? e.message : String(e));
      setPhase("input");
    }
  };

  const relocate = async (lat: number, lng: number) => {
    if (!data) return;
    setLocating(true);
    try {
      const next = structuredClone(data);
      next.lat = lat;
      next.lng = lng;
      next.locationPrecision = "exact";
      next.meta.warnings = next.meta.warnings.filter((w) => !/localiza|endereço exato|mapa/i.test(w));
      await enrichLocation(next, trip.pois ?? [], { deadlineMs: 45000 });
      setData(next);
      toast("Localização atualizada");
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    if (!data) return;
    const finalName = name.trim() || data.name;
    const final: HotelData = { ...data, name: finalName, photos: data.photos.filter((p) => !removed.has(p.url)) };
    setSaving(true);
    try {
      if (editing) {
        await api.updateHotel(token, editing.id, finalName, final);
        toast("Hotel atualizado");
        await state.changed();
        go(`v/${trip.slug}/h/${editing.id}`, { replace: true });
      } else {
        const r = await api.addHotel(token, data.url, finalName, final);
        toast("Hotel adicionado à votação 🎉");
        await state.changed();
        go(`v/${trip.slug}/h/${r.id}`, { replace: true });
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const title = editing ? "Editar hotel" : "Adicionar hotel";

  if (phase === "input") {
    return (
      <div className="page">
        <TopBar title={title} onBack={() => back(`v/${trip.slug}`)} />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void research();
          }}
        >
          <div className="add-hero">
            <span className="add-hero-ico">
              <Link2 size={26} />
            </span>
            <h2>Cole o link do hotel</h2>
            <p>Pode ser o site oficial, Booking, Decolar, TripAdvisor ou Google Maps. O UniTrip lê a página, acha no mapa, mede as distâncias e dá uma nota.</p>
          </div>
          <Field label="Link do hotel">
            <div className="input-icon">
              <Search size={17} />
              <input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
                autoFocus
                required
              />
              {"clipboard" in navigator && "readText" in navigator.clipboard && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Colar"
                  onClick={async () => {
                    try {
                      setUrl((await navigator.clipboard.readText()).trim());
                    } catch {
                      /* sem permissão */
                    }
                  }}
                >
                  <ClipboardPaste size={17} />
                </button>
              )}
            </div>
          </Field>
          {error && (
            <p className="error-box">
              <AlertTriangle size={16} /> {error}
            </p>
          )}
          <div className="sticky-cta">
            <button className="btn btn-primary btn-lg btn-block" disabled={!url.trim()}>
              <Sparkles size={18} /> Pesquisar hotel
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (phase === "working") {
    return (
      <div className="page">
        <TopBar title={title} />
        <div className="working">
          <div className="radar" aria-hidden>
            <span />
            <span />
            <span />
            <b>🏝️</b>
          </div>
          <h2>Pesquisando o hotel…</h2>
          <p className="muted">Isso leva de alguns segundos a um minuto.</p>
          <ol className="work-steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
                <span>{i < step ? <Check size={14} /> : i === step ? <Spinner size={14} /> : null}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }

  // Revisão
  if (!data) return null;
  return (
    <ReviewView
      title={title}
      data={data}
      setData={setData}
      name={name}
      setName={setName}
      removed={removed}
      setRemoved={setRemoved}
      photoUrl={photoUrl}
      setPhotoUrl={setPhotoUrl}
      saving={saving}
      locating={locating}
      onSave={save}
      onRedo={() => void research({ name: name.trim() || undefined })}
      onRelocate={relocate}
      onBack={() => (editing ? back(`v/${trip.slug}/h/${editing.id}`) : setPhase("input"))}
      near={trip.destination_lat != null ? { lat: trip.destination_lat, lng: trip.destination_lng! } : null}
      editing={!!editing}
    />
  );
}

function sameLink(a: string, b: string): boolean {
  try {
    return new URL(a).toString() === new URL(b).toString();
  } catch {
    return a === b;
  }
}

/** Cópias em PNG guardadas pela pesquisa (Google Sites) costumam ser o logo ou uma arte: vão para o fim, longe da capa. */
function graphicsLast(photos: Photo[]): Photo[] {
  const graphic = (p: Photo) => /\/unitrip-photos\/.+\.png$/i.test(p.url);
  return [...photos.filter((p) => !graphic(p)), ...photos.filter(graphic)];
}

function keepOrganizerFields(next: HotelData, prev: HotelData) {
  next.quote = prev.quote ?? next.quote;
  next.meals = prev.meals ?? next.meals;
  next.organizerNote = prev.organizerNote ?? next.organizerNote;
  next.booking = prev.booking ?? next.booking;
  const have = new Set(next.photos.map((p) => p.url));
  next.photos = [...next.photos, ...prev.photos.filter((p) => p.source === "manual" && !have.has(p.url))];
}

async function locateFromBrowser(d: HotelData, trip: { destination: string | null; destination_lat: number | null; destination_lng: number | null }) {
  const near = trip.destination_lat != null && trip.destination_lng != null ? { lat: trip.destination_lat, lng: trip.destination_lng } : null;
  const geoName = d.name.split(/\s+[-|–—:·]\s+/)[0].trim();
  const city = d.city ?? trip.destination?.split(",")[0] ?? null;
  const tries: [string, { lat: number; lng: number } | null][] = [
    [geoName, near],
    [[geoName, city].filter(Boolean).join(", "), null],
  ];
  for (const [q, box] of tries) {
    const hit = await geocode(q, box, geoName);
    if (hit) {
      d.lat = hit.lat;
      d.lng = hit.lng;
      d.locationPrecision = "exact";
      d.address = hit.address ?? d.address;
      d.city = d.city ?? hit.city;
      d.meta.warnings = d.meta.warnings.filter((w) => !/endereço exato|localizar o hotel/i.test(w));
      return;
    }
  }
}

function ReviewView(props: {
  title: string;
  data: HotelData;
  setData: (d: HotelData) => void;
  name: string;
  setName: (s: string) => void;
  removed: Set<string>;
  setRemoved: (s: Set<string>) => void;
  photoUrl: string;
  setPhotoUrl: (s: string) => void;
  saving: boolean;
  locating: boolean;
  onSave: () => void;
  onRedo: () => void;
  onRelocate: (lat: number, lng: number) => void;
  onBack: () => void;
  near: { lat: number; lng: number } | null;
  editing: boolean;
}) {
  const { data, setData, removed, setRemoved } = props;
  const score = computeScore(data);
  const [pickOnMap, setPickOnMap] = useState(false);

  const markers = useMemo<MapMarker[]>(() => {
    if (data.lat == null || data.lng == null) return [];
    const list: MapMarker[] = [{ id: "h", lat: data.lat, lng: data.lng, kind: "hotel", label: props.name || data.name, highlight: true }];
    for (const n of data.nearby) {
      if (n.source === "ai" || n.kind === "pharmacy" || n.kind === "hospital" || (n.kind === "airport" && n.km > 25)) continue;
      list.push({ id: n.kind + n.name, lat: n.lat, lng: n.lng, kind: n.kind === "supermarket" ? "shop" : (n.kind as MapMarker["kind"]), label: n.name });
    }
    return list;
  }, [data, props.name]);

  const addPhoto = () => {
    const u = props.photoUrl.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) return;
    setData({ ...data, photos: [...data.photos, { url: u, source: "manual" }] });
    props.setPhotoUrl("");
  };

  const kept = data.photos.filter((p) => !removed.has(p.url)).length;
  // A capa é a primeira foto que ficou. ★ leva outra foto para o começo.
  const coverUrl = data.photos.find((p) => !removed.has(p.url))?.url;
  const makeCover = (url: string) => {
    const chosen = data.photos.find((p) => p.url === url);
    if (chosen) setData({ ...data, photos: [chosen, ...data.photos.filter((p) => p.url !== url)] });
  };

  return (
    <div className="page">
      <TopBar title={props.title} onBack={props.onBack} />
      <div className="form">
        <div className="review-head">
          <ScoreRing score={score.total} size={60} />
          <div>
            <strong>Nota UniTrip: {score.total == null ? "–" : fmtDec(score.total)}</strong>
            <span>
              {scoreLabel(score.total, score.coverage)} · {data.meta.aiUsed ? "pesquisa com IA" : "pesquisa automática"}
            </span>
          </div>
        </div>

        {data.meta.warnings.length > 0 && (
          <ul className="warn-list">
            {data.meta.warnings.map((w) => (
              <li key={w}>
                <AlertTriangle size={14} /> {w}
              </li>
            ))}
          </ul>
        )}

        <Field label="Nome do hotel">
          <input value={props.name} onChange={(e) => props.setName(e.target.value)} maxLength={160} />
        </Field>

        <div className="field">
          <span className="field-label">
            Fotos ({kept} de {data.photos.length}) · toque para tirar · ★ escolhe a capa
          </span>
          {data.photos.length === 0 ? (
            <p className="muted small">
              Nenhuma foto do hotel encontrada. Cole abaixo links de fotos do site do hotel.
              {data.regionPhotos.length ? " Até lá, o cartão mostra fotos da região, com aviso." : ""}
            </p>
          ) : (
            <div className="photo-pick">
              {data.photos.map((p) => {
                const off = removed.has(p.url);
                const isCover = !off && p.url === coverUrl;
                return (
                  <div key={p.url} className={`photo-tile ${off ? "off" : ""} ${isCover ? "is-cover" : ""}`}>
                    <button
                      type="button"
                      className="photo-toggle"
                      aria-label={off ? "Voltar esta foto" : "Tirar esta foto"}
                      onClick={() => {
                        const s = new Set(removed);
                        if (off) s.delete(p.url);
                        else s.add(p.url);
                        setRemoved(s);
                      }}
                    >
                      <img
                        src={p.url}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => setRemoved(new Set(removed).add(p.url))}
                      />
                      <span className="photo-x">{off ? <RotateCcw size={14} /> : <X size={14} />}</span>
                    </button>
                    {isCover ? (
                      <span className="photo-cover">Capa</span>
                    ) : (
                      !off && (
                        <button type="button" className="photo-cover-btn" aria-label="Usar como capa" onClick={() => makeCover(p.url)}>
                          <Star size={14} />
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="input-row">
            <div className="input-icon">
              <ImagePlus size={17} />
              <input
                value={props.photoUrl}
                onChange={(e) => props.setPhotoUrl(e.target.value)}
                placeholder="Colar link de uma foto"
                inputMode="url"
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addPhoto())}
              />
            </div>
            <button type="button" className="btn btn-ghost" onClick={addPhoto}>
              Adicionar
            </button>
          </div>
        </div>

        <div className="field">
          <span className="field-label">Localização</span>
          {data.lat != null ? (
            <>
              <div className={pickOnMap ? "map-picking" : ""}>
                <MapView
                  markers={markers}
                  height={220}
                  onMapClick={pickOnMap ? (lat, lng) => {
                    setPickOnMap(false);
                    props.onRelocate(lat, lng);
                  } : undefined}
                />
              </div>
              {data.address && <p className="address">{data.address}</p>}
            </>
          ) : (
            <p className="muted small">Não achamos o hotel no mapa. Busque o endereço abaixo.</p>
          )}
          <div className="row-btns">
            <button type="button" className={`btn ${pickOnMap ? "btn-primary" : "btn-ghost"}`} onClick={() => setPickOnMap((v) => !v)} disabled={data.lat == null}>
              <MapPin size={16} /> {pickOnMap ? "Toque no mapa…" : "Mover o pino"}
            </button>
            {props.locating && <Spinner />}
          </div>
          <PlaceSearch placeholder="Ou busque o endereço / nome do hotel" near={props.near} onPick={(p) => props.onRelocate(p.lat, p.lng)} />
        </div>

        {data.nearby.length > 0 && (
          <div className="field">
            <span className="field-label">Distâncias encontradas</span>
            <ul className="distances compact">
              {data.nearby.slice(0, 8).map((n) => (
                <li key={n.kind + n.name}>
                  <span className="dist-name">{n.name}</span>
                  <span className="dist-val">{fmtDistance(n)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Field label="Resumo">
          <textarea
            rows={3}
            value={data.summary ?? ""}
            onChange={(e) => setData({ ...data, summary: e.target.value || null })}
            maxLength={400}
            placeholder="Uma ou duas frases sobre o hotel"
          />
        </Field>
        <Field label="Preço (opcional)" hint="Ex.: R$ 1.200/noite com café">
          <input value={data.priceRange ?? ""} onChange={(e) => setData({ ...data, priceRange: e.target.value || null })} maxLength={80} />
        </Field>
        <Field label="Alimentação (opcional)" hint="Ex.: Café da manhã, Pensão completa">
          <input
            value={data.meals ?? ""}
            onChange={(e) => setData({ ...data, meals: e.target.value || null })}
            maxLength={60}
            list="unitrip-meals"
          />
          <datalist id="unitrip-meals">
            <option value="Café da manhã" />
            <option value="Meia pensão" />
            <option value="Pensão completa" />
            <option value="All inclusive" />
            <option value="Sem refeições" />
          </datalist>
        </Field>
        <Field label="Sua observação (opcional)" hint="Aparece para todos. Ex.: desconto de Black Friday, tem lagoa">
          <textarea
            rows={2}
            value={data.organizerNote ?? ""}
            onChange={(e) => setData({ ...data, organizerNote: e.target.value || null })}
            maxLength={300}
          />
        </Field>

        <div className="sticky-cta two">
          <button type="button" className="btn btn-ghost" onClick={props.onRedo} disabled={props.saving}>
            <RotateCcw size={16} /> Refazer
          </button>
          <button type="button" className="btn btn-primary btn-lg" onClick={props.onSave} disabled={props.saving}>
            {props.saving ? <Spinner /> : <Check size={18} />} {props.editing ? "Salvar" : "Adicionar à votação"}
          </button>
        </div>
      </div>
    </div>
  );
}
