import { parseCaptureKey, seriesKey, sendCapture, sendRelease, type FirestoreTarget, type TrackedSeries } from "@manga-tracker/core";
import { firebaseProject, emulatorProject } from "@manga-tracker/core";
import type { CheckProgress } from "@manga-tracker/core";
import {
  STORAGE_KEYS,
  type CaptureStatus,
  type ChapterMessage,
  type CheckReleasesMessage,
  type LastCapture,
  type ReleasesMessage,
} from "./messages";

declare const __USE_EMULATORS__: boolean;

const target: FirestoreTarget = __USE_EMULATORS__
  ? { projectId: emulatorProject.projectId, apiKey: emulatorProject.apiKey, baseUrl: emulatorProject.firestoreUrl }
  : { projectId: firebaseProject.projectId, apiKey: firebaseProject.apiKey };

/** Plus haut chapitre déjà envoyé par série, pour ne pas renvoyer à chaque visite. */
const sentChapters = new Map<string, number>();

const BADGES: Record<CaptureStatus, { text: string; color: string }> = {
  saved: { text: "✓", color: "#2f9e44" },
  "no-key": { text: "!", color: "#e5484d" },
  "invalid-key": { text: "!", color: "#e5484d" },
  error: { text: "×", color: "#868e96" },
};

async function handleChapter(message: ChapterMessage, tabId: number | undefined) {
  const { capture } = message;
  const id = seriesKey(capture);
  if ((sentChapters.get(id) ?? -1) >= capture.chapter) return;

  const stored = await chrome.storage.sync.get(STORAGE_KEYS.captureKey);
  const key = parseCaptureKey(String(stored[STORAGE_KEYS.captureKey] ?? ""));
  const status: CaptureStatus = key ? await sendCapture(target, key, capture) : "no-key";
  if (status === "saved") {
    sentChapters.set(id, capture.chapter);
    await rememberKnown(id, capture.chapter);
  }

  const last: LastCapture = {
    seriesTitle: capture.seriesTitle,
    chapter: capture.chapter,
    site: capture.site,
    status,
    at: Date.now(),
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.lastCapture]: last });

  if (tabId !== undefined) {
    const badge = BADGES[status];
    await chrome.action.setBadgeText({ tabId, text: badge.text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await chrome.action.setTitle({ tabId, title: `Manga Tracker : ${capture.seriesTitle}, ch. ${capture.chapter}` });
  }
}

/** Envoie les chapitres sortis repérés dans une page, et retient qu'ils sont connus pour ne pas les renvoyer. */
async function handleReleases({ releases }: ReleasesMessage) {
  const stored = await chrome.storage.sync.get(STORAGE_KEYS.captureKey);
  const key = parseCaptureKey(String(stored[STORAGE_KEYS.captureKey] ?? ""));
  if (!key) return;
  for (const release of releases) {
    if ((await sendRelease(target, key, release)) !== "saved") continue;
    await rememberKnown(seriesKey(release), release.chapter);
  }
}

/** Retient le plus haut chapitre connu d'une série (lu ou sorti), pour ne pas le signaler à nouveau. */
async function rememberKnown(id: string, chapter: number) {
  const local = await chrome.storage.local.get(STORAGE_KEYS.tracked);
  const tracked = (local[STORAGE_KEYS.tracked] ?? {}) as TrackedSeries;
  tracked[id] = Math.max(tracked[id] ?? -1, chapter);
  await chrome.storage.local.set({ [STORAGE_KEYS.tracked]: tracked });
}

/**
 * Bouton « Vérifier les nouveautés » : ouvre la page de chaque série dans une fenêtre réduite, comme si
 * tu la visitais (le vrai navigateur passe la protection Cloudflare des sites, ce qu'une simple requête
 * ne peut pas faire). Le script de la page y lit le dernier chapitre sorti, puis on referme l'onglet.
 */
const PARALLEL_TABS = 3;
const LOAD_TIMEOUT_MS = 25_000;
/** Laisse au script de la page le temps de lire les chapitres (il relit la page à 1,5 s puis à 5 s). */
const READ_DELAY_MS = 6_000;
let checking = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitForLoad(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === "complete") done();
    };
    const timer = setTimeout(done, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function visit(windowId: number, url: string) {
  const tab = await chrome.tabs.create({ windowId, url, active: false });
  if (tab.id === undefined) return;
  await waitForLoad(tab.id, LOAD_TIMEOUT_MS);
  await sleep(READ_DELAY_MS);
  await chrome.tabs.remove(tab.id).catch(() => {});
}

async function checkAllReleases() {
  if (checking) return;
  checking = true;
  const stored = await chrome.storage.local.get(STORAGE_KEYS.seriesUrls);
  const queue = [...new Set(Object.values((stored[STORAGE_KEYS.seriesUrls] ?? {}) as Record<string, string>))];
  const progress: CheckProgress = { running: true, done: 0, total: queue.length };
  const report = () => chrome.storage.local.set({ [STORAGE_KEYS.checkProgress]: { ...progress } });
  await report();
  let windowId: number | undefined;
  try {
    if (queue.length) {
      const win = await chrome.windows.create({ url: "about:blank", state: "minimized", focused: false });
      windowId = win?.id;
      if (windowId === undefined) return;
      const worker = async () => {
        for (let url = queue.shift(); url; url = queue.shift()) {
          await visit(windowId!, url).catch(() => {});
          progress.done++;
          await report();
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_TABS }, worker));
    }
  } finally {
    if (windowId !== undefined) await chrome.windows.remove(windowId).catch(() => {});
    checking = false;
    progress.running = false;
    await report();
  }
}

chrome.runtime.onMessage.addListener((message: ChapterMessage | ReleasesMessage | CheckReleasesMessage, sender) => {
  if (message?.type === "chapter") void handleChapter(message, sender.tab?.id);
  else if (message?.type === "releases") void handleReleases(message);
  else if (message?.type === "check-releases") void checkAllReleases();
});

// Une clé changée : on autorise à renvoyer les chapitres.
chrome.storage.onChanged.addListener((changes) => {
  if (STORAGE_KEYS.captureKey in changes) sentChapters.clear();
});

// Première installation : ouvre la fenêtre de réglage.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?welcome=1") });
});
