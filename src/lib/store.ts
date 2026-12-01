// Viagens que este aparelho conhece (e o token de participante de cada uma).
// Fica só no navegador; trocar de celular = entrar de novo com o mesmo e-mail.

export type SavedTrip = {
  slug: string;
  token: string | null;
  title: string;
  destination: string | null;
  cover: string | null;
  savedAt: number;
};

const KEY = "unitrip:trips";

function read(): SavedTrip[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedTrip[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: SavedTrip[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* modo privado: segue sem salvar */
  }
}

export function savedTrips(): SavedTrip[] {
  return read().sort((a, b) => b.savedAt - a.savedAt);
}

export function tokenFor(slug: string): string | null {
  return read().find((t) => t.slug === slug)?.token ?? null;
}

export function rememberTrip(slug: string, patch: Partial<Omit<SavedTrip, "slug">>) {
  const list = read();
  const i = list.findIndex((t) => t.slug === slug);
  const base: SavedTrip = i >= 0
    ? list[i]
    : { slug, token: null, title: "Viagem", destination: null, cover: null, savedAt: Date.now() };
  const next = { ...base, ...patch, slug, savedAt: Date.now() };
  if (patch.token === undefined) next.token = base.token;
  if (i >= 0) list[i] = next;
  else list.push(next);
  write(list);
}

export function forgetTrip(slug: string) {
  write(read().filter((t) => t.slug !== slug));
}

const NAME_KEY = "unitrip:me";
export type Identity = { name: string; email: string; rooms: number | null; people: number | null };

export function lastIdentity(): Identity {
  try {
    const v = JSON.parse(localStorage.getItem(NAME_KEY) ?? "{}");
    const n = (x: unknown) => (typeof x === "number" && x > 0 ? x : null);
    return { name: v.name ?? "", email: v.email ?? "", rooms: n(v.rooms), people: n(v.people) };
  } catch {
    return { name: "", email: "", rooms: null, people: null };
  }
}
export function saveIdentity(name: string, email: string, party?: { rooms: number | null; people: number | null }) {
  try {
    const prev = lastIdentity();
    localStorage.setItem(
      NAME_KEY,
      JSON.stringify({ name, email, rooms: party ? party.rooms : prev.rooms, people: party ? party.people : prev.people }),
    );
  } catch {
    /* ignore */
  }
}

// Link de organizador ainda não enviado por e-mail (envio automático não configurado).
const ADMIN_LINK_KEY = "unitrip:admin-link-pending";
export function adminLinkPending(slug: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(ADMIN_LINK_KEY) ?? "[]") as string[]).includes(slug);
  } catch {
    return false;
  }
}
export function setAdminLinkPending(slug: string, pending: boolean) {
  try {
    const list = (JSON.parse(localStorage.getItem(ADMIN_LINK_KEY) ?? "[]") as string[]).filter((s) => s !== slug);
    localStorage.setItem(ADMIN_LINK_KEY, JSON.stringify(pending ? [...list, slug] : list));
  } catch {
    /* ignore */
  }
}
