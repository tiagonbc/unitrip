import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Photo } from "../lib/types";

/** Carrossel com rolagem por arraste (scroll-snap), pontinhos e tela cheia ao tocar. */
export function Gallery({
  photos,
  alt,
  ratio = "4 / 3",
  rounded = true,
  overlay,
  onOpen,
  showCount = true,
}: {
  photos: Photo[];
  alt: string;
  ratio?: string;
  rounded?: boolean;
  overlay?: React.ReactNode;
  onOpen?: (index: number) => void;
  /** Contador "1 / 12" no canto; os cartões da lista mostram só os pontinhos. */
  showCount?: boolean;
}) {
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const list = photos.filter((p) => !broken.has(p.url));
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  const onScroll = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setIndex(Math.round(el.scrollLeft / el.clientWidth));
  }, []);

  const step = (dir: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: (index + dir) * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className={`gallery ${rounded ? "gallery-rounded" : ""}`} style={{ aspectRatio: ratio }}>
      {list.length === 0 ? (
        <div className="gallery-empty">
          <ImageOff size={28} />
          <span>Sem fotos</span>
        </div>
      ) : (
        <div className="gallery-track" ref={track} onScroll={onScroll}>
          {list.map((p, i) => (
            <button key={p.url} className="gallery-slide" onClick={() => onOpen?.(i)} aria-label={`Ver foto ${i + 1} em tela cheia`}>
              <img
                src={p.url}
                alt={p.caption ?? `${alt} — foto ${i + 1}`}
                loading={i < 2 ? "eager" : "lazy"}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setBroken((b) => new Set(b).add(p.url))}
              />
            </button>
          ))}
        </div>
      )}
      {overlay}
      {list.length > 1 && (
        <>
          <button className="gallery-arrow left" onClick={() => step(-1)} aria-label="Foto anterior" hidden={index === 0}>
            <ChevronLeft size={18} />
          </button>
          <button className="gallery-arrow right" onClick={() => step(1)} aria-label="Próxima foto" hidden={index >= list.length - 1}>
            <ChevronRight size={18} />
          </button>
          <div className="gallery-dots" aria-hidden>
            {list.slice(0, 8).map((p, i) => (
              <span key={p.url} className={i === Math.min(index, 7) ? "on" : ""} />
            ))}
          </div>
          {showCount && (
            <span className="gallery-count">
              {Math.min(index + 1, list.length)} / {list.length}
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function Lightbox({ photos, start, onClose }: { photos: Photo[]; start: number; onClose: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  useEffect(() => {
    const el = track.current;
    if (el) el.scrollLeft = start * el.clientWidth;
    document.body.classList.add("no-scroll");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") track.current?.scrollBy({ left: track.current.clientWidth, behavior: "smooth" });
      if (e.key === "ArrowLeft") track.current?.scrollBy({ left: -track.current.clientWidth, behavior: "smooth" });
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("no-scroll");
      document.removeEventListener("keydown", onKey);
    };
  }, [start, onClose]);
  const p = photos[index];
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Fotos em tela cheia">
      <button className="lightbox-close" onClick={onClose} aria-label="Fechar">
        <X size={22} />
      </button>
      <div
        className="lightbox-track"
        ref={track}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {photos.map((ph, i) => (
          <div className="lightbox-slide" key={ph.url}>
            <img src={ph.url} alt={ph.caption ?? `Foto ${i + 1}`} referrerPolicy="no-referrer" loading={Math.abs(i - start) < 2 ? "eager" : "lazy"} />
          </div>
        ))}
      </div>
      <div className="lightbox-caption">
        <span>
          {index + 1} / {photos.length}
        </span>
        {p?.caption && <span className="lightbox-text">{p.caption}</span>}
        {p?.credit && <span className="lightbox-credit">{p.credit}</span>}
      </div>
    </div>
  );
}
