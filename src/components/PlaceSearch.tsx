import { MapPin, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Place, searchPlaces, suggestPlaces } from "../lib/places";
import { Spinner } from "./ui";

// Se o serviço de sugestões cair, o app inteiro passa a usar a busca por botão.
let suggestDown = false;

/** Campo com sugestões de lugares (OpenStreetMap). */
export function PlaceSearch({
  placeholder,
  near,
  onPick,
  initial = "",
  keepText = false,
}: {
  placeholder: string;
  near?: { lat: number; lng: number } | null;
  onPick: (p: Place) => void;
  initial?: string;
  keepText?: boolean;
}) {
  const [q, setQ] = useState(initial);
  const [items, setItems] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(suggestDown);
  const [nothing, setNothing] = useState(false);
  const picked = useRef(initial);
  const nearKey = near ? `${near.lat.toFixed(3)},${near.lng.toFixed(3)}` : "";
  const nearRef = useRef(near);
  nearRef.current = near;

  useEffect(() => {
    const text = q.trim();
    setNothing(false);
    if (manual || text.length < 3 || text === picked.current) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      setBusy(true);
      try {
        const list = await suggestPlaces(text, nearRef.current, ctrl.signal);
        setItems(list);
        setNothing(list.length === 0);
        setOpen(true);
      } catch {
        if (!ctrl.signal.aborted) {
          suggestDown = true;
          setManual(true);
        }
      } finally {
        setBusy(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q, nearKey, manual]);

  const runManual = async () => {
    const text = q.trim();
    if (text.length < 2) return;
    setBusy(true);
    try {
      const list = await searchPlaces(text, nearRef.current);
      setItems(list);
      setNothing(list.length === 0);
      setOpen(true);
    } catch {
      setNothing(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="place-search">
      <div className="input-icon">
        <Search size={17} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => items.length && setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 180)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (manual) void runManual();
              else if (items[0]) {
                onPick(items[0]);
                setQ(keepText ? items[0].name : "");
                picked.current = keepText ? items[0].name : "";
                setItems([]);
              }
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="search"
        />
        {busy ? (
          <Spinner size={16} />
        ) : manual && q.trim().length >= 2 && q.trim() !== picked.current ? (
          <button type="button" className="btn btn-ghost btn-inline" onClick={() => void runManual()}>
            Buscar
          </button>
        ) : null}
      </div>
      {nothing && <span className="field-hint">Nada encontrado. Tente outro nome ou inclua a cidade.</span>}
      {open && items.length > 0 && (
        <ul className="place-list" role="listbox">
          {items.map((p, i) => (
            <li key={`${p.lat},${p.lng},${i}`}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(p);
                  picked.current = keepText ? p.name : "";
                  setQ(keepText ? p.name : "");
                  setItems([]);
                  setOpen(false);
                }}
              >
                <MapPin size={16} />
                <span>
                  <strong>{p.name}</strong>
                  {p.detail && <small>{p.detail}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
