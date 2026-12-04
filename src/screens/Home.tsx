import { ArrowRight, Link2, Plus, Vote } from "lucide-react";
import { useState } from "react";
import { go } from "../lib/router";
import { savedTrips } from "../lib/store";

function slugFrom(input: string): string | null {
  const t = input.trim();
  const m = t.match(/#\/v\/([a-z0-9]{5,12})/i) ?? t.match(/^([a-z0-9]{5,12})$/i);
  return m ? m[1].toLowerCase() : null;
}

export function Home() {
  const trips = savedTrips();
  const [code, setCode] = useState("");
  const slug = slugFrom(code);

  return (
    <div className="page home">
      <section className="hero">
        <svg className="hero-art" viewBox="0 0 400 260" aria-hidden>
          <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--hero-sky-1)" />
              <stop offset="1" stopColor="var(--hero-sky-2)" />
            </linearGradient>
          </defs>
          <rect width="400" height="260" fill="url(#sky)" />
          <circle cx="300" cy="92" r="42" fill="var(--hero-sun)" opacity=".95" />
          <circle cx="300" cy="92" r="62" fill="var(--hero-sun)" opacity=".18" />
          <path d="M0 170 Q 50 152 100 168 T 200 166 T 300 170 T 400 164 V260 H0Z" fill="var(--sea-2)" />
          <path d="M0 190 Q 60 176 120 190 T 240 188 T 400 186 V260 H0Z" fill="var(--sea-1)" />
          <path d="M0 222 Q 80 206 170 220 T 400 214 V260 H0Z" fill="var(--sand)" />
          <g transform="translate(64 92)" fill="none" stroke="var(--palm)" strokeWidth="5" strokeLinecap="round">
            <path d="M18 128 C 14 92, 22 56, 34 28" />
            <path d="M34 28 C 18 18, 2 22, -10 34" />
            <path d="M34 28 C 44 10, 62 6, 78 14" />
            <path d="M34 28 C 54 26, 68 38, 74 54" />
            <path d="M34 28 C 26 8, 30 -6, 40 -14" />
          </g>
        </svg>
        <div className="hero-copy">
          <span className="brand">
            <img className="brand-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={32} height={32} />
            <span>
              Uni<b>Trip</b>
            </span>
          </span>
          <h1>Decidam juntos onde ficar.</h1>
          <p>Cole os links dos hotéis, o UniTrip pesquisa fotos, localização e distâncias, e a família vota no favorito.</p>
          <button className="btn btn-primary btn-lg" onClick={() => go("nova")}>
            <Plus size={20} /> Criar votação de hotel
          </button>
        </div>
      </section>

      {trips.length > 0 && (
        <section className="section">
          <h2 className="section-title">Suas viagens</h2>
          <div className="trip-list">
            {trips.map((t) => (
              <button key={t.slug} className="trip-row" onClick={() => go(`v/${t.slug}`)}>
                <span className="trip-thumb" style={t.cover ? { backgroundImage: `url("${t.cover.replace(/"/g, "%22")}")` } : undefined}>
                  {!t.cover && "🏝️"}
                </span>
                <span className="trip-row-text">
                  <strong>{t.title}</strong>
                  <small>{t.destination ?? "Destino a definir"}{t.token ? "" : " · só olhando"}</small>
                </span>
                <ArrowRight size={18} />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">Recebeu um link?</h2>
        <form
          className="join-code"
          onSubmit={(e) => {
            e.preventDefault();
            if (slug) go(`v/${slug}`);
          }}
        >
          <div className="input-icon">
            <Link2 size={17} />
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Cole o link ou o código da votação" />
          </div>
          <button className="btn btn-dark" disabled={!slug}>
            Abrir
          </button>
        </form>
      </section>

      <section className="section how">
        <h2 className="section-title">Como funciona</h2>
        <ol className="steps">
          <li>
            <span className="step-n">1</span>
            <div>
              <strong>Crie a viagem</strong>
              <p>Destino, datas e os lugares que importam (praia, parque, casa da vó…).</p>
            </div>
          </li>
          <li>
            <span className="step-n">2</span>
            <div>
              <strong>Cole os links dos hotéis</strong>
              <p>Site oficial, Booking, Google Maps… O app monta o briefing com fotos, mapa e uma nota de 0 a 10.</p>
            </div>
          </li>
          <li>
            <span className="step-n">3</span>
            <div>
              <strong>Mande o link para a família</strong>
              <p>Cada um entra com nome e e-mail e vota. O resultado aparece na hora.</p>
            </div>
          </li>
        </ol>
      </section>
      <footer className="foot">
        <Vote size={14} /> UniTrip · fotos e mapas de OpenStreetMap e Wikimedia Commons
      </footer>
    </div>
  );
}
