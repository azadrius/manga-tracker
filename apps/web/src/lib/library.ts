import type { ChapterCapture, Release } from "@manga-tracker/core";
import { seriesKey } from "@manga-tracker/core";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";

/** Document Firestore : users/{uid}/series/{seriesKey} */
export interface Series {
  id: string;
  site: string;
  seriesSlug: string;
  seriesTitle: string;
  seriesUrl: string;
  lastChapter: number;
  lastChapterUrl: string;
  /** Plus haut chapitre sorti repéré par l'extension / le script Safari (absent tant qu'on n'en a vu aucun). */
  latestChapter?: number;
  latestChapterUrl?: string;
  latestSeenAt?: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

const seriesCollection = (uid: string) => collection(db, "users", uid, "series");

export function subscribeLibrary(uid: string, onChange: (series: Series[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    seriesCollection(uid),
    (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Series, "id">) }))),
    onError,
  );
}

export type RecordResult = "created" | "advanced" | "unchanged";

/**
 * Enregistre un chapitre lu. Règle : on garde toujours le numéro le plus élevé,
 * donc relire un ancien chapitre ne fait pas reculer la progression.
 */
export async function recordChapter(uid: string, capture: ChapterCapture): Promise<RecordResult> {
  const ref = doc(seriesCollection(uid), seriesKey(capture));
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      tx.set(ref, {
        site: capture.site,
        seriesSlug: capture.seriesSlug,
        seriesTitle: capture.seriesTitle,
        seriesUrl: capture.seriesUrl,
        lastChapter: capture.chapter,
        lastChapterUrl: capture.chapterUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return "created";
    }
    if (capture.chapter > (snap.data().lastChapter as number)) {
      tx.update(ref, { lastChapter: capture.chapter, lastChapterUrl: capture.chapterUrl, updatedAt: serverTimestamp() });
      return "advanced";
    }
    return "unchanged";
  });
}

/** Un nouveau chapitre est sorti et pas encore lu. */
export function isBehind(s: Pick<Series, "lastChapter" | "latestChapter">): boolean {
  return s.latestChapter !== undefined && s.latestChapter > s.lastChapter;
}

/** Plus haut chapitre connu (lu ou sorti) : publié pour l'extension, qui ne signale que ce qui le dépasse. */
export function knownChapter(s: Pick<Series, "lastChapter" | "latestChapter">): number {
  return Math.max(s.lastChapter, s.latestChapter ?? -1);
}

/** Reporte un chapitre sorti sur la série, s'il est plus récent que celui connu. Sans effet si la série a été supprimée. */
export async function recordRelease(uid: string, release: Release): Promise<void> {
  const ref = doc(seriesCollection(uid), seriesKey(release));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const latest = snap.data().latestChapter as number | undefined;
    if (latest !== undefined && release.chapter <= latest) return;
    tx.update(ref, { latestChapter: release.chapter, latestChapterUrl: release.chapterUrl, latestSeenAt: serverTimestamp() });
  });
}

/** Correction manuelle : fixe le chapitre, même s'il est plus bas. */
export function setChapter(uid: string, id: string, chapter: number) {
  return updateDoc(doc(seriesCollection(uid), id), { lastChapter: chapter, updatedAt: serverTimestamp() });
}

export function renameSeries(uid: string, id: string, title: string) {
  return updateDoc(doc(seriesCollection(uid), id), { seriesTitle: title });
}

export function removeSeries(uid: string, id: string) {
  return deleteDoc(doc(seriesCollection(uid), id));
}
