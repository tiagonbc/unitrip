import { useEffect, useState } from "react";

// Roteamento por hash (#/v/abc123), que funciona no GitHub Pages sem configuração.

export type Route = { path: string[]; query: URLSearchParams };

function parse(): Route {
  const raw = location.hash.replace(/^#\/?/, "");
  const [p, q] = raw.split("?");
  return { path: p.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q ?? "") };
}

// Quantas telas o app empilhou nesta aba (para o botão voltar não sair do app).
let depth = 0;

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onHash = () => {
      setRoute(parse());
      window.scrollTo({ top: 0 });
    };
    const onPop = () => {
      depth = Math.max(0, depth - 1);
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  return route;
}

export function go(path: string, opts: { replace?: boolean } = {}) {
  const hash = "#/" + path.replace(/^\/+/, "");
  if (opts.replace) history.replaceState(null, "", hash);
  else {
    history.pushState(null, "", hash);
    depth++;
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function back(fallback: string) {
  if (depth > 0) history.back();
  else go(fallback, { replace: true });
}
