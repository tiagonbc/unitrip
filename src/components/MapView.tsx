import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  kind: "hotel" | "beach" | "airport" | "trip" | "attraction" | "shop" | "destination";
  label: string;
  /** Texto curto dentro do pino (número do hotel). */
  badge?: string;
  /** Pino em formato de pílula com texto (preço ou nota). Só para hotéis. */
  pill?: string;
  highlight?: boolean;
};

const EMOJI: Record<MapMarker["kind"], string> = {
  hotel: "🏨",
  beach: "🏖️",
  airport: "✈️",
  trip: "⭐",
  attraction: "📸",
  shop: "🛒",
  destination: "📍",
};

// Ícones de traço fino (mesmo desenho do lucide) para os pinos principais.
const SVG_STAR =
  '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/></svg>';
const SVG_HOTEL =
  '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4"/></svg>';

function iconFor(m: MapMarker) {
  if (m.kind === "hotel" && m.pill) {
    // Sem tamanho fixo: a pílula cresce com o texto e se centraliza no ponto pelo CSS.
    return L.divIcon({
      className: "pin-wrap",
      html: `<span class="pin-pill${m.highlight ? " is-on" : ""}">${escapeHtml(m.pill)}</span>`,
      iconSize: undefined,
    });
  }
  let inner: string;
  if (m.kind === "hotel") inner = m.badge ? `<span>${escapeHtml(m.badge)}</span>` : SVG_HOTEL;
  else if (m.kind === "trip") inner = SVG_STAR;
  else inner = `<span>${EMOJI[m.kind]}</span>`;
  const cls = `pin pin-${m.kind}${m.highlight ? " pin-hi" : ""}`;
  const size = m.kind === "hotel" ? 34 : 28;
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="${cls}">${inner}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function MapView({
  markers,
  height = 260,
  onMarkerClick,
  onMapClick,
  interactive = true,
  fitPadding,
  wheelZoom = false,
}: {
  markers: MapMarker[];
  height?: number | string;
  onMarkerClick?: (id: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
  interactive?: boolean;
  /** Margem ao enquadrar os pinos, para não ficarem atrás de elementos flutuantes. */
  fitPadding?: { top: number; bottom: number; x?: number };
  /** Zoom com a roda do mouse (só no mapa em tela cheia). */
  wheelZoom?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef("");
  const clickRef = useRef(onMarkerClick);
  clickRef.current = onMarkerClick;
  const mapClickRef = useRef(onMapClick);
  mapClickRef.current = onMapClick;
  const padRef = useRef(fitPadding);
  padRef.current = fitPadding;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, {
      zoomControl: interactive,
      attributionControl: true,
      scrollWheelZoom: wheelZoom,
      dragging: interactive,
      touchZoom: interactive,
      doubleClickZoom: interactive,
    });
    const streets = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      className: "tiles-streets",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    // Satélite: ótimo para ver a faixa de areia e a piscina do hotel.
    const satellite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "Imagens &copy; Esri, Maxar, Earthstar Geographics" },
    );
    if (interactive) L.control.layers({ Mapa: streets, "Satélite": satellite }, undefined, { position: "topright" }).addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => mapClickRef.current?.(e.latlng.lat, e.latlng.lng));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    fitted.current = "";
    return () => {
      m.remove();
      map.current = null;
    };
  }, [interactive, wheelZoom]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const valid = markers.filter((k) => Number.isFinite(k.lat) && Number.isFinite(k.lng) && !(k.lat === 0 && k.lng === 0));
    for (const k of valid) {
      const mk = L.marker([k.lat, k.lng], {
        icon: iconFor(k),
        title: k.label,
        zIndexOffset: k.highlight ? 2000 : k.kind === "hotel" ? 1000 : 0,
      });
      mk.bindTooltip(escapeHtml(k.label), { direction: "top", offset: [0, -16] });
      mk.on("click", () => clickRef.current?.(k.id));
      mk.addTo(g);
    }
    // Só reenquadra quando os pontos mudam; trocar o destaque não mexe no zoom de quem está olhando.
    const key = valid.map((k) => `${k.id}@${k.lat},${k.lng}`).join("|");
    if (key !== fitted.current) {
      fitted.current = key;
      const pad = padRef.current;
      if (valid.length === 1) m.setView([valid[0].lat, valid[0].lng], 14);
      else if (valid.length > 1) {
        const bounds = L.latLngBounds(valid.map((k) => [k.lat, k.lng]));
        if (pad) {
          const x = pad.x ?? 36;
          m.fitBounds(bounds, { paddingTopLeft: [x, pad.top], paddingBottomRight: [x, pad.bottom], maxZoom: 15 });
        } else m.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      } else m.setView([-14.2, -51.9], 3);
    }
    window.setTimeout(() => m.invalidateSize(), 60);
  }, [markers]);

  return <div ref={el} className="map" style={{ height }} />;
}
