import type { ChapterCapture, Release, SendResult } from "@manga-tracker/core";

/** Message envoyé par la page (content script) au service worker. */
export interface ChapterMessage {
  type: "chapter";
  capture: ChapterCapture;
}

/** Chapitres sortis repérés dans la page, pour des séries de la liste. */
export interface ReleasesMessage {
  type: "releases";
  releases: Release[];
}

/** Demande de vérification de toutes les séries (bouton de l'appli web). */
export interface CheckReleasesMessage {
  type: "check-releases";
}

export type CaptureStatus = SendResult | "no-key";

/** Dernière capture, affichée dans la fenêtre de l'extension. */
export interface LastCapture {
  seriesTitle: string;
  chapter: number;
  site: string;
  status: CaptureStatus;
  at: number;
}

export const STORAGE_KEYS = {
  /** chrome.storage.sync : la clé suit ton compte Google sur tous tes Chrome. */
  captureKey: "captureKey",
  /** chrome.storage.local */
  lastCapture: "lastCapture",
  /** chrome.storage.local : séries suivies → plus haut chapitre connu (copié depuis l'appli web). */
  tracked: "tracked",
  /** chrome.storage.local : séries suivies → adresse de leur page (copié depuis l'appli web). */
  seriesUrls: "seriesUrls",
  /** chrome.storage.local : avancement de la vérification en cours (CheckProgress). */
  checkProgress: "checkProgress",
} as const;
