import { CalendarDays, MapPin, Plane, Star, Trash2, Umbrella } from "lucide-react";
import { useState } from "react";
import { PlaceSearch } from "../components/PlaceSearch";
import { Field } from "../components/ui";
import type { TripInput } from "../lib/api";
import { nights, plural } from "../lib/format";
import type { Place } from "../lib/places";
import type { Poi } from "../lib/types";

/** Formulário da viagem, usado para criar e para editar. */
export function TripFields({ value, onChange }: { value: TripInput; onChange: (v: TripInput) => void }) {
  const near = value.destinationLat != null && value.destinationLng != null
    ? { lat: value.destinationLat, lng: value.destinationLng }
    : null;
  const [poiQuery, setPoiQuery] = useState(0);

  const addPoi = (p: Place, kind?: string) => {
    if (value.pois.length >= 12) return;
    if (value.pois.some((x) => x.name === p.name && Math.abs(x.lat - p.lat) < 1e-4)) return;
    const poi: Poi = { name: p.name, lat: p.lat, lng: p.lng, kind: kind ?? p.kind };
    onChange({ ...value, pois: [...value.pois, poi] });
    setPoiQuery((n) => n + 1);
  };

  return (
    <>
      <Field label="Nome da viagem">
        <input
          value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
          placeholder="Ex.: Férias de janeiro em família"
          maxLength={120}
          required
        />
      </Field>

      <Field label="Destino" hint={value.destination ? `Selecionado: ${value.destination}` : "Cidade, praia ou região"}>
        <PlaceSearch
          placeholder="Ex.: Porto de Galinhas"
          initial={value.destination ?? ""}
          keepText
          onPick={(p) =>
            onChange({
              ...value,
              // "Porto de Galinhas" + "Pernambuco" (sem repetir o nome quando a cidade é o próprio lugar)
              destination: [p.name, ...(p.detail.split(" · ").pop() ?? "").split(",").map((s) => s.trim())]
                .filter((s, i, all) => s && all.indexOf(s) === i)
                .slice(0, 2)
                .join(", "),
              destinationLat: p.lat,
              destinationLng: p.lng,
            })}
        />
      </Field>

      <div className="grid-2">
        <Field label="Entrada (check-in)">
          <div className="input-icon">
            <CalendarDays size={17} />
            <input type="date" required value={value.start ?? ""} onChange={(e) => onChange({ ...value, start: e.target.value || null })} />
          </div>
        </Field>
        <Field label="Saída (check-out)">
          <div className="input-icon">
            <CalendarDays size={17} />
            <input
              type="date"
              required
              value={value.end ?? ""}
              min={value.start ? nextDay(value.start) : undefined}
              onChange={(e) => onChange({ ...value, end: e.target.value || null })}
            />
          </div>
        </Field>
      </div>
      <p className="field-hint">
        {nights(value.start, value.end)
          ? `${plural(nights(value.start, value.end)!, "noite", "noites")}. Os hotéis cotam preço e vaga para estas datas.`
          : "As datas são obrigatórias: é com elas que se vê preço e vaga nos hotéis."}
      </p>

      <Field
        label="Lugares importantes da viagem"
        hint="O app mede a distância de cada hotel até esses pontos. Ex.: uma praia, o aeroporto, um parque."
      >
        <PlaceSearch key={poiQuery} placeholder="Buscar praia, atração, aeroporto…" near={near} onPick={(p) => addPoi(p)} />
      </Field>
      {value.pois.length > 0 && (
        <ul className="poi-list">
          {value.pois.map((p, i) => (
            <li key={`${p.name}-${i}`}>
              <span className="poi-ico">
                {/beach|praia/i.test(`${p.kind} ${p.name}`) ? <Umbrella size={16} /> : /aero|airport/i.test(`${p.kind} ${p.name}`) ? <Plane size={16} /> : p.kind ? <Star size={16} /> : <MapPin size={16} />}
              </span>
              <span className="poi-name">{p.name}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remover ${p.name}`}
                onClick={() => onChange({ ...value, pois: value.pois.filter((_, j) => j !== i) })}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Field label="Observações (opcional)">
        <textarea
          value={value.notes ?? ""}
          onChange={(e) => onChange({ ...value, notes: e.target.value || null })}
          placeholder="Ex.: queremos piscina para as crianças e café da manhã incluso"
          rows={3}
          maxLength={2000}
        />
      </Field>
    </>
  );
}

export const emptyTrip: TripInput = {
  title: "",
  destination: null,
  destinationLat: null,
  destinationLng: null,
  start: null,
  end: null,
  notes: null,
  pois: [],
};

function nextDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return t.toISOString().slice(0, 10);
}

/** Datas obrigatórias, saída depois da entrada e no máximo 60 noites (mesma regra do banco). */
export function datesError(t: Pick<TripInput, "start" | "end">): string | null {
  if (!t.start || !t.end) return "Informe as datas de entrada e saída: os hotéis cotam preço e vaga por data.";
  const n = nights(t.start, t.end);
  if (!n) return "A saída precisa ser depois da entrada.";
  if (n > 60) return "A viagem pode ter no máximo 60 noites.";
  return null;
}
