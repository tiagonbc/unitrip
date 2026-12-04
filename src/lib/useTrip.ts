import { useCallback, useEffect, useRef, useState } from "react";
import { api, tripChannel } from "./api";
import { inBallot, tripCover } from "./format";
import { rememberTrip, tokenFor } from "./store";
import type { TripBundle } from "./types";

export type TripState = {
  bundle: TripBundle | null;
  loading: boolean;
  notFound: boolean;
  error: string | null;
  token: string | null;
  reload: () => Promise<void>;
  /** Depois de qualquer mudança: recarrega aqui e avisa os outros aparelhos. */
  changed: () => Promise<void>;
  setToken: (t: string) => void;
};

export function useTrip(slug: string): TripState {
  const [bundle, setBundle] = useState<TripBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setTokenState] = useState<string | null>(() => tokenFor(slug));
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const channel = useRef<{ notify: () => void; close: () => void } | null>(null);

  const reload = useCallback(async () => {
    try {
      const b = await api.getTrip(slug, tokenRef.current);
      if (!b) {
        setNotFound(true);
        setBundle(null);
      } else {
        setNotFound(false);
        setBundle(b);
        setError(null);
        // Token que não pertence mais a ninguém (participante removido): esquece.
        if (tokenRef.current && !b.me) {
          rememberTrip(slug, { token: null });
          setTokenState(null);
        }
        // Capa da votação na lista "Suas viagens": foto de hotel, não da região.
        const cover = tripCover(b.hotels.filter(inBallot));
        rememberTrip(slug, { title: b.trip.title, destination: b.trip.destination, cover });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    void reload();
    channel.current = tripChannel(slug, () => void reload());
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, 20000);
    const onVis = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      channel.current?.close();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [slug, reload]);

  const changed = useCallback(async () => {
    await reload();
    channel.current?.notify();
  }, [reload]);

  const setToken = useCallback(
    (t: string) => {
      rememberTrip(slug, { token: t });
      tokenRef.current = t;
      setTokenState(t);
      void reload();
    },
    [slug, reload],
  );

  return { bundle, loading, notFound, error, token, reload, changed, setToken };
}
