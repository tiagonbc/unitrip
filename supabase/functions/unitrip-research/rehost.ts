// Fotos com link que expira (Google Sites, Facebook/Instagram) viram arquivos no Storage do Supabase.
// Só roda na Edge Function: precisa da chave de serviço para gravar no bucket.
import type { Photo } from "./research.ts";

export const PHOTO_BUCKET = "unitrip-photos";

/**
 * Links assinados que param de abrir depois de algumas horas ou dias:
 * - Google Sites novo: lh*.googleusercontent.com/sitesv-images-rt/... (expira no mesmo dia)
 * - Facebook/Instagram: scontent*.fbcdn.net / cdninstagram.com com ?oe=<validade>
 */
const EPHEMERAL = /^https:\/\/lh\d+(?:-[a-z]+)?\.googleusercontent\.com\/sitesv-images-rt\/|^https:\/\/[^/]*(?:fbcdn\.net|cdninstagram\.com)\/[^?]*\?(?:.*&)?oe=/i;

export function isEphemeralImage(u: string): boolean {
  return EPHEMERAL.test(u);
}

/** Google Sites aceita o tamanho no fim do link (=w16383 é o original): baixa com até 1280 px. */
function sizedForDownload(u: string): string {
  if (/googleusercontent\.com\/sitesv-images-rt\//i.test(u)) return u.replace(/=[^=/]*$/, "") + "=w1280";
  return u;
}

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
const MAX_BYTES = 5 * 1024 * 1024;

type Uploader = (path: string, bytes: Uint8Array, contentType: string) => Promise<string | null>;
/** "skip": não é uma foto que valha guardar (GIF animado, arquivo enorme ou minúsculo). null: falhou. */
type CopyResult = string | "skip" | null;

/** Lê o corpo até MAX_BYTES; acima disso desiste sem baixar o resto. */
async function readCapped(res: Response): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(new ArrayBuffer(size));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function copyOne(url: string, upload: Uploader, signal: AbortSignal): Promise<CopyResult> {
  const res = await fetch(sizedForDownload(url), { signal, redirect: "follow" });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const ext = TYPES[type];
  if (!ext || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) {
    await res.body?.cancel().catch(() => {});
    return "skip";
  }
  const bytes = await readCapped(res);
  if (!bytes || bytes.length < 2000) return "skip";
  // O nome é o hash do conteúdo: pesquisar o mesmo hotel de novo não duplica arquivos.
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return upload(`site/${hash}.${ext}`, bytes, type);
}

/**
 * Troca os links que expiram pela cópia no Storage. Foto que não deu para copiar sai da lista
 * (ia quebrar em poucas horas). copied: guardadas; failed: falha de rede ou de gravação (vale
 * avisar); as que não são foto (GIF, arquivo gigante) saem sem aviso.
 */
export async function rehostEphemeralPhotos(
  photos: Photo[],
  upload: Uploader,
  opts: { deadlineMs?: number; concurrency?: number } = {},
): Promise<{ photos: Photo[]; copied: number; failed: number }> {
  const todo = photos.map((p, i) => ({ p, i })).filter(({ p }) => isEphemeralImage(p.url));
  if (!todo.length) return { photos, copied: 0, failed: 0 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.deadlineMs ?? 30000);
  const result = new Map<number, CopyResult>();
  let next = 0;
  const worker = async () => {
    while (next < todo.length && !ctrl.signal.aborted) {
      const { p, i } = todo[next++];
      try {
        result.set(i, await copyOne(p.url, upload, ctrl.signal));
      } catch {
        result.set(i, null);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 6, todo.length) }, worker));
  } finally {
    clearTimeout(timer);
  }
  const out: Photo[] = [];
  let copied = 0;
  let failed = 0;
  photos.forEach((p, i) => {
    if (!isEphemeralImage(p.url)) {
      out.push(p);
      return;
    }
    const r = result.get(i) ?? null;
    if (r === "skip") return;
    if (r) {
      out.push({ ...p, url: r });
      copied++;
    } else failed++;
  });
  return { photos: out, copied, failed };
}
