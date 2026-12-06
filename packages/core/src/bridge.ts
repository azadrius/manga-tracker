/**
 * Dialogue entre l'appli web et l'extension Chrome (via window.postMessage), pour le bouton
 * « Vérifier les nouveautés » : l'extension ouvre la page de chaque série dans une fenêtre réduite,
 * comme si tu la visitais, y lit le dernier chapitre sorti, puis la referme.
 */
export const APP_SOURCE = "manga-tracker-app";
export const EXTENSION_SOURCE = "manga-tracker-extension";

/** Avancement d'une vérification. */
export interface CheckProgress {
  running: boolean;
  done: number;
  total: number;
}

/** Messages de l'appli vers l'extension. */
export type AppMessage = { source: typeof APP_SOURCE; type: "ping" } | { source: typeof APP_SOURCE; type: "check-releases" };

/** Messages de l'extension vers l'appli. */
export type ExtensionMessage =
  | { source: typeof EXTENSION_SOURCE; type: "ready" }
  | { source: typeof EXTENSION_SOURCE; type: "progress"; progress: CheckProgress };
