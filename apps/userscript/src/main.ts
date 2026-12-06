import {
  detectChapter,
  emulatorProject,
  findReleasesInPage,
  firebaseProject,
  parseCaptureKey,
  parseTrackedSeries,
  sendCapture,
  sendRelease,
  seriesKey,
  webAppUrl,
  type FirestoreTarget,
  type TrackedSeries,
} from "@manga-tracker/core";
import { getValue, setValue } from "./gm";
import { toast } from "./toast";

declare const __USE_EMULATORS__: boolean;

const APP_URL = __USE_EMULATORS__ ? "http://localhost:5173/" : webAppUrl;
const target: FirestoreTarget = __USE_EMULATORS__
  ? { projectId: emulatorProject.projectId, apiKey: emulatorProject.apiKey, baseUrl: emulatorProject.firestoreUrl }
  : { projectId: firebaseProject.projectId, apiKey: firebaseProject.apiKey };

const KEY = "captureKey";
const SENT = "sentChapters";
const TRACKED = "trackedSeries";

/** Retient le plus haut chapitre connu d'une série (lu ou sorti), pour ne pas le signaler à nouveau. */
async function rememberKnown(id: string, chapter: number) {
  const tracked = await getValue<TrackedSeries>(TRACKED, {});
  await setValue(TRACKED, { ...tracked, [id]: Math.max(tracked[id] ?? -1, chapter) });
}

/**
 * Sur l'appli web : récupère la clé de capture affichée dans la page,
 * pour que Safari soit relié sans rien copier-coller.
 */
function linkFromWebApp() {
  let confirmed = false;
  const grab = async () => {
    const el = document.querySelector<HTMLElement>("[data-capture-key]");
    const value = el?.dataset.captureKey;
    if (!value || !parseCaptureKey(value)) return;
    if ((await getValue<string>(KEY, "")) === value) {
      if (!confirmed) toast("Safari est déjà relié à ta liste ✓");
      confirmed = true;
      return;
    }
    confirmed = true;
    await setValue(KEY, value);
    await setValue(SENT, {});
    toast("Safari est relié à ta liste ✓");
  };
  // Liste des séries suivies, pour repérer leurs nouveaux chapitres sur les sites de lecture.
  let lastTracked = "";
  const grabTracked = async () => {
    const value = document.querySelector<HTMLElement>("[data-tracked-series]")?.dataset.trackedSeries;
    const tracked = parseTrackedSeries(value);
    if (!tracked || value === lastTracked) return;
    lastTracked = value!;
    await setValue(TRACKED, tracked);
  };
  void grab();
  void grabTracked();
  new MutationObserver(() => {
    void grab();
    void grabTracked();
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-capture-key", "data-tracked-series"],
  });
}

/** Sur les autres sites : détecte le chapitre et l'envoie. */
function watchChapters() {
  let lastUrl = "";
  let warnedNoKey = false;

  const check = async () => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    const capture = detectChapter({ url: location.href, title: document.title });
    if (!capture) return;

    const key = parseCaptureKey(await getValue<string>(KEY, ""));
    if (!key) {
      if (!warnedNoKey) {
        warnedNoKey = true;
        toast("Manga Tracker : ouvre ta liste une fois pour relier Safari.", {
          link: { href: APP_URL, text: "Ouvrir" },
          duration: 6000,
        });
      }
      return;
    }

    const sent = await getValue<Record<string, number>>(SENT, {});
    const id = seriesKey(capture);
    if ((sent[id] ?? -1) >= capture.chapter) {
      toast(`Manga Tracker : ${capture.seriesTitle} · ch. ${capture.chapter} déjà enregistré`);
      return;
    }

    const result = await sendCapture(target, key, capture);
    if (result === "saved") {
      await setValue(SENT, { ...(await getValue<Record<string, number>>(SENT, {})), [id]: capture.chapter });
      await rememberKnown(id, capture.chapter);
      toast(`✓ ${capture.seriesTitle} · ch. ${capture.chapter}`);
    } else if (result === "invalid-key") {
      toast("Manga Tracker : clé refusée. Rouvre ta liste pour relier Safari.", {
        error: true,
        link: { href: APP_URL, text: "Ouvrir" },
        duration: 6000,
      });
    } else {
      toast("Manga Tracker : envoi impossible, nouvel essai bientôt.", { error: true, duration: 4000 });
      setTimeout(() => (lastUrl = ""), 10000); // Pas de réseau : on réessaiera.
    }
  };

  void check();
  setInterval(() => void check(), 1500);
}

/** Sur les sites de lecture : signale les chapitres sortis plus récents que ceux connus (accueil, page de série…). */
function watchReleases() {
  let scannedUrl = "";
  let sending = false;

  const scan = async () => {
    if (sending || location.href === scannedUrl) return;
    scannedUrl = location.href;
    const releases = findReleasesInPage(document, await getValue<TrackedSeries>(TRACKED, {}));
    if (!releases.length) return;
    const key = parseCaptureKey(await getValue<string>(KEY, ""));
    if (!key) return;
    sending = true;
    try {
      let saved = 0;
      for (const release of releases) {
        if ((await sendRelease(target, key, release)) !== "saved") continue;
        await rememberKnown(seriesKey(release), release.chapter);
        saved++;
      }
      if (saved) toast(`Manga Tracker : ${saved} manga${saved > 1 ? "s" : ""} avec un nouveau chapitre`);
    } finally {
      sending = false;
    }
  };

  // Les pages se remplissent parfois après le chargement : on relit quelques secondes plus tard.
  setTimeout(() => void scan(), 1500);
  setTimeout(() => {
    scannedUrl = "";
    void scan();
  }, 5000);
  setInterval(() => void scan(), 3000);
}

/** Attend une promesse, mais abandonne après `ms` (le stockage du gestionnaire de scripts peut ne jamais répondre). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

/** Diagnostic : ajoute « #mt-debug » à la fin d'une adresse pour voir ce que le script détecte. */
async function debugReport() {
  // 1) Message immédiat : prouve que le script s'exécute, avant tout accès au stockage.
  toast("Manga Tracker v0.2.0 : script exécuté ✓", { duration: 8000 });
  const capture = detectChapter({ url: location.href, title: document.title });
  let keyText: string;
  try {
    const key = parseCaptureKey(await withTimeout(getValue<string>(KEY, ""), 3000));
    keyText = key ? "oui" : "non";
  } catch (e) {
    keyText = `erreur de stockage (${e instanceof Error ? e.message : String(e)})`;
  }
  // 2) Détails, une fois le stockage lu.
  setTimeout(
    () =>
      toast(`clé : ${keyText} · chapitre : ${capture ? `${capture.seriesTitle} ${capture.chapter}` : "non détecté"}`, {
        duration: 10000,
      }),
    0,
  );
}
if (location.hash.includes("mt-debug")) void debugReport();

if (location.href.startsWith(APP_URL)) linkFromWebApp();
else {
  watchChapters();
  watchReleases();
}
