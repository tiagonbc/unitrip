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

function iconFor(m: MapMarker) {
  const inner = m.kind === "hotel" ? (m.badge ?? "🏨") : EMOJI[m.kind];
  const cls = `pin pin-${m.kind}${m.highlight ? " pin-hi" : ""}`;
  const size = m.kind === "hotel" ? 34 : 28;
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="${cls}"><span>${escapeHtml(inner)}</span></span>`,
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
}: {
  markers: MapMarker[];
  height?: number | string;
  onMarkerClick?: (id: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
  interactive?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const clickRef = useRef(onMarkerClick);
  clickRef.current = onMarkerClick;
  const mapClickRef = useRef(onMapClick);
  mapClickRef.current = onMapClick;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, {
      zoomControl: interactive,
      attributionControl: true,
      scrollWheelZoom: false,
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
    return () => {
      m.remove();
      map.current = null;
    };
  }, [interactive]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const valid = markers.filter((k) => Number.isFinite(k.lat) && Number.isFinite(k.lng) && !(k.lat === 0 && k.lng === 0));
    for (const k of valid) {
      const mk = L.marker([k.lat, k.lng], { icon: iconFor(k), title: k.label, zIndexOffset: k.kind === "hotel" ? 1000 : 0 });
      mk.bindTooltip(escapeHtml(k.label), { direction: "top", offset: [0, -14] });
      mk.on("click", () => clickRef.current?.(k.id));
      mk.addTo(g);
    }
    if (valid.length === 1) m.setView([valid[0].lat, valid[0].lng], 14);
    else if (valid.length > 1) m.fitBounds(L.latLngBounds(valid.map((k) => [k.lat, k.lng])), { padding: [36, 36], maxZoom: 15 });
    else m.setView([-14.2, -51.9], 3);
    window.setTimeout(() => m.invalidateSize(), 60);
  }, [markers]);

  return <div ref={el} className="map" style={{ height }} />;
}
