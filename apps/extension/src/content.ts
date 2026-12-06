import {
  APP_SOURCE,
  EXTENSION_SOURCE,
  detectChapter,
  findReleasesInPage,
  parseTrackedSeries,
  webAppUrl,
  type AppMessage,
  type CheckProgress,
  type ExtensionMessage,
  type TrackedSeries,
} from "@manga-tracker/core";
import { STORAGE_KEYS, type ChapterMessage, type CheckReleasesMessage, type ReleasesMessage } from "./messages";

declare const __USE_EMULATORS__: boolean;
const APP_URL = __USE_EMULATORS__ ? "http://localhost:5173/" : webAppUrl;

/**
 * Tourne dans chaque page. Si la page est un chapitre, on prévient le service worker.
 * Beaucoup de sites changent de chapitre sans recharger la page : on surveille donc l'adresse.
 */
let lastSent = "";

function check() {
  const capture = detectChapter({ url: location.href, title: document.title });
  if (!capture) return;
  const id = `${capture.site}|${capture.seriesSlug}|${capture.chapter}|${capture.seriesTitle}`;
  if (id === lastSent) return;
  lastSent = id;
  const message: ChapterMessage = { type: "chapter", capture };
  chrome.runtime.sendMessage(message).catch(() => {
    // Extension rechargée ou mise à jour : on réessaiera au prochain changement.
    lastSent = "";
  });
}

/** Sur l'appli web : copie la liste des séries suivies, pour repérer leurs nouveaux chapitres ailleurs. */
function copyTrackedSeries() {
  const el = document.querySelector<HTMLElement>("[data-tracked-series]");
  const tracked = parseTrackedSeries(el?.dataset.trackedSeries);
  if (tracked) void chrome.storage.local.set({ [STORAGE_KEYS.tracked]: tracked });
  try {
    const urls = JSON.parse(el?.dataset.seriesUrls ?? "null") as Record<string, string> | null;
    if (urls && typeof urls === "object") void chrome.storage.local.set({ [STORAGE_KEYS.seriesUrls]: urls });
  } catch {
    // Liste illisible : on garde la précédente.
  }
}

/** Sur l'appli web : répond au bouton « Vérifier les nouveautés » et lui transmet l'avancement. */
function bridgeWithWebApp() {
  const post = (message: ExtensionMessage) => window.postMessage(message, location.origin);
  window.addEventListener("message", (event: MessageEvent<AppMessage>) => {
    if (event.source !== window || event.data?.source !== APP_SOURCE) return;
    if (event.data.type === "ping") post({ source: EXTENSION_SOURCE, type: "ready" });
    if (event.data.type === "check-releases") {
      copyTrackedSeries();
      const message: CheckReleasesMessage = { type: "check-releases" };
      chrome.runtime.sendMessage(message).catch(() => {});
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = changes[STORAGE_KEYS.checkProgress];
    if (area === "local" && change?.newValue) {
      post({ source: EXTENSION_SOURCE, type: "progress", progress: change.newValue as CheckProgress });
    }
  });
  post({ source: EXTENSION_SOURCE, type: "ready" });
}

/** Sur les sites de lecture : cherche dans la page des chapitres plus récents que ceux connus. */
async function scanReleases() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.tracked);
  const tracked = (stored[STORAGE_KEYS.tracked] ?? {}) as TrackedSeries;
  const releases = findReleasesInPage(document, tracked);
  if (!releases.length) return;
  const message: ReleasesMessage = { type: "releases", releases };
  chrome.runtime.sendMessage(message).catch(() => {});
}

if (location.href.startsWith(APP_URL)) {
  bridgeWithWebApp();
  copyTrackedSeries();
  new MutationObserver(copyTrackedSeries).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-tracked-series", "data-series-urls"],
  });
} else {
  check();
  setInterval(check, 1500);
  // Les pages se remplissent parfois après le chargement : on relit quelques secondes plus tard,
  // puis à chaque changement d'adresse.
  let scannedUrl = "";
  const scan = () => {
    if (location.href === scannedUrl) return;
    scannedUrl = location.href;
    void scanReleases();
  };
  setTimeout(scan, 1500);
  setTimeout(() => {
    scannedUrl = "";
    scan();
  }, 5000);
  setInterval(scan, 3000);
}
