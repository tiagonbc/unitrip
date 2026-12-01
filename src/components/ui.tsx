import { ChevronLeft, Loader2, Star, X } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { colorFor, initials } from "../lib/format";
import { fmtDec, scoreLabel } from "../lib/score";

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

type Toast = { id: number; text: string; tone: "ok" | "error" | "info" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === "error" ? 5200 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------------------
// Básicos
// ---------------------------------------------------------------------------

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 className="spin" size={size} aria-hidden />;
}

export function TopBar({
  title,
  onBack,
  right,
  transparent,
}: {
  title?: ReactNode;
  onBack?: () => void;
  right?: ReactNode;
  transparent?: boolean;
}) {
  return (
    <header className={`topbar ${transparent ? "topbar-clear" : ""}`}>
      {onBack ? (
        <button className="icon-btn" onClick={onBack} aria-label="Voltar">
          <ChevronLeft size={22} />
        </button>
      ) : (
        <span className="topbar-spacer" />
      )}
      <div className="topbar-title">{title}</div>
      <div className="topbar-right">{right ?? <span className="topbar-spacer" />}</div>
    </header>
  );
}

export function Avatar({ id, name, size = 32 }: { id: string; name: string; size?: number }) {
  return (
    <span
      className="avatar"
      title={name}
      style={{ width: size, height: size, background: colorFor(id), fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = 26 }: { people: { id: string; name: string }[]; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="avatar-stack">
      {shown.map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={size} />)}
      {extra > 0 && (
        <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: size * 0.38 }}>
          +{extra}
        </span>
      )}
    </span>
  );
}

export function Stars({ n, size = 13 }: { n: number | null; size?: number }) {
  if (!n) return null;
  const full = Math.round(n);
  return (
    <span className="stars" aria-label={`${n} estrelas`}>
      {Array.from({ length: full }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)}
    </span>
  );
}

export function ScoreRing({ score, size = 56, label = true }: { score: number | null; size?: number; label?: boolean }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const pct = score == null ? 0 : Math.max(0, Math.min(1, score / 10));
  const tone = score == null ? "none" : score >= 8 ? "great" : score >= 6.5 ? "good" : "meh";
  return (
    <span className={`score-ring score-${tone}`} style={{ width: size, height: size }} title={scoreLabel(score)}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="score-track" strokeWidth={4} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="score-bar"
          strokeWidth={4}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="score-num" style={{ fontSize: size * 0.32 }}>
        {score == null ? "–" : fmtDec(score)}
      </span>
      {label && <span className="sr-only">{scoreLabel(score)}</span>}
    </span>
  );
}

/** "★ 8,7": nota UniTrip compacta, para cartões e listas. */
export function ScoreStar({ score, label }: { score: number | null; label?: string }) {
  if (score == null) return null;
  return (
    <span className="score-star" title={label ?? scoreLabel(score)}>
      <Star size={13} fill="currentColor" strokeWidth={0} aria-hidden />
      <span>{fmtDec(score)}</span>
      <span className="sr-only">nota UniTrip</span>
    </span>
  );
}

export function Chip({ children, tone }: { children: ReactNode; tone?: "sea" | "sun" | "coral" | "plain" }) {
  return <span className={`chip chip-${tone ?? "plain"}`}>{children}</span>;
}

export function Empty({ art, title, children }: { art: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art">{art}</div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bottom sheet
// ---------------------------------------------------------------------------

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");
    window.setTimeout(() => ref.current?.querySelector<HTMLElement>("input, textarea, button.btn")?.focus(), 250);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" ref={ref} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          {title && <h2>{title}</h2>}
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Imagem que some sozinha se o site de origem não deixar carregar. */
export function SafeImg({
  src,
  alt,
  className,
  onFail,
  eager,
}: {
  src: string;
  alt: string;
  className?: string;
  onFail?: () => void;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
        onFail?.();
      }}
    />
  );
}
