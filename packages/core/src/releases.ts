import { detectChapter, seriesKey } from "./detect";
import { normalizeHost } from "./text";
import type { CaptureKey, FirestoreTarget, SendResult } from "./capture";

/**
 * Détection des chapitres sortis.
 *
 * Asura et Manhuaus sont derrière Cloudflare, qui bloque les requêtes automatiques : impossible
 * d'interroger les sites depuis l'appli ou un serveur. À la place, l'extension Chrome et le script
 * Safari lisent les liens de chapitres présents dans les pages que tu ouvres (accueil « dernières
 * sorties », page d'une série, menu des chapitres…) et signalent le plus haut chapitre vu
 * pour chaque manga de ta liste.
 */

/** Dernier chapitre vu sur une page pour une série. */
export interface Release {
  site: string;
  seriesSlug: string;
  chapter: number;
  chapterUrl: string;
}

/**
 * Séries suivies, telles que publiées par l'appli web : identifiant de série → plus haut chapitre
 * déjà connu (lu ou sorti). Sert à ne signaler que les nouveautés, et à ignorer le reste du web.
 */
export type TrackedSeries = Record<string, number>;

/** Sites (noms d'hôte) qui hébergent au moins une série suivie. */
export function trackedSites(tracked: TrackedSeries): Set<string> {
  return new Set(Object.keys(tracked).map((id) => id.split("__")[0]!));
}

/**
 * Parcourt des adresses de liens et renvoie, pour chaque série suivie, le plus haut chapitre trouvé,
 * seulement s'il dépasse ce qui est déjà connu.
 */
export function findReleases(hrefs: Iterable<string>, baseUrl: string, tracked: TrackedSeries): Release[] {
  const best = new Map<string, Release>();
  for (const href of hrefs) {
    let url: string;
    try {
      const u = new URL(href, baseUrl);
      u.hash = "";
      url = u.href;
    } catch {
      continue;
    }
    const capture = detectChapter({ url });
    if (!capture) continue;
    const id = seriesKey(capture);
    const known = tracked[id];
    if (known === undefined || capture.chapter <= known) continue;
    const current = best.get(id);
    if (!current || capture.chapter > current.chapter) {
      best.set(id, { site: capture.site, seriesSlug: capture.seriesSlug, chapter: capture.chapter, chapterUrl: url });
    }
  }
  return [...best.values()];
}

/**
 * Adresses de chapitres présentes dans une page : liens, et menus déroulants de chapitres
 * (thème WordPress « Madara », utilisé par Manhuaus et beaucoup d'autres).
 */
export function chapterLinksInDocument(doc: Document): string[] {
  const links: string[] = [];
  doc.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => links.push(a.getAttribute("href")!));
  doc.querySelectorAll<HTMLOptionElement>("option").forEach((o) => {
    const value = o.dataset.redirect || o.value;
    if (value && /^(https?:)?\/\//.test(value)) links.push(value);
  });
  return links;
}

/** Lit les nouveautés dans la page courante, si elle est sur un site qui héberge une série suivie. */
export function findReleasesInPage(doc: Document, tracked: TrackedSeries): Release[] {
  const host = normalizeHost(doc.location?.hostname ?? "");
  if (!trackedSites(tracked).has(host)) return [];
  return findReleases(chapterLinksInDocument(doc), doc.location.href, tracked);
}

/** Lit la liste des séries suivies publiée par l'appli web dans `data-tracked-series`. */
export function parseTrackedSeries(value: string | undefined | null): TrackedSeries | null {
  if (!value) return null;
  try {
    const data = JSON.parse(value) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const out: TrackedSeries = {};
    for (const [id, n] of Object.entries(data)) if (typeof n === "number" && Number.isFinite(n)) out[id] = n;
    return out;
  } catch {
    return null;
  }
}

/** Champs Firestore d'une nouveauté déposée dans users/{uid}/releases. */
export function releaseFields(release: Release, key: CaptureKey) {
  return {
    site: { stringValue: release.site },
    seriesSlug: { stringValue: release.seriesSlug },
    chapter: { doubleValue: release.chapter },
    chapterUrl: { stringValue: release.chapterUrl },
    seenAt: { timestampValue: new Date().toISOString() },
    captureKey: { stringValue: key.secret },
  };
}

export async function sendRelease(
  target: FirestoreTarget,
  key: CaptureKey,
  release: Release,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  const base = target.baseUrl ?? "https://firestore.googleapis.com";
  const url =
    `${base}/v1/projects/${encodeURIComponent(target.projectId)}/databases/(default)/documents` +
    `/users/${encodeURIComponent(key.uid)}/releases?key=${encodeURIComponent(target.apiKey)}`;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: releaseFields(release, key) }),
    });
    if (res.ok) return "saved";
    return res.status === 403 ? "invalid-key" : "error";
  } catch {
    return "error";
  }
}
