export type { ChapterCapture, PageInfo, SiteAdapter } from "./types";
export { detectChapter, seriesKey } from "./detect";
export { siteAdapters, asuraAdapter, manhuausAdapter, genericAdapter } from "./adapters";
export { slugToTitle, seriesTitleFromPageTitle } from "./text";
export {
  formatCaptureKey,
  parseCaptureKey,
  generateSecret,
  sendCapture,
  inboxFields,
  type CaptureKey,
  type FirestoreTarget,
  type SendResult,
} from "./capture";
export { firebaseProject, emulatorProject, webAppUrl } from "./firebaseProject";
export {
  findReleases,
  findReleasesInPage,
  chapterLinksInDocument,
  parseTrackedSeries,
  trackedSites,
  releaseFields,
  sendRelease,
  type Release,
  type TrackedSeries,
} from "./releases";
export { APP_SOURCE, EXTENSION_SOURCE, type AppMessage, type ExtensionMessage, type CheckProgress } from "./bridge";
