import { useEffect } from "react";
import { Empty, Spinner, TopBar, ToastProvider } from "./components/ui";
import { go, useRoute } from "./lib/router";
import { rememberTrip } from "./lib/store";
import { useTrip } from "./lib/useTrip";
import { AddHotel } from "./screens/AddHotel";
import { CreateTrip } from "./screens/CreateTrip";
import { Home } from "./screens/Home";
import { HotelDetail } from "./screens/HotelDetail";
import { TripScreen } from "./screens/Trip";
import { TripSettings } from "./screens/TripSettings";

export function App() {
  const route = useRoute();
  const [first, slug, sub, id] = route.path;

  // Link de organizador (#/v/slug?k=token): guarda o token e limpa a URL.
  useEffect(() => {
    const k = route.query.get("k");
    if (first === "v" && slug && k && /^[a-f0-9]{32,}$/i.test(k)) {
      rememberTrip(slug, { token: k });
      go(`v/${slug}`, { replace: true });
      window.location.reload();
    }
  }, [first, slug, route.query]);

  let screen: React.ReactNode;
  if (first === "nova") screen = <CreateTrip />;
  else if (first === "v" && slug) screen = <TripRoutes key={slug} slug={slug} sub={sub} id={id} />;
  else screen = <Home />;

  return (
    <ToastProvider>
      <div className="app">{screen}</div>
    </ToastProvider>
  );
}

function TripRoutes({ slug, sub, id }: { slug: string; sub?: string; id?: string }) {
  const state = useTrip(slug);

  if (state.loading && !state.bundle) {
    return (
      <div className="page center-page">
        <Spinner size={28} />
        <p className="muted">Carregando a votação…</p>
      </div>
    );
  }
  if (state.notFound) {
    return (
      <div className="page">
        <TopBar onBack={() => go("")} />
        <Empty art="🧭" title="Votação não encontrada">
          <p>Confira se o link está completo. O código tem 7 letras e números.</p>
          <button className="btn btn-primary" onClick={() => go("")}>
            Ir para o início
          </button>
        </Empty>
      </div>
    );
  }
  if (!state.bundle) {
    return (
      <div className="page">
        <TopBar onBack={() => go("")} />
        <Empty art="📶" title="Não deu para carregar">
          <p>{state.error ?? "Tente de novo em instantes."}</p>
          <button className="btn btn-primary" onClick={() => void state.reload()}>
            Tentar de novo
          </button>
        </Empty>
      </div>
    );
  }

  if (sub === "h" && id) return <HotelDetail state={state} hotelId={id} />;
  if (sub === "adicionar") return <AddHotel state={state} />;
  if (sub === "editar" && id) return <AddHotel key={id} state={state} editId={id} />;
  if (sub === "ajustes") return <TripSettings state={state} />;
  const tab = sub === "mapa" ? "mapa" : sub === "resultado" ? "resultado" : "hoteis";
  return <TripScreen state={state} tab={tab} />;
}
